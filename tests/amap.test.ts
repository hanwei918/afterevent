/** 高德这一层的解析和判断。返回内容是照文档字段手写的假数据，不是高德的真实结果 */
import { spawn, type ChildProcess } from 'node:child_process'
import { request } from 'node:http'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { stillQuery, thin } from '../src/amap/still.ts'
import { AmapDown, AmapError, AmapRest, explain, fetchTransport, fixOf, hhmm, jamKm, mask, nextDay, parseTransit, roadsOf, troubleOf, type Transport } from '../src/amap/rest.ts'
import { parkingNear, parkingNote } from '../src/amap/parking.ts'
import { latest, nightPlan, oddSay, ourLast, railOnly, tally, verdictOf, verify } from '../src/amap/verify.ts'
import { dateFor, dayText } from '../src/amap/date.ts'
import { jsTransport, loadAmap, needsReload } from '../src/amap/jsapi.ts'
import { events, McpClient } from '../src/amap/mcp.ts'
import { canLlm, llmMissing, loadConfig, mergeConfig, savedConfig, saveConfig } from '../src/amap/config.ts'
import { dropPass, heldPass, openPass, packPass, takePass } from '../src/amap/pass.ts'
import { busUri, driveUri, searchUri } from '../src/amap/uri.ts'
import { TOOLS } from '../src/agent/tools.ts'
import { makeContext } from '../src/node/context.ts'
import { CASES, caseScenario } from '../src/app/analysis/cases.ts'
import type { Scenario } from '../src/app/state/scenario.ts'
import { freePort } from './port.ts'

const walk = (s: number) => ({ duration: String(s) })
const bus = (o: any) => ({ buslines: [{ name: o.n, type: o.t ?? '地铁线路', duration: String(o.d * 60), departure_stop: { name: o.a }, arrival_stop: { name: o.b }, station_end_time: o.last }] })
const rail = { duration: '3000', walking_distance: '900', missed: '1', nightflag: '0', segments: [{ walking: walk(600), bus: bus({ n: '地铁8号线(朱辛庄--瀛海)', a: '奥体中心', b: '北土城', d: 5, last: '2314' }) }, { walking: walk(240), bus: bus({ n: '地铁10号线内环', a: '北土城', b: '惠新西街南口', d: 6, last: '2320' }) }, { walking: walk(300) }] }
const nightBus = { duration: '4200', walking_distance: '700', missed: '0', nightflag: '1', segments: [{ walking: walk(300), bus: bus({ n: '夜30路(a--b)', t: '普通公交线路', a: '北辰西路地铁站', b: '天通苑', d: 60, last: '0450' }) }] }

describe('高德返回的解析', () => {
  it('时刻写法', () => { expect(hhmm('2314')).toBe(1394); expect(hhmm('0:15')).toBe(1455); expect(hhmm('')).toBeNull(); expect(nextDay('2026-12-31')).toBe('2027-1-1') })
  it('站名带「地铁站」的公交不当成地铁', () => { expect(parseTransit(rail).legs.every((l) => l.metro)).toBe(true); expect(parseTransit(nightBus).legs[0].metro).toBe(false) })
  it('倒推最晚时刻：取每一段里最紧的', () => {
    const t = parseTransit(rail)
    expect(railOnly(t)).toBe(true)
    // 进站台：8 号线 23:14；10 号线 23:20 减去坐 5 分、换乘 4 分 = 23:11
    expect(latest(t, false)).toBe(23 * 60 + 11)
    expect(latest(t, true)).toBe(23 * 60 + 1)
  })
  it('夜班方案：地铁段赶不上的不要，夜班公交留下', () => {
    const plans = [rail, nightBus].map(parseTransit)
    expect(nightPlan(plans, 23 * 60 + 30)?.legs[0].line).toContain('夜30路')
    expect(nightPlan([parseTransit(rail)], 23 * 60 + 30)).toBeNull()
  })
})
describe('请求', () => {
  const seen: { path: string; q: Record<string, string> }[] = []
  const fake: Transport = async (path, q) => { seen.push({ path, q }); return path.includes('transit') ? { status: '1', route: { taxi_cost: '88', distance: '20000', transits: [rail, nightBus] } } : path.includes('walking') ? { status: '1', route: { paths: [{ distance: '1234', cost: { duration: '900' } }] } } : { status: '0', infocode: '10001', info: 'INVALID_USER_KEY' } }
  const rest = new AmapRest(fake, { perSecond: 1000 })
  it('过了零点，日期写第二天', async () => { await rest.transit([116, 39], [116, 40], { date: '2026-12-31', at: 24 * 60 + 5, night: true }); expect(seen.at(-1)!.q).toMatchObject({ date: '2027-1-1', time: '0:05', nightflag: '1' }) })
  it('步行只取路程', async () => expect(await rest.walk([116, 39], [116, 40])).toMatchObject({ meters: 1234, minutes: 15 }))
  it('Key 不对时说人话', async () => { await expect(rest.geocode('x')).rejects.toThrow('高德 Key 不对或已过期') })
  it('末班过后怎么回', async () => {
    const c = makeContext({}); c.rest = rest
    const r = await TOOLS.find((t) => t.name === 'after_last_train')!.run(c, { place: '天通苑', leave: '23:40' })
    expect(r.text).toContain('夜30路'); expect(r.text).toContain('88 元')
  })
  // 原来报错，现在先给不用 Key 的链接，再说接入高德能多给什么
  it('没接高德时，要 Key 的工具给链接，也说清楚怎么接入', async () => { const c = makeContext({}), r = await TOOLS.find((t) => t.name === 'after_last_train')!.run(c, { place: '天通苑' }); expect(r.text).toContain('接入高德'); expect(r.text).toContain('uri.amap.com') })
})
it('公交、搜索的链接照官方文档写：没有打车这一种，夜里只要不坐地铁的走法', () => {
  const at = { name: '国家体育场', lng: 116.396535, lat: 39.992818 }, home = { name: '天通苑地铁站', lng: 116.41, lat: 40.07 }
  const bus = new URL(busUri(at, home)), night = new URL(busUri(at, home, true)), find = new URL(searchUri('国家体育场 停车场', at))
  expect([bus.searchParams.get('mode'), bus.searchParams.get('policy')]).toEqual(['bus', '0']); expect([night.searchParams.get('mode'), night.searchParams.get('policy')]).toEqual(['bus', '3']); expect(night.searchParams.get('to')).toBe('116.410000,40.070000,天通苑地铁站')
  expect(find.pathname).toBe('/search'); expect(find.searchParams.get('keyword')).toBe('国家体育场 停车场'); expect(find.searchParams.get('city')).toBe('110000'); expect(find.searchParams.get('center')).toBe('116.396535,39.992818')
  for (const u of [bus, night, find]) { expect(u.host).toBe('uri.amap.com'); expect(u.search).not.toContain('key=') }
})
it('司机导航链接不带 Key，参数写全', () => {
  const u = new URL(driveUri({ name: '国家体育场', lng: 116.396535, lat: 39.992818 }, { name: '安华桥地铁站', lng: 116.39, lat: 39.96 }))
  expect(u.host).toBe('uri.amap.com'); expect(u.searchParams.get('mode')).toBe('car'); expect(u.searchParams.get('from')).toBe('116.396535,39.992818,国家体育场'); expect(u.search).not.toContain('key')
})

