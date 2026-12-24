#!/usr/bin/env node
/**
 * 带转发的本地服务：node server.mjs [端口]
 * 网页放在任何静态网站上都能用，单文件版还能双击打开，不用它也行。用它有三个好处：
 * Web 服务 Key、安全密钥和大模型 Key 只留在这台机器上，JS Key 按高德的用法会出现在网页里；
 * 安全密钥按高德的建议由服务端转发；网页能用上高德 MCP（官方 MCP 不许网页跨域直连）。
 *
 * 环境变量，都可不填：
 *   AMAP_WEB_KEY、AMAP_JS_KEY、AMAP_JS_CODE        高德的两种 Key 和安全密钥
 *   LLM_BASE_URL、LLM_KEY、LLM_MODEL               兼容 OpenAI 格式的大模型
 *   PORT、HOST                                     默认 8787，只监听本机
 *   PUBLIC_HOST                                    对外的域名，多个用逗号隔开。写了就只认它和本机：用机器 IP 打开、
 *                                                  按 IP 做健康检查、代理用内部主机名转过来的，要把那个 IP 或名字也写进来
 *   TRUST_PROXY=1                                  前面有 Nginx、Caddy 这类反向代理时一定要写，按代理写的 X-Forwarded-For
 *                                                  区分访客；不写的话，所有访客合用一份每分钟次数。直接对外时不要写
 *   AMAP_DAILY、LLM_DAILY                          全站每天最多转发几次，默认 3000 和 300；写 0 就是不转发
 *
 * Web 服务只转发下面列出的几个接口；_AMapService 按高德的做法整段转发。都只给本页用，有次数上限，不缓存、不落盘、不记日志。
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const env = process.env, arg = process.argv[2]
if (arg === '-h' || arg === '--help') { console.log('用法：node server.mjs [端口]\n环境变量见本文件开头。例如：AMAP_WEB_KEY=你的Key node server.mjs 8787\nWindows PowerShell：$env:AMAP_WEB_KEY="你的Key"; node server.mjs 8787'); process.exit(0) }
const PORT = Number(arg ?? env.PORT ?? 8787), HOST = env.HOST ?? '127.0.0.1'
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) { console.error(`端口要写 1 到 65535 之间的整数，收到的是「${arg ?? env.PORT}」。例如：node server.mjs 8787`); process.exit(1) }

const here = fileURLToPath(new URL('.', import.meta.url)), trim = (p) => p.replace(/[\\/]$/, '')
const ROOT = trim(existsSync(join(here, 'dist/index.html')) ? join(here, 'dist') : existsSync(join(here, 'index.html')) && existsSync(join(here, 'assets')) ? here : join(here, 'dist'))
const WEB = env.AMAP_WEB_KEY ?? '', JS = env.AMAP_JS_KEY ?? '', CODE = env.AMAP_JS_CODE ?? ''
const LLM = env.LLM_BASE_URL && env.LLM_KEY ? { base: env.LLM_BASE_URL.replace(/\/$/, ''), key: env.LLM_KEY, model: env.LLM_MODEL ?? '' } : null
const REST = new Set(['/v3/direction/transit/integrated', '/v5/direction/driving', '/v5/direction/walking', '/v5/place/around', '/v5/place/text', '/v3/place/text', '/v3/geocode/geo', '/v3/weather/weatherInfo', '/v3/staticmap'])
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon' }
const MAX_BODY = 512 * 1024, LLM_BODY = 256 * 1024

/** 转发时自己拦下的请求。编号带 AE，网页认得，直接把原因说给人听 */
class Refuse extends Error { constructor(status, info) { super(info); this.status = status } }

