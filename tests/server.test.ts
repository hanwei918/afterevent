/** server.mjs：谁能用、能用多少、转什么。真的起一个进程，高德和大模型换成假的，不连外网；用的 Key 都是编的 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { connect } from 'node:net'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freePort } from './port.ts'

// 假上游：把收到的地址和正文原样回显；地址里有 slow 的慢半秒
const FAKE = `data:text/javascript,${encodeURIComponent(`globalThis.fetch = async (u, i = {}) => { if (/slow/.test(String(u))) await new Promise((r) => setTimeout(r, 600)); return new Response(JSON.stringify({ status: '1', url: String(u), body: i.body ? String(i.body) : '' }), { headers: { 'content-type': 'application/json' } }) }`)}`
const KEYS = { AMAP_WEB_KEY: 'webkey123', AMAP_JS_KEY: 'jskey123', AMAP_JS_CODE: 'code123' }, MODEL = { LLM_BASE_URL: 'https://llm.test/v1', LLM_KEY: 'llmkey123', LLM_MODEL: 'cheap' }
const kids: ChildProcess[] = []
let dir = ''

interface Site { port: number; said: () => string; get: (path: string, h?: Record<string, string>, body?: string) => Promise<{ status: number; text: string; j: any; head: Record<string, any> }> }
/** 环境变量只给这里写明的几个，不带本机的 */
async function site(env: Record<string, string> = {}): Promise<Site> {
  const port = await freePort(), k = spawn(process.execPath, ['--import', FAKE, join(dir, 'server.mjs'), String(port)], { env: { PATH: process.env.PATH, ...env } as any, stdio: ['ignore', 'pipe', 'pipe'] })
  kids.push(k)
  let said = ''
  await new Promise<void>((ok, no) => { k.stdout!.on('data', (d) => { said += d; ok() }); k.stderr!.on('data', (d) => no(new Error(String(d)))) })
  return {
    port, said: () => said,
    get: (path, h = {}, body) => new Promise((ok, no) => {
      const r = request({ host: '127.0.0.1', port, path, method: body == null ? 'GET' : 'POST', headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...h } }, (res) => {
        let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => { let j: any = null; try { j = JSON.parse(t) } catch { /* 不是 JSON */ } ok({ status: res.statusCode!, text: t, j, head: res.headers }) })
      })
      r.on('error', no); r.end(body)
    }),
  }
}
/** 路径原样发出去，不让客户端先把 .. 化简掉 */
const raw = (port: number, path: string) => new Promise<string>((ok) => { let t = ''; const s = connect(port, '127.0.0.1', () => s.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`)); s.on('data', (d) => (t += d)); s.on('close', () => ok(t)) })
const GEO = '/amap/rest/v3/geocode/geo?address=x', CHAT = '/llm/chat/completions'
const ask = (more: object = {}) => JSON.stringify({ model: 'm', messages: [{ role: 'user', content: '你好' }], ...more })

beforeAll(() => {
  // 单独放一份，不依赖有没有先 build
  dir = mkdtempSync(join(tmpdir(), 'ae-')); mkdirSync(join(dir, 'dist/assets'), { recursive: true })
  copyFileSync('server.mjs', join(dir, 'server.mjs')); writeFileSync(join(dir, 'secret.txt'), '不该看到'); writeFileSync(join(dir, 'dist/index.html'), '<!doctype html>首页'); writeFileSync(join(dir, 'dist/assets/a.js'), 'let a = 1'); writeFileSync(join(dir, 'dist/.env'), '不该看到')
})
afterAll(() => { for (const k of kids) k.kill(); if (existsSync(dir)) rmSync(dir, { recursive: true }) })

describe('不配 Key', () => {
  let s: Site
  beforeAll(async () => { s = await site() })
  it('网页照开，配置里什么都没有', async () => {
    const h = await s.get('/')
    expect(h.status).toBe(200); expect(h.text).toContain('首页'); expect(h.head['content-type']).toContain('text/html')
    expect((await s.get('/assets/a.js')).head['content-type']).toContain('javascript')
    expect(JSON.parse((await s.get('/config.js')).text.replace('window.AFTEREVENT_CONFIG = ', ''))).toEqual({ jsKey: '', serviceHost: '', api: '', llm: {} })
  })
  it('转发都不开', async () => {
    for (const p of [GEO, '/_AMapService/v3/anything']) expect((await s.get(p)).status).toBe(404)
    expect((await s.get('/amap/mcp', {}, '{}')).status).toBe(404); expect((await s.get(CHAT, {}, ask())).j.info).toBe('没有配置大模型')
  })
  it('只给网页目录里的文件，越不出去', async () => {
    for (const p of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/..\\secret.txt', '/.env', '/server.mjs', '/没有这个', '/assets']) { const t = await raw(s.port, encodeURI(p).replace(/%25/g, '%')); expect(t, p).toMatch(/^HTTP\/1\.1 404/); expect(t).not.toContain('不该看到') }
    expect(await raw(s.port, '/%zz')).toMatch(/^HTTP\/1\.1 400/)
    expect((await s.get('/', {}, 'x')).status).toBe(405)
  })
})

describe('转发高德', () => {
  it('只转列出的接口，回来的内容里没有 Key；别的网站借不走', async () => {
    const s = await site(KEYS), a = await s.get(GEO)
    expect(a.j.url).toBe('https://restapi.amap.com/v3/geocode/geo?address=x&key=***'); expect(a.head['cache-control']).toBe('no-store')
    for (const p of ['/amap/rest/v3/ip', '/amap/rest/v3/geocode/geo/../../ip', '/amap/rest/v5/place/detail']) expect((await s.get(p)).status).toBe(404)
    // 关键词搜索新旧两版都转
    for (const p of ['/v5/place/text', '/v3/place/text']) expect((await s.get(`/amap/rest${p}?keywords=x`)).j.url).toBe(`https://restapi.amap.com${p}?keywords=x&key=***`)
    expect((await s.get(GEO, { origin: 'https://evil.test' })).status).toBe(403); expect((await s.get('/', { host: 'evil.test' })).status).toBe(403)
    expect((await s.get('/amap/mcp', {}, 'x'.repeat(513 * 1024))).status).toBe(413)
  })
  it('排队时被挡下的不扣当天的次数，一位访客也占不满队伍', async () => {
    const s = await site({ ...KEYS, AMAP_DAILY: '10', TRUST_PROXY: '1' }), from = (ip: string) => s.get(GEO, { 'x-forwarded-for': ip })
    const all = await Promise.all([...Array.from({ length: 12 }, () => from('1.1.1.1')), from('2.2.2.2')])
    const sent = all.filter((x) => x.status === 200).length, held = all.filter((x) => x.status === 503)
    expect(held.length).toBeGreaterThanOrEqual(3); expect(held[0].j).toMatchObject({ infocode: 'AE503', info: '前面几次还没查完，稍后再试' }); expect(all[12].status).toBe(200)
    // 发出去的正好到每天的上限为止
    for (let i = sent; i < 10; i++) expect((await from(`3.3.3.${i}`)).status).toBe(200)
    expect((await from('4.4.4.4')).j.info).toContain('今天查高德的次数用完了')
  })
  it('AMAP_DAILY 写 0 就是不转发，写错按默认', async () => {
    const s = await site({ ...KEYS, AMAP_DAILY: '0' })
    expect((await s.get('/config.js')).text).not.toMatch(/jskey123|\.\/amap/); expect((await s.get(GEO)).j.info).toContain('没有开放')
    expect((await (await site({ ...KEYS, AMAP_DAILY: '很多' })).get(GEO)).status).toBe(200)
  })
})