afterEach(() => { vi.unstubAllGlobals() })
const json = (o: unknown, h: Record<string, string> = {}, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...h } })
/** 一直不回的上游，只听取消 */
const hang = (_: unknown, init: RequestInit = {}) => new Promise<Response>((_ok, no) => init.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))))

describe('向高德问哪一天', () => {
  const at = (x: string) => new Date(`${x}+08:00`)
  it('写了日期就用那天', () => expect(dateFor({ service: 'weekday', date: '2026-12-31' }, at('2026-12-24T03:00:00'))).toEqual({ date: '2026-12-31', note: null }))
  it('没写日期，用下一个同类的日子，按北京时间算', () => {
    expect(dateFor({ service: 'weekend' }, at('2026-12-24T01:00:00')).date).toBe('2026-12-26')
    expect(dateFor({ service: 'weekday' }, at('2026-12-26T01:00:00')).date).toBe('2026-12-28')
  })
  it('过去的场次换成同类的日子，并且说明', () => {
    const x = dateFor({ service: 'weekend', date: '2024-10-26' }, at('2026-12-24T12:00:00'))
    expect(x.date).toBe('2026-12-26'); expect(x.note).toContain('已经过去'); expect(x.note).toContain(dayText(x.date))
  })
  it('散场后过了零点，还算当晚', () => {
    expect(dateFor({ service: 'weekday', date: '2026-12-31' }, at('2027-01-01T01:30:00')).note).toBeNull()
    expect(dateFor({ service: 'weekday', date: '2026-12-31' }, at('2027-01-01T05:00:00')).note).not.toBeNull()
  })
})

describe('和高德比', () => {
  const f = 21 * 60, x = (ours: number, amap: number | null) => ({ ours, amap, floor: f })
  it('差 5 分钟以内算对得上，更早更晚分开记', () => {
    expect([x(1340, 1336), x(1340, 1330), x(1340, 1350), x(1340, null), x(-1, 1350), x(-1, f)].map(verdictOf)).toEqual(['same', 'earlier', 'later', 'none', 'later', 'same'])
  })
  it('没法对照的不进分母', () => expect(tally([x(1340, 1336), x(1340, 1330), x(1340, null)])).toEqual({ same: 1, earlier: 1, later: 0, none: 1, all: 3, compared: 2, spread: 4 }))
})

it('有延时公告的场次：高德还是平常的末班时，按平常的比，另外给出公告后的时刻；已经收录了就按公告比', async () => {
  const c = makeContext({}), nest = CASES.find((x) => x.set.notice?.[0].line === '8号线')!, s = { ...c.event, ...caseScenario(nest) } as Scenario
  const st = c.model.packs.networks[s.service].stations, d = st.findIndex((x) => x.n === '瀛海'), from = c.model.strictLast(s, d, 25 * 60)
  const say = async (last: string) => verify(new AmapRest(async () => ({ status: '1', route: { transits: [{ duration: '3600', segments: [{ walking: walk(600), bus: bus({ n: '地铁8号线(朱辛庄--瀛海)', a: '奥林匹克公园', b: '瀛海', d: 60, last }) }] }] } }), { perSecond: 1000 }), c.model, s, d, from, '2026-12-26')
  const usual = await say('2310')
  expect(usual.via).toBe('奥林匹克公园'); expect(usual.told).toBeGreaterThan(usual.ours + 10)
  const h = usual.told!, known = await say(`${String(Math.floor(h / 60) % 24).padStart(2, '0')}${String(h % 60).padStart(2, '0')}`)
  expect(known.told).toBeNull(); expect(known.ours).toBe(usual.told)
})