// ── 谁能用 ──
const LOCAL = ['127.0.0.1', 'localhost', '[::1]', '::1'], inside = LOCAL.includes(HOST)
const PUBLIC = (env.PUBLIC_HOST ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
const bare = (h) => h.toLowerCase().replace(/:\d+$/, '')
/** 网址里的域名只认本机的和 PUBLIC_HOST 里写的，防止别的网站把自己的域名指过来借用。
 *  对外监听又没写 PUBLIC_HOST 时不拦，局域网里可以直接用 IP 打开 */
const known = (h = '') => (!inside && !PUBLIC.length) || LOCAL.includes(bare(h)) || PUBLIC.includes(h.toLowerCase()) || PUBLIC.includes(bare(h))
/** 转发只给这个网页自己用，不当公共接口 */
const own = (req) => {
  const from = req.headers.origin ?? req.headers.referer
  if (!from) return req.headers['sec-fetch-site'] === 'same-origin'
  try { const h = new URL(from).host; return h === req.headers.host || PUBLIC.includes(h) || PUBLIC.includes(bare(h)) } catch { return false }
}
const who = (req) => (env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim()) || (req.socket.remoteAddress ?? '')

// ── 用多少 ──
const cap = (x, d) => (x?.trim() && Number(x) >= 0 ? Math.floor(Number(x)) : d)
const LIMIT = { amap: { name: '高德', minute: 90, day: cap(env.AMAP_DAILY, 3000) }, llm: { name: '大模型', minute: 30, day: cap(env.LLM_DAILY, 300) } }
const seen = { amap: new Map(), llm: new Map() }, total = { amap: { day: '', n: 0 }, llm: { day: '', n: 0 } }
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
/** 每位访客每分钟、全站每天各有上限。只记次数，不记谁查了什么 */
function left(kind) {
  const all = total[kind], d = today(), { name, day } = LIMIT[kind]
  if (all.day !== d) { all.day = d; all.n = 0 }
  if (day === 0) throw new Refuse(429, `这里没有开放查${name}，请填上自己的 Key`)
  if (all.n >= day) throw new Refuse(429, `今天查${name}的次数用完了，明天再来，或填上自己的 Key`)
  return all
}
/** 进门时记访客的每分钟次数 */
function knock(kind, req) {
  const now = Date.now(), m = seen[kind], id = who(req), lim = LIMIT[kind]
  left(kind)
  if (m.size > 500) for (const [k, v] of m) if (now - v.from > 60000) m.delete(k)
  const x = m.get(id)
  const mine = x && now - x.from < 60000 ? x : { from: now, n: 0 }
  if (mine.n >= lim.minute) throw new Refuse(429, `这一分钟查${lim.name}的次数太多了，过一分钟再试`)
  mine.n++; m.set(id, mine)
}
/** 真正要发出去了才扣全站当天的次数：排队时被挡下、网页等不及走了的，都不算 */
const spend = (kind) => { left(kind).n++ }
// 高德个人 Key 每秒三次左右：所有转发排成一队。队太长时网页早就等不及了，直接说忙；一位访客也不能把队占满
let tail = Promise.resolve(), waiting = 0
const lined = new Map()
async function slot(req, res) {
  const id = who(req), n = lined.get(id) ?? 0
  if (waiting >= 30 || n >= 8) throw new Refuse(503, n >= 8 ? '前面几次还没查完，稍后再试' : '同时在查高德的人太多，稍后再试')
  waiting++; lined.set(id, n + 1)
  const mine = tail
  tail = mine.then(() => (res.destroyed ? null : new Promise((r) => setTimeout(r, 340))))
  await mine
  waiting--
  const k = lined.get(id) - 1
  if (k > 0) lined.set(id, k); else lined.delete(id)
  if (res.destroyed) throw new Refuse(499, '网页已经不等了')
}
/** 大模型又慢又贵，同时只问这么多个 */
const ASKING = 4
let asking = 0
/** 只留问答用得到的几项，别的一概不转：不然别人能拿它当免费接口，换贵的模型、要很长的回答 */
function forLlm(buf) {
  let j
  try { j = JSON.parse(buf.toString('utf8')) } catch { /* 下面一起拦 */ }
  if (!Array.isArray(j?.messages) || !j.messages.length) throw new Refuse(400, '问大模型的内容写得不对')
  const model = LLM.model || (typeof j.model === 'string' ? j.model : '')
  if (!model) throw new Refuse(400, '没有写模型名：设环境变量 LLM_MODEL，或在网页「依据」里填')
  return JSON.stringify({ model, messages: j.messages, ...(Array.isArray(j.tools) && j.tools.length ? { tools: j.tools } : {}), temperature: 0.2, max_tokens: 4096 })
}

// ── 转发 ──
const secrets = [WEB, JS, CODE, LLM?.key].filter((k) => k && k.length >= 4)
/** 高德有的报错会把 Key 原样带回来，先抹掉 */
const hide = (text) => secrets.reduce((t, k) => t.replaceAll(k, '***').replaceAll(encodeURIComponent(k), '***'), text)
const send = (res, code, body, type = 'application/json; charset=utf-8', more = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...more }); res.end(body) }
/** 出错也按高德的格式回，网页同一处就能看懂；用 script 标签来取的，包成回调 */
const fail = (res, code, info, callback) => {
  const j = JSON.stringify({ status: '0', infocode: `AE${code}`, info, error: { message: info } })
  if (callback && /^[\w$.]{1,80}$/.test(callback)) send(res, 200, `${callback}(${j})`, TYPES['.js'])
  else send(res, code, j)
}
const body = (req, max = MAX_BODY) => new Promise((ok, no) => { let n = 0; const parts = []; req.on('data', (c) => { n += c.length; if (n > max) { no(new Refuse(413, '请求太大')); req.pause() } else parts.push(c) }); req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no) })