describe('放到公网', () => {
  it('写了 PUBLIC_HOST 就只认它和本机，对外监听也一样', async () => {
    const s = await site({ ...KEYS, HOST: '0.0.0.0', PUBLIC_HOST: 'Demo.example.com' })
    expect((await s.get('/', { host: 'demo.example.com' })).status).toBe(200); expect((await s.get('/')).status).toBe(200)
    expect((await s.get('/', { host: 'evil.test' })).status).toBe(403); expect((await s.get(GEO, { host: 'evil.test', origin: 'http://evil.test' })).status).toBe(403)
    expect((await s.get(GEO, { host: 'demo.example.com', origin: 'https://demo.example.com' })).status).toBe(200)
    expect(s.said()).toContain('TRUST_PROXY=1')
  })
  it('没写 PUBLIC_HOST 又对外监听，局域网用 IP 能打开', async () => { expect((await (await site({ HOST: '0.0.0.0' })).get('/', { host: '192.168.1.20' })).status).toBe(200) })
  it('不认代理时，自己写来源也换不来次数；认了就按代理写的分', async () => {
    const burst = async (env: Record<string, string>) => { const s = await site({ ...MODEL, ...env }), go = (ip: string) => s.get(CHAT, { 'x-forwarded-for': ip }, '{}'); for (let i = 0; i < 30; i++) await go('1.1.1.1'); return (await go('2.2.2.2')).status }
    expect(await burst({})).toBe(429); expect(await burst({ TRUST_PROXY: '1' })).toBe(400)
  })
})

describe('转发大模型', () => {
  it('只转问答用得到的几项，模型和长度由这边定', async () => {
    const s = await site(MODEL), r = await s.get(CHAT, {}, ask({ model: 'most-expensive', max_tokens: 100000, n: 20, stream: true, tools: [{ type: 'function' }] }))
    expect(r.j.url).toBe('https://llm.test/v1/chat/completions')
    expect(JSON.parse(r.j.body)).toEqual({ model: 'cheap', messages: [{ role: 'user', content: '你好' }], tools: [{ type: 'function' }], temperature: 0.2, max_tokens: 4096 })
    expect(JSON.parse((await s.get(CHAT, {}, ask({ tools: [] }))).j.body)).not.toHaveProperty('tools')
  })
  it('没定模型时用网页填的；写得不对的、太长的不转', async () => {
    const s = await site({ ...MODEL, LLM_MODEL: '' })
    expect(JSON.parse((await s.get(CHAT, {}, ask({ model: 'mine' }))).j.body).model).toBe('mine')
    for (const b of ['不是 JSON', '{}', '{"messages":[]}', '{"messages":"x"}', 'null', ask({ model: '' })]) expect((await s.get(CHAT, {}, b)).status, b).toBe(400)
    expect((await s.get(CHAT, {}, ask({ x: 'y'.repeat(257 * 1024) }))).status).toBe(413)
  })
  it('同时最多 4 个，被挡下的不扣当天的次数', async () => {
    const s = await site({ ...MODEL, LLM_BASE_URL: 'https://slow.test/v1', LLM_DAILY: '5' }), all = await Promise.all(Array.from({ length: 7 }, () => s.get(CHAT, {}, ask())))
    expect(all.filter((x) => x.status === 200)).toHaveLength(4); expect(all.filter((x) => x.status === 503)).toHaveLength(3)
    expect((await s.get(CHAT, {}, ask())).status).toBe(200); expect((await s.get(CHAT, {}, ask())).j.info).toContain('今天查大模型的次数用完了')
  })
})