describe('末班核对挑哪个站来比', () => {
  const c = makeContext({}), s = { ...c.event } as Scenario, st = c.model.packs.networks[s.service].stations, d = st.findIndex((x) => x.n === '瀛海'), from = c.model.strictLast(s, d, 25 * 60)
  const plan = (a: string, last: string, seconds: number) => ({ duration: '3600', segments: [{ walking: walk(seconds), bus: bus({ n: '地铁8号线(朱辛庄--瀛海)', a, b: '瀛海', d: 60, last }) }] })
  const ask = (...transits: unknown[]) => verify(new AmapRest(async () => ({ status: '1', route: { transits } }) as any, { perSecond: 1000 }), c.model, s, d, from, '2026-12-26')
  const gate = (n: string) => c.model.access(s).find((a) => st[a.station].n === n)!.walk
  it('比的是最晚几点走出场馆：进站晚几分钟、但要多走十几分钟的不算更晚', async () => {
    const more = gate('奥林匹克公园') - gate('奥体中心'); expect(more).toBeGreaterThan(2)
    const x = await ask(plan('奥林匹克公园', '2312', 600), plan('奥体中心', '2310', 600))
    expect(x.via).toBe('奥体中心'); expect(x.exit).toBe(23 * 60 + 10 - gate('奥体中心'))
  })
  it('要先走很远去别的站进站，没法对照，说清是哪一站', async () => { const x = await ask(plan('前门', '2330', 5400)); expect(x.amap).toBeNull(); expect(x.note).toContain('前门'); expect(x.note).toContain('比不了') })
  it('环线一趟车跑好几圈，同一站的末班要取最后一次经过，不是第一次', () => {
    const c = makeContext({}), s = { ...c.event, service: 'weekend' } as Scenario
    expect(ourLast(c.model, s, { line: '地铁10号线内环', from: '大红门', to: '首经贸', ride: 12 })).toBeGreaterThan(23 * 60)
    expect(ourLast(c.model, s, { line: '地铁2号线', from: '西直门', to: '东直门', ride: 14 })).toBeGreaterThan(22 * 60 + 30)
  })
  it('高德的末班比开得到目的地的最后一班晚很多：点名，信我们的时刻表', async () => { const x = await ask(plan('奥体中心', '2359', 600)); expect(x.odd).toMatchObject([{ line: '8 号线', station: '奥体中心' }]); expect(oddSay(x)).toContain('这里按早的算') })
})

describe('高德没有回应、报错时', () => {
  it('到时限就放手，后面的照常查', async () => {
    let n = 0
    vi.stubGlobal('fetch', (u: string, init: RequestInit) => (n++ > 1 ? Promise.resolve(json({ status: '1', geocodes: [{ location: '116.1,39.9', formatted_address: '某地', district: '朝阳区' }] })) : hang(u, init)))
    const api = new AmapRest(fetchTransport('k123456', undefined, 40), { perSecond: 1000 }), a = api.geocode('甲'), b = api.geocode('乙')
    await expect(a).rejects.toThrow('秒没有回应')
    expect((await b)?.name).toBe('某地')
  })
  it('断一次自动再试，界面上只记最后的结果；取消了就不再试', async () => {
    let n = 0
    const seen: string[] = [], ok = { status: '1', geocodes: [{ location: '116.1,39.9', formatted_address: '某地', district: '朝阳区' }] }
    vi.stubGlobal('fetch', async (u: string) => { if (n++ % 2 === 0) throw new TypeError('fetch failed'); return u.includes('staticmap') ? new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }) : json(ok) })
    const api = new AmapRest('k123456', { perSecond: 1000, seen: (_, y) => seen.push(y) })
    expect((await api.geocode('甲'))?.name).toBe('某地'); expect(await api.still({ size: '1*1' })).toMatch(/^blob:/); expect(seen).toEqual(['ok', 'ok']); expect(n).toBe(4)
    n = 0
    vi.stubGlobal('fetch', async () => { n++; throw new DOMException('x', 'AbortError') })
    await expect(api.geocode('乙')).rejects.toThrow(); expect(n).toBe(1)
  })
  it('回的不是 JSON，用中文说', async () => { vi.stubGlobal('fetch', async () => new Response('<html>502</html>', { status: 502 })); await expect(new AmapRest('k123456').geocode('甲')).rejects.toThrow('高德暂时不通（502）') })
  it('报错里的 Key 要抹掉', async () => {
    vi.stubGlobal('fetch', async () => json({ status: '0', infocode: '99999', info: 'user key=k123456 is bad' }))
    const e = await new AmapRest('k123456').geocode('甲').catch((x) => x as Error) as Error
    expect(e.message).toContain('***'); expect(e.message).not.toContain('k123456')
    expect(mask('a/b=1 a%2Fb%3D1 x', ['a/b=1', '', undefined, 'x'])).toBe('*** *** x')
  })
  it('静态地图：路线抽稀后形状不变，网址不会太长；最多画 4 条', () => {
    const wave = (k: number): [number, number][] => Array.from({ length: 900 }, (_, i) => [116.39 + i * 0.0002, 39.99 - k * 0.02 * Math.sin(i / 140)])
    const x = thin(wave(1)); expect(x.length).toBeLessThanOrEqual(60); expect(x[0]).toEqual(wave(1)[0]); expect(x.at(-1)).toEqual(wave(1).at(-1))
    // 抽掉的点离剩下的折线不超过约 80 米
    const off = Math.max(...wave(1).map(([px, py]) => { const i = Math.max(1, x.findIndex((q) => q[0] >= px)), [a, b] = [x[i - 1], x[i]]; return Math.abs(py - (a[1] + ((px - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1]))) * 111 }))
    expect(off).toBeLessThan(0.08)
    const q = stillQuery({ size: [600, 420], paths: [1, 2, 3, 4, 5].map(wave), marks: [{ text: '发', at: [116.39, 39.99] }], labels: [{ text: '6 号线,一|号：站', at: [116.4, 39.9] }] })
    expect(q.paths.split('|')).toHaveLength(4); expect(q.labels).toBe('6号线一号站,0,1,22,0xffffff,0x1a49c8:116.40000,39.90000'); expect(q.markers).toBe('large,0xc8372d,发:116.39000,39.99000')
    expect(new URLSearchParams(q).toString().length).toBeLessThan(9000)
  })
  it('静态地图：回来的是图就给地址，回来的是报错就说原因，不带出 Key；借 JS API 时没有这一项', async () => {
    const seen: [string, string][] = [], api = new AmapRest('k123456', { perSecond: 1000, seen: (p, ok) => seen.push([p, ok]) })
    vi.stubGlobal('fetch', async (u: string) => { expect(u).toContain('/v3/staticmap?'); return new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/png' } }) })
    expect(await api.still({ size: '1*1' })).toMatch(/^blob:/)
    vi.stubGlobal('fetch', async () => new Response('{"status":"0","info":"BAD k123456","infocode":"99999"}', { headers: { 'content-type': 'application/json' } }))
    const e = await api.still({ size: '1*1' }).catch((x) => x as Error) as Error
    expect(e.message).toContain('高德返回错误'); expect(e.message).not.toContain('k123456'); expect(seen).toEqual([['/v3/staticmap', 'ok'], ['/v3/staticmap', 'bad']])
    expect(api.canStill).toBe(true); expect(new AmapRest(async () => ({})).canStill).toBe(false)
  })
  it('0 分钟的行车时间当成没查到', async () => { const t: Transport = async () => ({ status: '1', route: { paths: [{ distance: '0', cost: { duration: [] } }] } }); await expect(new AmapRest(t).drive([116, 39], [116, 40])).rejects.toThrow('规划不出') })
})