async function pass(res, url, { wait = 10000, name = '高德', jsonp = false, keep = [], ...init } = {}) {
  let r, data
  try {
    r = await fetch(url, { ...init, signal: AbortSignal.timeout(wait) })
    data = Buffer.from(await r.arrayBuffer())
  } catch (e) { throw e?.name === 'TimeoutError' ? new Refuse(504, `${name} ${wait / 1000} 秒没有回应，稍后再试`) : new Refuse(502, `连不上${name}，检查这台机器的网络`) }
  // JS API 用 script 标签取数据，高德却标成 json；我们带了 nosniff，不改类型浏览器就不执行
  const type = jsonp ? TYPES['.js'] : r.headers.get('content-type') ?? 'application/json; charset=utf-8'
  const more = Object.fromEntries(keep.flatMap((k) => (r.headers.get(k) ? [[k, r.headers.get(k)]] : [])))
  send(res, r.status, /text|json|javascript|xml/.test(type) ? hide(data.toString('utf8')) : data, type, more)
}

const server = createServer(async (req, res) => {
  let callback
  try {
    const u = new URL(req.url, 'http://x'), path = u.pathname
    if (!known(req.headers.host)) return fail(res, 403, '这个网址不在允许的范围里。对外的域名要写进环境变量 PUBLIC_HOST')
    if (path === '/config.js') {
      const map = LIMIT.amap.day > 0, chat = LLM && LIMIT.llm.day > 0
      const c = { jsKey: map ? JS : '', serviceHost: map && JS && CODE ? './_AMapService' : '', api: map && WEB ? './amap' : '', llm: chat ? { baseUrl: './llm', key: 'server', model: LLM.model } : {} }
      return send(res, 200, `window.AFTEREVENT_CONFIG = ${JSON.stringify(c)}\n`, TYPES['.js'])
    }
    if (/^\/(_AMapService|amap|llm)\//.test(path) && !own(req)) return fail(res, 403, '只供本页使用')
    if (path.startsWith('/_AMapService/')) {
      if (!CODE) return fail(res, 404, '没有配置安全密钥')
      const rest = path.slice('/_AMapService'.length), q = new URLSearchParams(u.searchParams)
      callback = q.get('callback')
      q.set('jscode', CODE)
      knock('amap', req)
      await slot(req, res)
      spend('amap')
      return await pass(res, `${rest.startsWith('/v4/map/styles') ? 'https://webapi.amap.com' : 'https://restapi.amap.com'}${rest}?${q}`, { jsonp: q.has('callback') })
    }
    if (path.startsWith('/amap/rest/')) {
      const p = path.slice('/amap/rest'.length)
      if (!WEB || !REST.has(p)) return fail(res, 404, '没有开放这个接口')
      const q = new URLSearchParams(u.searchParams)
      q.set('key', WEB)
      knock('amap', req)
      await slot(req, res)
      spend('amap')
      return await pass(res, `https://restapi.amap.com${p}?${q}`)
    }
    if (path === '/amap/mcp' && req.method === 'POST') {
      if (!WEB) return fail(res, 404, '没有配置 Web 服务 Key')
      const b = await body(req), headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
      for (const k of ['mcp-session-id', 'mcp-protocol-version']) if (req.headers[k]) headers[k] = req.headers[k]
      knock('amap', req)
      await slot(req, res)
      spend('amap')
      return await pass(res, `https://mcp.amap.com/mcp?key=${encodeURIComponent(WEB)}`, { method: 'POST', body: b, headers, wait: 18000, name: '高德 MCP', keep: ['mcp-session-id'] })
    }
    if (path === '/llm/chat/completions' && req.method === 'POST') {
      if (!LLM) return fail(res, 404, '没有配置大模型')
      knock('llm', req)
      const b = forLlm(await body(req, LLM_BODY))
      if (asking >= ASKING) throw new Refuse(503, '同时在问大模型的人太多，过几秒再试')
      spend('llm'); asking++
      try {
        return await pass(res, `${LLM.base}/chat/completions`, { method: 'POST', body: b, headers: { 'content-type': 'application/json', authorization: `Bearer ${LLM.key}` }, wait: 90000, name: '大模型' })
      } finally { asking-- }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, '不支持')
    const file = normalize(join(ROOT, path === '/' ? 'index.html' : decodeURIComponent(path)))
    if (!file.startsWith(ROOT + sep) || /[\\/]\./.test(file.slice(ROOT.length)) || file.endsWith('server.mjs')) return fail(res, 404, '没有这个文件')
    send(res, 200, await readFile(file), TYPES[extname(file)] ?? 'application/octet-stream')
  } catch (e) {
    if (res.headersSent || res.destroyed) return res.end()
    if (e instanceof Refuse) fail(res, e.status, e.message, callback)
    else if (e?.code === 'ENOENT' || e?.code === 'EISDIR') fail(res, 404, '没有这个文件')
    else if (e instanceof URIError || e?.code === 'ERR_INVALID_URL') fail(res, 400, '网址写得不对')
    else fail(res, 502, '转发失败', callback)
  }
})
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `端口 ${PORT} 已被占用，换一个：node server.mjs ${PORT < 65535 ? PORT + 1 : 8787}` : e.code === 'EACCES' ? `没有权限用端口 ${PORT}，换一个 1024 以上的：node server.mjs 8787` : e.message); process.exit(1) })
server.listen(PORT, HOST, () => {
  if (!existsSync(join(ROOT, 'index.html'))) console.log('还没有生成网页，先运行 npm run build')
  console.log(`胡不归：http://${HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST}:${PORT}`)
  const half = (env.LLM_BASE_URL || env.LLM_KEY || env.LLM_MODEL) && !LLM ? `缺 ${[!env.LLM_BASE_URL && 'LLM_BASE_URL', !env.LLM_KEY && 'LLM_KEY'].filter(Boolean).join('、')}，还没启用` : ''
  console.log([
    `高德底图 ${JS && CODE ? '已接入' : JS ? '缺 AMAP_JS_CODE，还没接入' : '未配置'}`, `高德 Web 服务和 MCP ${WEB ? '已接入' : '未配置'}`,
    `大模型 ${LLM?.model ? '已接入' : LLM ? '缺 LLM_MODEL，还没启用；可设环境变量，或在网页「依据」里填模型名' : half || '未配置，用内置的指令理解'}`,
  ].join('；'))
  if ((!inside || PUBLIC.length) && (WEB || CODE || LLM)) console.log(`现在别的机器也能打开，查高德和大模型用的都是你的额度。查高德，每位访客每分钟最多 ${LIMIT.amap.minute} 次，全站每天最多 ${LIMIT.amap.day} 次。`)
  if (PUBLIC.length && env.TRUST_PROXY !== '1') console.log('前面如果有 Nginx、Caddy 这类反向代理，要加 TRUST_PROXY=1，不然所有访客合用一份每分钟次数。直接对外的不用加。')
})