describe('借 JS API 查', () => {
  it('插件一直不回，也按时限放手', async () => {
    vi.stubGlobal('window', { AMap: { Map: {}, plugin: () => {} } })
    await expect(jsTransport({ jsKey: 'A' }, 30)('/v3/geocode/geo', {})).rejects.toThrow('没有回应')
  })
  it('同一把 Key 没加载成功可以再试，换一把要刷新', async () => {
    let n = 0
    vi.stubGlobal('window', {}); vi.stubGlobal('document', { createElement: () => ({}), head: { append: (x: { onerror: () => void }) => { n++; x.onerror() } } })
    await expect(loadAmap({ jsKey: 'A' })).rejects.toThrow('没加载出来'); await expect(loadAmap({ jsKey: 'A' })).rejects.toThrow('没加载出来')
    expect(n).toBe(2); expect(needsReload({ jsKey: 'A' })).toBe(false); expect(needsReload({ jsKey: 'B' })).toBe(true)
    await expect(loadAmap({ jsKey: 'B' })).rejects.toThrow('刷新网页后生效')
  })
})

describe('MCP 客户端', () => {
  /** 假的 MCP 服务：发会话编号，用 CRLF 的事件流回话 */
  const fake = (log: { method: string; h: Record<string, string> }[], expire = 0) => {
    let session = 0, calls = 0
    return async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body)), h = init.headers as Record<string, string>
      log.push({ method: b.method, h })
      if (b.method === 'initialize') return json({ jsonrpc: '2.0', id: b.id, result: { protocolVersion: '2025-03-26' } }, { 'mcp-session-id': `s${++session}` })
      if (b.id == null) return new Response(null, { status: 202 })
      if (b.method === 'tools/list') return json({ jsonrpc: '2.0', id: b.id, result: { tools: [{ name: 'maps_geo' }] } })
      if (++calls === expire) return new Response('session gone', { status: 404 })
      return new Response(`: ping\r\n\r\nevent: message\r\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: b.id, result: { content: [{ type: 'text', text: '{"ok":1}' }] } })}\r\n\r\n`, { headers: { 'content-type': 'text/event-stream' } })
    }
  }
  it('事件流：CRLF、LF 都认，几行 data 接起来', () => { expect(events('data: {"a":\r\ndata: 1}\r\n\r\ndata: 2\r\n\r\n')).toEqual(['{"a":\n1}', '2']); expect(events('id: 1\ndata:x\n\n')).toEqual(['x']) })
  it('握手后每次都带会话编号和协议版本', async () => {
    const log: { method: string; h: Record<string, string> }[] = []
    vi.stubGlobal('fetch', fake(log))
    expect(await new McpClient('https://x/mcp').call('maps_geo', {})).toEqual({ ok: 1 })
    expect(log[0].h).not.toHaveProperty('mcp-session-id')
    for (const x of log.slice(1)) expect(x.h).toMatchObject({ 'mcp-session-id': 's1', 'mcp-protocol-version': '2025-03-26' })
  })
  it('会话过期就重新握手一次', async () => {
    const log: { method: string; h: Record<string, string> }[] = []
    vi.stubGlobal('fetch', fake(log, 1))
    expect(await new McpClient('https://x/mcp').call('maps_geo', {})).toEqual({ ok: 1 })
    expect(log.filter((x) => x.method === 'initialize')).toHaveLength(2); expect(log.at(-1)!.h['mcp-session-id']).toBe('s2')
  })
  it('没回应、回网页、报错带 Key，都说人话', async () => {
    vi.stubGlobal('fetch', hang); await expect(new McpClient('https://x/mcp?key=k123456', { wait: 30 }).connect()).rejects.toThrow('高德 MCP')
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 502 })); await expect(new McpClient('https://x/mcp').connect()).rejects.toThrow('高德 MCP 暂时不通（502）')
    vi.stubGlobal('fetch', async () => json({ jsonrpc: '2.0', id: 1, error: { message: 'bad key k123456' } })); await expect(new McpClient('https://x/mcp?key=k123456').connect()).rejects.toThrow('bad key ***')
  })
})

describe('配置', () => {
  const page = (given: object) => { const box = new Map<string, string>(); vi.stubGlobal('window', { AFTEREVENT_CONFIG: given }); vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v) }, removeItem: (k: string) => { box.delete(k) } }); return box }
  const given = { jsKey: 'J1', serviceHost: './_AMapService', api: './amap', llm: { baseUrl: './llm', key: 'server', model: '' } }
  it('服务端下发的不写进浏览器，只存手填的', () => {
    const box = page(given)
    expect(saveConfig({ ...loadConfig(), llm: { ...loadConfig().llm, model: 'm1' } })).toBe(true)
    expect(JSON.parse([...box.values()][0])).toEqual({ llm: { model: 'm1' } })
    expect(canLlm(loadConfig())).toBe(true)
  })
  it('换了 JS Key，就不再沿用另一把 Key 的密钥和转发', () => { const c = mergeConfig(given, { jsKey: 'J2', jsCode: 'C2' }); expect(c.jsKey).toBe('J2'); expect(c.jsCode).toBe('C2'); expect(c.serviceHost).toBeUndefined(); expect(c.api).toBe('./amap') })
  it('大模型只填了一部分，说出缺哪几项', () => { expect(llmMissing(given)).toEqual(['模型名']); expect(llmMissing({})).toEqual([]) })
  it('浏览器不让存时要知道', () => { page({}); vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('满了') }, removeItem: () => {} }); expect(saveConfig({ jsKey: 'J' })).toBe(false); expect(savedConfig()).toEqual({}) })
})

describe('server.mjs 的转发', () => {
  const kids: ChildProcess[] = []
  let PORT = 0, LIMITED = 0
  // 假上游：把收到的地址和头原样回显，另外给一个会话编号
  const preload = `data:text/javascript,${encodeURIComponent(`globalThis.fetch = async (u, i = {}) => new Response(JSON.stringify({ status: '1', url: String(u), headers: i.headers ?? {} }), { headers: { 'content-type': 'application/json', 'mcp-session-id': 'up-1' } })`)}`
  const up = (port: number, env: Record<string, string>) => new Promise<void>((ok, no) => {
    const k = spawn('node', ['--import', preload, 'server.mjs', String(port)], { env: { PATH: process.env.PATH, AMAP_WEB_KEY: 'webkey123', AMAP_JS_KEY: 'jskey123', AMAP_JS_CODE: 'code123', LLM_BASE_URL: 'https://llm.test/v1', LLM_KEY: 'llmkey123', ...env } as any, stdio: ['ignore', 'pipe', 'pipe'] })
    kids.push(k); k.stdout!.on('data', () => ok()); k.stderr!.on('data', (d) => no(new Error(String(d))))
  })
  const get = (path: string, h: Record<string, string> = {}, o: { port?: number; body?: string } = {}) => new Promise<{ status: number; head: Record<string, any>; text: string; j: any }>((ok, no) => {
    const port = o.port ?? PORT, r = request({ host: '127.0.0.1', port, path, method: o.body == null ? 'GET' : 'POST', headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...h } }, (res) => { let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => { let j: any = null; try { j = JSON.parse(t) } catch { /* 不是 JSON */ } ok({ status: res.statusCode!, head: res.headers, text: t, j }) }) })
    r.on('error', no); r.end(o.body)
  })
  beforeAll(async () => { PORT = await freePort(); LIMITED = await freePort(); await Promise.all([up(PORT, {}), up(LIMITED, { AMAP_DAILY: '2' })]) })
  afterAll(() => { for (const k of kids) k.kill() })
  it('下发的配置里只有 JS Key', async () => { const t = (await get('/config.js')).text; expect(t).toContain('jskey123'); for (const k of ['webkey123', 'code123', 'llmkey123']) expect(t).not.toContain(k) })
  it('只转发列出的接口，回来的内容里没有 Key', async () => {
    const a = await get('/amap/rest/v3/geocode/geo?address=x')
    expect(a.j.url).toContain('https://restapi.amap.com/v3/geocode/geo?address=x&key=***'); expect(a.text).not.toContain('webkey123')
    expect(await get('/amap/rest/v3/ip')).toMatchObject({ status: 404, j: { infocode: 'AE404' } })
    expect((await get('/_AMapService/v3/anything?s=rsv3')).j.url).toContain('jscode=***')
  })
  it('别的网站、别的域名借不走', async () => {
    expect((await get('/amap/rest/v3/geocode/geo?address=x', { origin: 'https://evil.test' })).status).toBe(403)
    expect((await get('/', { host: 'evil.test' })).status).toBe(403)
    expect((await get('/config.js', { host: `localhost:${PORT}` })).status).toBe(200)
  })
  it('MCP 的会话编号和协议版本两头都转', async () => {
    const r = await get('/amap/mcp', { 'mcp-session-id': 'mine', 'mcp-protocol-version': '2025-03-26' }, { body: '{}' })
    expect(r.head['mcp-session-id']).toBe('up-1'); expect(r.j.headers).toMatchObject({ 'mcp-session-id': 'mine', 'mcp-protocol-version': '2025-03-26' })
  })
  it('次数用完了，说清楚，网页也看得懂', async () => {
    const one = () => get('/amap/rest/v3/geocode/geo?address=x', {}, { port: LIMITED })
    await one(); await one()
    const r = await one()
    expect(r.status).toBe(429); expect(r.j.infocode).toBe('AE429')
    vi.stubGlobal('fetch', async () => json(r.j, {}, 429))
    await expect(new AmapRest(fetchTransport('', '/amap/rest')).geocode('甲')).rejects.toThrow('今天查高德的次数用完了')
  })
  it('端口写错就说清楚', async () => { const k = spawn('node', ['server.mjs', '99999']); let t = ''; k.stderr.on('data', (d) => (t += d)); expect(await new Promise((r) => k.on('exit', r))).toBe(1); expect(t).toContain('1 到 65535') })
})

describe('核对结果归在哪一场', () => {
  it('打开就核对前 3 个；换了场馆只看新的，换回来不重查；站口和步行路程不点不查，也不自己套上', async () => {
    const { model: m } = makeContext({}), store = await import('../src/app/state/store.ts'), live = await import('../src/app/live/live.ts')
    const asked: string[] = []
    vi.stubGlobal('fetch', async (u: string) => {
      const x = new URL(u); asked.push(x.pathname)
      return json(x.pathname.includes('transit') ? { status: '1', route: { taxi_cost: [], transits: [rail] } } : x.pathname.includes('walking') ? { status: '1', route: { paths: [{ distance: '1500', cost: { duration: '900' } }] } } : { status: '0', infocode: '20800', info: '' })
    })
    const until = async (f: () => boolean) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); expect(f()).toBe(true) }
    const transit = () => asked.filter((p) => p.includes('transit')).length
    await store.boot(m.packs)
    live.config.value = { webKey: 'k123456' }
    live.startLive()
    const first = store.scenario.value, done = () => live.auto.value?.of === live.checkKey(store.scenario.value) && !live.auto.value.busy
    await until(done)
    expect([...live.checked.value.keys()]).toEqual(live.worst(store.base.value!, 3)); expect(transit()).toBe(3)
    // 加对策不影响末班，结果还在
    store.set({ specials: 4 }); expect(live.checked.value.size).toBe(3); store.set({ specials: 0 })
    expect(asked.filter((p) => p.includes('walking'))).toEqual([]); expect(live.walked.value.size).toBe(0)
    expect(store.scenario.value.walks).toBeUndefined()
    const other = m.packs.venues.find((v) => v.id !== first.venue)!
    store.set({ venue: other.id }); expect(live.checked.value.size).toBe(0)
    await until(done); expect(transit()).toBe(6)
    store.set({ venue: first.venue }); expect(live.checked.value.size).toBe(3)
    // 时刻表被公告改过，就是另一组结果
    expect(live.checkKey({ ...first, notice: [{ line: '8号线', until: 1440 }] as any })).not.toBe(live.checkKey(first))
    expect(live.checkKey({ ...first, attendance: 1000, end: first.end + 10, buses: 9 })).toBe(live.checkKey(first))
  })
})

describe('专用链接', () => {
  // 随手编的 32 位，不是真的 Key
  const pair = { jsKey: '00ff'.repeat(8), jsCode: 'fbef9a3c'.repeat(4) }
  const box = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } }
  const open = (hash: string) => {
    const loc = { hash, pathname: '/afterevent/', search: '' }, local = box(), session = box()
    vi.stubGlobal('location', loc); vi.stubGlobal('localStorage', local); vi.stubGlobal('sessionStorage', session); vi.stubGlobal('window', {})
    vi.stubGlobal('history', { state: null, replaceState: (_: unknown, __: string, url: string) => { loc.hash = url.includes('#') ? url.slice(url.indexOf('#')) : '' } })
    dropPass()
    return { loc, local, session }
  }
  it('装进去再取出来一样，结尾不是符号', () => {
    const t = packPass(pair)
    expect(openPass(t)).toEqual(pair); expect(t).toMatch(/^[\w-]{43}k$/); expect(t).not.toContain(pair.jsKey.slice(0, 8))
    expect(() => packPass({ ...pair, jsCode: '' })).toThrow('32 位')
  })
  it('可以再带一把大模型的 Key；自己填了大模型，就不用链接里的', () => {
    const key = 'sk-test-only-not-a-real-key-0001',
      t = packPass(pair, key)
    expect(t).not.toContain('sk-')
    expect(openPass(t)).toMatchObject({ ...pair, llm: { key, baseUrl: expect.stringContaining('dashscope') } })
    expect(openPass(packPass(pair, key, 'ws-1'))!.llm!.baseUrl).toBe(
      'https://ws-1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    )
    for (let n = 45; n < t.length; n++) expect(openPass(t.slice(0, n)), String(n)).toBeNull()
    expect(() => packPass(pair, 'abc')).toThrow('sk-')
    const { local, session } = open(`#live=${t}`)
    expect(takePass()).toBe('ok')
    expect(canLlm(loadConfig())).toBe(true)
    saveConfig({ ...loadConfig(), webKey: 'w' })
    expect(local.getItem('afterevent.config')).not.toContain('sk-')
    saveConfig({ llm: { baseUrl: 'https://llm.test/v1', key: 'mine', model: 'm' } })
    expect(loadConfig()).toMatchObject({ ...pair, llm: { key: 'mine', model: 'm' } })
    expect(openPass(session.getItem('afterevent.pass')!)).toEqual(pair)
  })
  it('读到就从地址栏抹掉，后面的场次留着', () => {
    const { loc, local } = open(`#live=${packPass(pair)}&nye2026&end=22%3A30`)
    expect(takePass()).toBe('ok'); expect(loc.hash).toBe('#nye2026&end=22%3A30')
    expect(loadConfig()).toEqual(pair); expect(takePass()).toBe('none')
    // 不进长期存储：手填别的东西存盘时，也不会把它顺带存进去
    saveConfig({ ...loadConfig(), llm: { model: 'x' } }); expect(local.getItem('afterevent.config')).not.toContain(pair.jsKey)
  })
  it('没复制全：说得出来，地址栏照样抹掉', () => {
    const { loc } = open(`#live=${packPass(pair).slice(0, -1)}`)
    expect(takePass()).toBe('broken'); expect(loc.hash).toBe(''); expect(heldPass()).toBeNull(); expect(loadConfig()).toEqual({})
  })
  it('以前手填过别的 Key，点了链接就用链接的；之后再手填，听手填的', () => {
    const { local } = open(`#live=${packPass(pair)}`)
    local.setItem('afterevent.config', JSON.stringify({ jsKey: 'old', jsCode: 'oldcode' })); takePass()
    expect(loadConfig()).toMatchObject(pair)
    saveConfig({ jsKey: 'mine', jsCode: 'minecode' }); expect(loadConfig()).toMatchObject({ jsKey: 'mine', jsCode: 'minecode' })
  })
  it('浏览器不让存也能用', () => {
    open(`#live=${packPass(pair)}`); vi.stubGlobal('sessionStorage', undefined)
    expect(takePass()).toBe('ok'); expect(heldPass()).toEqual(pair)
  })
})

describe('高德说不行的时候', () => {
  const no = (code: string, info = '') => ({ status: '0', infocode: code, info })
  it('原因写中文，怎么改看走的是哪条路', () => {
    for (const c of ['10001', '10002', '10003', '10005', '10006', '10007', '10008', '10009', '10012', '10013', '10026', '10041', '10044', '20801', '40002']) expect(explain(c, 'SOME_ENGLISH_NAME')).not.toMatch(/[A-Z_]{5,}/)
    expect(explain('10009', '', 'web')).toContain('「Web 服务」'); expect(explain('10009', '', 'proxy')).toContain('「Web 服务」'); expect(explain('10009', '', 'js')).toContain('「Web 端(JS API)」')
    expect(fixOf(new AmapError('10006', ''))).toContain('白名单'); expect(fixOf(new AmapError('10009', '', 'js'), 'js')).toContain('安全密钥'); expect(fixOf(new AmapError('10044', ''))).toContain('零点')
    expect([['10001', 'key'], ['10044', 'quota'], ['20802', null]].map(([c]) => troubleOf(new AmapError(c!, '')))).toEqual(['key', 'quota', null]); expect(troubleOf(new AmapDown('x'))).toBe('down')
  })
  it('只给英文名、不给编号，也认得出来', async () => {
    const api = new AmapRest(async () => ({ status: '0', info: 'USERKEY_PLAT_NOMATCH' }), { via: 'js' }), e = await api.geocode('甲').catch((x) => x)
    expect(e.code).toBe('10009'); expect(e.message).toContain('「Web 端(JS API)」')
  })
  it('Key 不对：排着队的都不发了；人再点，还问一次', async () => {
    let n = 0
    const api = new AmapRest(async () => (n++, no('10001')), { perSecond: 1000 }), all = await Promise.allSettled(['甲', '乙', '丙'].map((x) => api.geocode(x)))
    expect(all.map((x) => x.status)).toEqual(['rejected', 'rejected', 'rejected']); expect(n).toBe(1)
    await expect(api.geocode('丁')).rejects.toThrow('不对或已过期'); expect(n).toBe(2)
  })
  it('查了没给，和没查成，分开记', async () => {
    const seen: string[] = [], back = [{ status: '1', pois: [] }, no('20802'), no('10044')]
    const api = new AmapRest(async () => back.shift(), { perSecond: 1000, seen: (_, x) => seen.push(x) })
    expect(await api.around([116, 40], '1', 9)).toEqual([]); await expect(api.drive([116, 40], [117, 40])).rejects.toThrow('规划不出'); await expect(api.geocode('甲')).rejects.toThrow('额度')
    expect(seen).toEqual(['none', 'none', 'bad'])
  })
  it('公交慢，不挡着驾车', async () => {
    let free = () => {}
    const held = new Promise<void>((ok) => (free = ok)), api = new AmapRest(async (p) => { if (p.includes('transit')) await held; return { status: '1', route: { paths: [{ distance: '1', cost: { duration: '60' } }], transits: [] } } }, { perSecond: 1000 })
    const slow = [api.transit([116, 40], [117, 40]), api.transit([116, 40], [118, 40])]
    expect((await api.drive([116, 40], [117, 40])).minutes).toBe(1); free(); await Promise.all(slow)
  })
  it('同一个问题十分钟内只问一次；要重新查时照问；先问的人不要了，不连累后问的', async () => {
    let n = 0
    const api = new AmapRest(async () => (n++, { status: '1', route: { paths: [{ distance: '9', cost: { duration: '60' } }] } }), { perSecond: 1000 }), go = (sig?: AbortSignal, fresh = false) => api.drive([116, 40], [117, 40], sig, fresh)
    await Promise.all([go(), go()]); await go(); expect(n).toBe(1); await go(undefined, true); expect(n).toBe(2)
    const c = new AbortController(), a = api.walk([1, 1], [2, 2], c.signal), b = api.walk([1, 1], [2, 2])
    c.abort(); await expect(a).rejects.toThrow('已取消'); expect((await b).meters).toBe(9)
  })
  it('路况小段：同样的接起来，最堵的一段算连着的', () => {
    const t = (tmc_status: string, m: number, x: number) => ({ tmc_status, tmc_distance: String(m), tmc_polyline: `${x},1;${x + 1},1` })
    const r = roadsOf([{ tmcs: [t('畅通', 100, 1), t('畅通', 200, 2)] }, { tmcs: [t('拥堵', 500, 3), t('严重拥堵', 700, 4), t('未知', 50, 5), t('拥堵', 900, 6)] }, {}])
    expect(r.map((x) => [x.level, x.meters])).toEqual([[1, 300], [3, 500], [4, 700], [0, 50], [3, 900]]); expect(r[1].path[0]).toEqual([3, 1]); expect(jamKm(r)).toBe(1.2); expect(jamKm([])).toBe(0)
  })
  it('写在 config.js 里的 Web 服务 Key，公开网页上不用', () => {
    const at = (href: string) => { const u = new URL(href); vi.stubGlobal('location', { protocol: u.protocol, hostname: u.hostname, hash: '' }); return loadConfig() }
    dropPass(); vi.stubGlobal('localStorage', { getItem: () => null }); vi.stubGlobal('window', { AFTEREVENT_CONFIG: { webKey: 'w', jsKey: 'j' } })
    expect(at('https://hanwei918.github.io/afterevent/')).toEqual({ jsKey: 'j' }); expect(at('http://localhost:4173/').webKey).toBe('w'); expect(at('file:///C:/x/index.html').webKey).toBe('w')
  })
  it('地图脚本没加载成，一串请求只插一个标签', async () => {
    let n = 0
    vi.stubGlobal('window', {}); vi.stubGlobal('location', { href: 'http://x.test/' }); vi.stubGlobal('document', { createElement: () => ({}), head: { append: (s: any) => { n++; setTimeout(() => s.onerror(), 0) } } })
    vi.resetModules()
    const { jsTransport: make } = await import('../src/amap/jsapi.ts'), send = make({ jsKey: 'one' })
    for (let i = 0; i < 6; i++) await expect(send('/v3/x', {})).rejects.toThrow('没加载出来')
    expect(n).toBe(1)
  })
  it('没给全程坐地铁的走法，换成最少换乘再问一次；问的时刻取整到 5 分钟', async () => {
    const asked: Record<string, string>[] = [], c = makeContext({})
    const api = new AmapRest(async (_, q) => (asked.push(q), { status: '1', route: { taxi_cost: '60', transits: q.strategy === '2' ? [rail] : [] } }), { perSecond: 1000 })
    const x = await verify(api, c.model, c.event, c.model.stationId('weekend', '天通苑'), -1, '2026-12-26')
    expect(asked.map((q) => q.strategy)).toEqual(['0', '2']); expect(Number(asked[0].time.split(':')[1]) % 5).toBe(0); expect(x.plan).not.toBeNull()
  })
  it('停车场：地面的在前，地下的不要，不够就翻页，最多三页', async () => {
    const lot = (name: string, parking_type: string, entr = '') => ({ name, location: '116.4,39.99', distance: '400', address: '', business: { parking_type }, navi: { entr_location: entr } })
    const pages: any[][] = [Array.from({ length: 25 }, (_, i) => lot(`地下${i}`, '免费;地下')), [lot('没写', ''), lot('甲', '地面', '116.5,40'), ...Array.from({ length: 23 }, (_, i) => lot(`丙${i}`, '地下'))], [lot('乙', '免费;地面')]], asked: string[] = []
    const api = new AmapRest(async (_, q) => (asked.push(q.page_num), { status: '1', pois: pages[Number(q.page_num) - 1] }), { perSecond: 1000 }), x = await parkingNear(api, [116.4, 40], 58)
    expect(x.list.map((p) => p.name)).toEqual(['甲', '乙', '没写']); expect(x.list[0].gate).toEqual([116.5, 40]); expect(asked).toEqual(['1', '2', '3']); expect(parkingNote(x)).toContain('前 2 个是地面停车场')
    const none = await parkingNear(new AmapRest(async () => ({ status: '1', pois: [lot('地下1', '地下')] }), { perSecond: 1000 }), [116.4, 40], 58)
    expect(none.list).toEqual([]); expect(parkingNote(none)).toBe('最近 1 个里没有写明是地面的')
  })
})
