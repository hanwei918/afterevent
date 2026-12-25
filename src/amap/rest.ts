/** 高德 Web 服务：只做实时查询，结果只留在内存里，不落盘 */
import type { WalkPart } from './skirt.ts'

export type LngLat = [number, number]

export class AmapError extends Error {
  code: string
  constructor(code: string, info: string, via?: Via) {
    super(explain(code, info, via))
    this.code = code
  }
}
/** 请求走哪条路：网页里填的 Web 服务 Key，借 JS API，还是经 server.mjs 转发。Key 填错时，三条路的改法不一样 */
export type Via = 'web' | 'js' | 'proxy'
/** 没连上、没回应：换个时候再试，不是参数的错 */
export class AmapDown extends Error {}
/** 报错里可能带着 Key，给人看之前先抹掉 */
export const mask = (text: string, secrets: (string | undefined)[]): string =>
  secrets
    .filter((k): k is string => !!k && k.length >= 4)
    .reduce((t, k) => t.replaceAll(k, '***').replaceAll(encodeURIComponent(k), '***'), text)
/** 每个请求最多等这么久，免得一个不回，后面的全排着 */
export const WAIT = 12000
/** 断线后隔这么久再试一次 */
const AGAIN = 400

/** 高德的报错：有时只给英文名，不给编号，按英文名也要查得到 */
const NAMES: Record<string, string> = {
  INVALID_USER_KEY: '10001',
  SERVICE_NOT_AVAILABLE: '10002',
  DAILY_QUERY_OVER_LIMIT: '10003',
  ACCESS_TOO_FREQUENT: '10004',
  INVALID_USER_IP: '10005',
  INVALID_USER_DOMAIN: '10006',
  INVALID_USER_SIGNATURE: '10007',
  INVALID_USER_SCODE: '10008',
  USERKEY_PLAT_NOMATCH: '10009',
  IP_QUERY_OVER_LIMIT: '10010',
  INSUFFICIENT_PRIVILEGES: '10012',
  USER_KEY_RECYCLED: '10013',
  QPS_HAS_EXCEEDED_THE_LIMIT: '10014',
  GATEWAY_TIMEOUT: '10015',
  SERVER_IS_BUSY: '10016',
  RESOURCE_UNAVAILABLE: '10017',
  CQPS_HAS_EXCEEDED_THE_LIMIT: '10019',
  CKQPS_HAS_EXCEEDED_THE_LIMIT: '10020',
  CUQPS_HAS_EXCEEDED_THE_LIMIT: '10021',
  INVALID_REQUEST: '10026',
  NO_EFFECTIVE_INTERFACE: '10041',
  USER_DAILY_QUERY_OVER_LIMIT: '10044',
  USER_ABROAD_DAILY_QUERY_OVER_LIMIT: '10045',
  OUT_OF_SERVICE: '20800',
  NO_ROADS_NEARBY: '20801',
  ROUTE_FAIL: '20802',
  OVER_DIRECTION_RANGE: '20803',
  QUOTA_PLAN_RUN_OUT: '40000',
  SERVICE_EXPIRED: '40002',
}
export const codeOf = (name: string): string => NAMES[name.trim()] ?? ''

export function explain(code: string, info: string, via: Via = 'web'): string {
  // server.mjs 自己拦下的请求，原因已经写好了
  if (code.startsWith('AE')) return info
  const js = via === 'js',
    key = js ? '「Web 端(JS API)」' : '「Web 服务」'
  const m: Record<string, string> = {
    10001: '高德 Key 不对或已过期',
    10002: '这个 Key 用不了这项服务',
    10003: '高德 Key 今天的额度用完了',
    10005: '这台机器的 IP 不在 Key 的白名单里',
    10006: '这个网址不在 Key 的域名白名单里',
    10007: js ? '安全密钥不对' : '这个 Key 开了数字签名，网页里用不了',
    10008: js ? '安全密钥和 Key 不是一对' : '安全码不对',
    10009: `Key 的类型不对，这里要用${key}类型的 Key`,
    10010: '高德限制了这个 IP 今天的次数',
    10015: '高德这会儿忙',
    10016: '高德这会儿忙',
    10017: '高德这会儿忙',
    10041: '这个 Key 的接口权限过期了',
    10044: '高德账号今天的额度用完了',
    10045: '高德账号的额度用完了',
    10012: '这个 Key 没有开通这项服务',
    10013: 'Key 已经被删除',
    10026: '高德账号被停用了',
    40000: '高德账号的余额用完了',
    40002: '高德账号买的服务到期了',
    20000: '高德看不懂这个写法',
    20003: '高德这次没答上来',
    20012: '高德不给查这个词',
    20800: '高德规划不出这条路线',
    20801: '高德在附近找不到能开车的路',
    20802: '高德规划不出这条路线',
    20803: '起点或终点太远，高德规划不出路线',
  }
  if (QUICK.has(code)) return '高德提示查得太快'
  if (unanswered(code)) return '高德没有给出结果'
  return m[code] ?? `高德返回错误：${info || '没说原因'}${code ? `（${code}）` : ''}`
}
/** 3 开头的一类：高德收到了，但答不上来，例如一个它不认得的词 */
export const unanswered = (code: string): boolean => /^3[02]\d{3}$/.test(code)
/** 高德答了「没有」：规划不出路线，或者答不上来。换一个再问还有用，不算 Key 的错 */
export const noneOf = (code: string): boolean => /^208/.test(code) || unanswered(code)
/** 每秒、每分钟问得太多 */
const QUICK = new Set(['10004', '10014', '10019', '10020', '10021', '10022', '10029'])
/** 遇到这些，再问别的也一样：Key 或账号的问题，和额度用完 */
const KEY_BAD = new Set([
  '10001',
  '10002',
  '10005',
  '10006',
  '10007',
  '10008',
  '10009',
  '10012',
  '10013',
  '10026',
  '10041',
])
const QUOTA_OUT = new Set(['10003', '10010', '10044', '10045', '40000', '40002', 'AE429'])
export type Trouble = 'key' | 'quota' | 'down'
export function troubleOf(e: unknown): Trouble | null {
  if (e instanceof AmapDown) return 'down'
  const c = (e as AmapError)?.code ?? ''
  return KEY_BAD.has(c) ? 'key' : QUOTA_OUT.has(c) ? 'quota' : null
}
/** 怎么改，一句话 */
export function fixOf(e: unknown, via: Via = 'web'): string {
  const c = (e as AmapError)?.code ?? '',
    t = troubleOf(e)
  if (t === 'quota') return '过了零点再试，或换一把 Key'
  if (t === 'down') return '看看网络，再试一次'
  if (QUICK.has(c)) return '等一分钟再试'
  if (c === '10009')
    return via === 'js'
      ? '到高德控制台新建一把「Web 端(JS API)」的 Key，连同安全密钥一起填'
      : '到高德控制台新建一把「Web 服务」的 Key'
  if (c === '10006') return '到高德控制台，把这个网址的域名加进 Key 的白名单'
  if (c === '10005') return '到高德控制台，把这台机器的 IP 加进白名单，或者清空白名单'
  if (c === '10007' || c === '10008') return '到高德控制台，把这把 Key 旁边的安全密钥重新复制一遍'
  if (t === 'key') return '到高德控制台核对一下这把 Key'
  return ''
}
/** 等一等再问就好的几种 */
const FAST = new Set([...QUICK, '10015', '10016'])
/** 这把 Key 没开这一版接口，换老版本还能问 */
const OLD = new Set(['10002', '10012', '10041', 'AE404'])

const line = (steps: unknown): LngLat[] =>
  arr<any>(steps).flatMap((s) =>
    text(s?.polyline)
      .split(';')
      .flatMap((pair) => {
        const [x, y] = pair.split(',').map(Number)
        return pair && Number.isFinite(x) && Number.isFinite(y) ? [[x, y] as LngLat] : []
      }),
  )
const partsOf = (steps: unknown): WalkPart[] =>
  arr<any>(steps).map((s) => ({ kind: num(one(s?.navi)?.walk_type), path: line([s]) }))
const fmt = (p: LngLat) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`
const num = (x: unknown) => {
  const n = Number(x)
  return Number.isFinite(n) ? n : 0
}
const arr = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : [])
const text = (x: unknown): string => (typeof x === 'string' ? x : '')
const point = (x: unknown): LngLat | null => {
  const [a, b] = text(x).split(',').map(Number)
  return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null
}

/** 一小段路的路况 */
export interface Road {
  /** 0 没数据，1 畅通，2 缓行，3 拥堵，4 严重拥堵 */ level: 0 | 1 | 2 | 3 | 4
  meters: number
  path: LngLat[]
}
export interface Drive {
  minutes: number
  km: number
  path: LngLat[]
  toll: number
  /** 从头到尾按路况拆开的小段 */ roads: Road[]
  /** 什么时候问的，毫秒 */ at: number
}
const LEVEL: Record<string, Road['level']> = { 畅通: 1, 缓行: 2, 拥堵: 3, 严重拥堵: 4 }
/** 相邻、路况相同的小段接起来，画线时少画很多笔 */
export function roadsOf(steps: unknown): Road[] {
  const out: Road[] = []
  for (const s of arr<any>(steps))
    for (const t of arr<any>(s?.tmcs)) {
      const level = LEVEL[text(t?.tmc_status)] ?? 0,
        path = line([{ polyline: t?.tmc_polyline }]),
        meters = num(t?.tmc_distance),
        last = out[out.length - 1]
      if (!path.length) continue
      if (last?.level === level) {
        last.meters += meters
        last.path.push(...path)
      } else out.push({ level, meters, path: last ? [last.path[last.path.length - 1], ...path] : path })
    }
  return out
}
/** 最堵的一段连着有多少公里：拥堵和严重拥堵；没有就是 0 */
export const jamKm = (roads: Road[]): number =>
  Math.max(
    0,
    ...roads.reduce<number[]>((a, r, i) => {
      if (r.level < 3) return [...a, 0]
      return i && roads[i - 1].level >= 3 ? [...a.slice(0, -1), a[a.length - 1] + r.meters] : [...a, r.meters]
    }, []),
  ) / 1000
export interface TransitLeg {
  line: string
  from: string
  to: string
  metro: boolean
  /** 分钟 */
  ride: number
  /** 上车前这一段走路的分钟 */
  walkBefore: number
  /** 上车站末班，自当天零点起的分钟；过零点的加 24 小时；高德没给就是 null */
  lastAt: number | null
  lineLastAt: number | null
  /** 高德自己的提示：0 没有，1 临近末班，2 该站已停运，3 要等很久。只拿来展示，不拿来判断 */
  tag: number
  /** 从哪个口进站、出站，例如「B1口」；高德没给就是空 */
  entrance: string
  exit: string
}
/** 高德附带的突发提示：甩站、停运、突发 */
export interface Notice {
  line: string
  tag: string
  text: string
  /** 影响乘坐 */ serious: boolean
}
export interface Transit {
  minutes: number
  walkMeters: number
  legs: TransitLeg[]
  walkAfter: number
  night: boolean
  /** 高德标了「赶不上」。它会漏，不能单独当判断 */ missed: boolean
  notices: Notice[]
}
/** 怎么把请求送到高德：直连、经自己的转发，或借 JS API */
export type Transport = (path: string, q: Record<string, string>, signal?: AbortSignal) => Promise<any>
export const fetchTransport =
  (key: string, base = 'https://restapi.amap.com', wait = WAIT): Transport =>
  async (path, q, signal) => {
    const res = await timed(
      (sig) =>
        fetch(`${base}${path}?${new URLSearchParams({ ...q, ...(key ? { key } : {}), output: 'JSON' })}`, {
          signal: sig,
        }).then(async (r) => ({ status: r.status, body: await r.text() })),
      wait,
      signal,
    )
    try {
      return JSON.parse(res.body)
    } catch {
      throw new AmapDown(`高德暂时不通（${res.status}）`)
    }
  }
/** 给一个请求加上时限；外面取消时跟着取消 */
export async function timed<T>(
  run: (signal: AbortSignal) => Promise<T>,
  wait: number,
  outer?: AbortSignal,
  who = '高德',
): Promise<T> {
  const c = new AbortController(),
    stop = () => c.abort()
  let late = false
  outer?.addEventListener('abort', stop)
  if (outer?.aborted) stop()
  const t = setTimeout(() => {
    late = true
    stop()
  }, wait)
  try {
    return await run(c.signal)
  } catch (e) {
    if (late) throw new AmapDown(`${who} ${Math.round(wait / 1000)} 秒没有回应，稍后再试`)
    throw e
  } finally {
    clearTimeout(t)
    outer?.removeEventListener('abort', stop)
  }
}
export interface TransitAnswer {
  plans: Transit[]
  /** 0 表示高德没给打车费，不是免费 */ taxiYuan: number
  walkMeters: number
}
/** 关键词搜索找到的一个地方，只留要用的几样 */
export interface Poi {
  name: string
  /** 别名，没有就是空的 */ alias: string[]
  at: LngLat
  /** 哪个区 */ area: string
  address: string
  /** 高德的分类码，有几个时用 | 连着 */ type: string
}
export interface Nearby {
  name: string
  at: LngLat
  meters: number
  address: string
  /** 停车场是地面还是地下；高德没给就是空 */ parking: string
  /** 车从哪进；高德没给就没有 */ gate?: LngLat
}
/** 高德回了，但没有要的东西 */
export const empty = (path: string, j: any): boolean => {
  const none = (x: unknown) => !Array.isArray(x) || !x.length
  if (/transit/.test(path)) return none(j?.route?.transits)
  if (/driving|walking/.test(path)) return none(j?.route?.paths)
  if (/place\//.test(path)) return none(j?.pois)
  if (/geocode/.test(path)) return none(j?.geocodes)
  return false
}
/** 一个请求的下场：查成了，查了但高德没给，没查成 */
export type Outcome = 'ok' | 'none' | 'bad'
/** 关键词搜索的新版 */
const SEARCH = '/v5/place/text'
/** 同一个问题在这段时间里不再问第二遍 */
const KEEP = 10 * 60e3
export interface Place {
  name: string
  at: LngLat
  district: string
  /** 认到哪一级：门牌号、兴趣点、道路、区县……高德没给就是空 */ level: string
}

export class AmapRest {
  private send: Transport
  private gap: number
  /** 每种接口各排一队，慢的不挡着别的；合起来仍不超过每秒限额 */
  private tails = new Map<string, Promise<unknown>>()
  private next = 0
  private secrets: string[]
  private seen?: (path: string, what: Outcome, why?: unknown, ms?: number) => void
  private picture?: { base: string; key: string }
  /** Key 不对、额度用完时，已经排着队的都不发了；之后再来的照常问 */
  private stop: { why: AmapError; upto: number } | null = null
  private born = 0
  /** 新版搜索用不了，以后都问老版 */
  private old = false
  private had = new Map<string, { at: number; p: Promise<any> }>()
  private when = new WeakMap<object, number>()
  readonly via: Via
  calls = 0
  /** seen：每个请求有了结果报一声，界面据此列出「本页用到的高德」 */
  constructor(
    key: string | Transport,
    opt: {
      base?: string
      perSecond?: number
      via?: Via
      secrets?: (string | undefined)[]
      seen?: (path: string, what: Outcome, why?: unknown, ms?: number) => void
      /** 静态地图从哪取；借 JS API 时取不了 */ picture?: { base: string; key: string }
    } = {},
  ) {
    this.send = typeof key === 'string' ? fetchTransport(key, opt.base) : key
    this.gap = 1000 / (opt.perSecond ?? 2.5)
    this.via = opt.via ?? 'web'
    this.secrets = [...(typeof key === 'string' ? [key] : []), ...(opt.secrets ?? []).filter((x): x is string => !!x)]
    this.seen = opt.seen
    this.picture =
      opt.picture ?? (typeof key === 'string' ? { base: opt.base ?? 'https://restapi.amap.com', key } : undefined)
  }
  /** 轮到自己再发：所有接口合起来，两次之间至少隔 gap */
  private async turn() {
    const now = Date.now(),
      at = Math.max(now, this.next)
    this.next = at + this.gap
    if (at > now) await sleep(at - now)
  }
  private halted(born: number) {
    if (this.stop && born <= this.stop.upto) throw this.stop.why
  }
  /** 同一种接口一个接一个。前面的成不成，不影响后面的 */
  private line<T>(path: string, run: () => Promise<T>): Promise<T> {
    const p = (this.tails.get(path) ?? Promise.resolve()).then(run, run)
    this.tails.set(
      path,
      p.catch(() => {}),
    )
    return p
  }

  /** 同样的问题，十分钟内只问一次高德；没查成的不算 */
  private get(path: string, q: Record<string, string>, signal?: AbortSignal, fresh = false): Promise<any> {
    const id = `${path}?${JSON.stringify(q)}`,
      hit = this.had.get(id)
    // 先问的那位半路不要了，后来的接着问
    if (hit && !fresh && Date.now() - hit.at < KEEP)
      return hit.p.catch((e) => {
        if ((e as Error).name === 'AbortError' && !signal?.aborted) return this.get(path, q, signal)
        throw e
      })
    const p = this.fetch(path, q, signal),
      forget = () => {
        if (this.had.get(id)?.p === p) this.had.delete(id)
      }
    this.had.set(id, { at: Date.now(), p })
    signal?.addEventListener('abort', forget)
    p.catch(forget).finally(() => signal?.removeEventListener('abort', forget))
    return p
  }
  /** 排队发请求，不超过每秒限额；提示太快时退避重试，断线了自动再试一次 */
  private fetch(path: string, q: Record<string, string>, signal?: AbortSignal): Promise<any> {
    const born = ++this.born
    return this.line(path, async () => {
      let cut = 0
      for (let i = 0; ; i++) {
        if (signal?.aborted) throw new DOMException('已取消', 'AbortError')
        this.halted(born)
        await this.turn()
        this.halted(born)
        if (signal?.aborted) throw new DOMException('已取消', 'AbortError')
        let j: any
        const sent = Date.now()
        try {
          j = await this.send(path, q, signal)
        } catch (e) {
          if ((e as Error).name === 'AbortError') throw e
          if (!cut++) {
            await sleep(AGAIN)
            continue
          }
          const out =
            e instanceof AmapDown
              ? new AmapDown(mask(e.message, this.secrets))
              : new AmapDown('连不上高德，检查一下网络')
          this.seen?.(path, 'bad', out, Date.now() - sent)
          throw out
        }
        this.calls++
        if (String(j?.status) === '1') {
          this.seen?.(path, empty(path, j) ? 'none' : 'ok', undefined, Date.now() - sent)
          this.when.set(j, Date.now())
          return j
        }
        const code = String(j?.infocode ?? '') || codeOf(text(j?.info))
        if (!FAST.has(code) || i >= 4) throw this.fail(path, code, text(j?.info))
        await sleep(500 * 2 ** i)
      }
    })
  }
  private fail(path: string, code: string, info: string): AmapError {
    const e = new AmapError(code, mask(info, this.secrets), this.via)
    // 新版搜索没开通，还有老版可以问，先不算 Key 的错
    if (path === SEARCH && OLD.has(code)) return e
    if (troubleOf(e)) this.stop = { why: e, upto: this.born }
    this.seen?.(path, noneOf(code) ? 'none' : 'bad', e)
    return e
  }

  /** 能不能取静态地图 */
  get canStill() {
    return !!this.picture
  }
  /** 静态地图。返回只在这一页有效的图片地址，不用了要 URL.revokeObjectURL */
  still(q: Record<string, string>, signal?: AbortSignal): Promise<string> {
    const path = '/v3/staticmap',
      born = ++this.born
    return this.line(path, async () => {
      const { base, key } = this.picture!
      const once = async () => {
        this.halted(born)
        await this.turn()
        return timed(
          (sig) =>
            fetch(`${base}${path}?${new URLSearchParams({ ...q, ...(key ? { key } : {}) })}`, { signal: sig }).then(
              async (r) => ({ type: r.headers.get('content-type') ?? '', status: r.status, blob: await r.blob() }),
            ),
          WAIT,
          signal,
        )
      }
      try {
        for (let i = 0; ; i++) {
          const got = await once().catch(async (e: Error) => {
            if (e.name === 'AbortError' || e instanceof AmapError) throw e
            await sleep(AGAIN)
            return once()
          })
          this.calls++
          if (got.type.startsWith('image/')) {
            this.seen?.(path, 'ok')
            return URL.createObjectURL(got.blob)
          }
          // 出错时高德不给图，给一段 JSON
          let j: any
          try {
            j = JSON.parse(await got.blob.text())
          } catch {
            throw new AmapDown(`高德暂时不通（${got.status}）`)
          }
          const code = String(j?.infocode ?? '') || codeOf(text(j?.info))
          if (!FAST.has(code) || i >= 3) throw this.fail(path, code, text(j?.info))
          await sleep(500 * 2 ** i)
        }
      } catch (e) {
        if ((e as Error).name === 'AbortError' || e instanceof AmapError) throw e
        const out = e instanceof AmapDown ? e : new AmapDown('连不上高德，检查一下网络')
        this.seen?.(path, 'bad', out)
        throw out
      }
    })
  }

  /** fresh：不用刚才查过的，重新问一次此刻的路况 */
  async drive(
    from: LngLat,
    to: LngLat,
    signal?: AbortSignal,
    fresh = false,
    /** 不许穿过的区域 */ avoid: LngLat[][] = [],
    /** 途经点 */ via?: LngLat,
  ): Promise<Drive> {
    const j = await this.get(
      '/v5/direction/driving',
      {
        origin: fmt(from),
        destination: fmt(to),
        strategy: '32',
        show_fields: 'cost,tmcs,polyline',
        ...(via && { waypoints: fmt(via) }),
        ...(avoid.length && { avoidpolygons: avoid.map((r) => r.map(fmt).join(';')).join('|') }),
      },
      signal,
      fresh,
    )
    const p = j.route?.paths?.[0]
    if (!p) throw new AmapError('20800', '')
    const path = line(p.steps)
    const minutes = num(p.cost?.duration ?? p.duration) / 60,
      km = num(p.distance) / 1000
    // 高德没有值时会给空数组。0 分钟、0 公里当成没查到，不能拿去排车
    if (!(minutes > 0) || !(km > 0)) throw new AmapError('20800', '')
    return { minutes, km, path, toll: num(p.cost?.tolls), roads: roadsOf(p.steps), at: this.when.get(j) ?? Date.now() }
  }

  /** 公交、地铁规划。带上日期和出发时刻后，高德仍会返回赶不上的方案，只是打上标记；末班要用上车站的末班时刻倒推 */
  async transit(
    from: LngLat,
    to: LngLat,
    opt: { date?: string; at?: number; night?: boolean; strategy?: number } = {},
    signal?: AbortSignal,
  ): Promise<TransitAnswer> {
    const q: Record<string, string> = {
      origin: fmt(from),
      destination: fmt(to),
      city: '010',
      extensions: 'all',
      nightflag: opt.night ? '1' : '0',
      strategy: String(opt.strategy ?? 0),
    }
    // 过了零点，日期要写第二天；日期和时刻缺一个，另一个也不起作用
    if (opt.date) q.date = opt.at != null && opt.at >= 1440 ? nextDay(opt.date) : opt.date
    if (opt.at != null) q.time = `${Math.floor(opt.at / 60) % 24}:${String(Math.round(opt.at) % 60).padStart(2, '0')}`
    const j = await this.get('/v3/direction/transit/integrated', q, signal)
    const r = j.route ?? {}
    return {
      taxiYuan: num(r.taxi_cost),
      walkMeters: num(r.distance),
      plans: arr<any>(r.transits)
        .filter((t) => t && typeof t === 'object')
        .map(parseTransit),
    }
  }

  /** 步行规划：走过去多少米。高德按平常速度给分钟数，散场人流更慢，所以只取路程 */
  async walk(
    from: LngLat,
    to: LngLat,
    signal?: AbortSignal,
  ): Promise<{ meters: number; minutes: number; path: LngLat[]; parts: WalkPart[] }> {
    const j = await this.get(
      '/v5/direction/walking',
      { origin: fmt(from), destination: fmt(to), show_fields: 'cost,navi,polyline' },
      signal,
    )
    const p = j.route?.paths?.[0]
    if (!p || !(num(p.distance) > 0)) throw new AmapError('20800', '')
    return {
      meters: num(p.distance),
      minutes: num(p.cost?.duration ?? p.duration) / 60,
      path: line(p.steps),
      parts: partsOf(p.steps),
    }
  }

  /** 周边搜索，由近到远，一页 25 个。types 空着时按 words 搜 */
  async around(
    at: LngLat,
    types: string,
    radius: number,
    signal?: AbortSignal,
    page = 1,
    words = '',
  ): Promise<Nearby[]> {
    const j = await this.get(
      '/v5/place/around',
      {
        location: fmt(at),
        ...(types && { types }),
        ...(words && { keywords: words }),
        radius: String(radius),
        sortrule: 'distance',
        page_size: '25',
        page_num: String(page),
        show_fields: 'business,navi',
      },
      signal,
    )
    return arr<any>(j.pois).flatMap((p) => {
      const at = point(p.location),
        gate = point(p.navi?.entr_location)
      return at
        ? [
            {
              name: text(p.name),
              at,
              meters: num(p.distance),
              address: text(p.address),
              parking: text(p.business?.parking_type),
              ...(gate && { gate }),
            },
          ]
        : []
    })
  }

  /** 天气预报，今天起四天。城市用行政区划码，北京是 110000 */
  async weather(city: string, signal?: AbortSignal): Promise<{ forecasts: { casts: Record<string, string>[] }[] }> {
    const j = await this.get('/v3/weather/weatherInfo', { city, extensions: 'all' }, signal)
    return { forecasts: arr<any>(j.forecasts).map((f) => ({ casts: arr<any>(f?.casts) })) }
  }

  /** 关键词搜索，只在北京找；area 写到区更准。一页 25 个，由高德排序。
   *  先问新版，这把 Key 没开通新版的，改问老版，之后都问老版 */
  async search(words: string, signal?: AbortSignal, area = '110000'): Promise<Poi[]> {
    // 高德一次最多收 80 个字
    const keywords = words.trim().slice(0, 80)
    let j: any
    try {
      if (!this.old)
        j = await this.get(
          SEARCH,
          {
            keywords,
            region: area,
            city_limit: 'true',
            page_size: '25',
            page_num: '1',
            // 别名在这一组里：「环球影城」登记的名字是「北京环球度假区」
            show_fields: 'business',
          },
          signal,
        ).catch((e) => {
          if (!OLD.has((e as AmapError).code)) throw e
          this.old = true
        })
      j ??= await this.get(
        '/v3/place/text',
        { keywords, city: area, citylimit: 'true', offset: '25', page: '1', extensions: 'all' },
        signal,
      )
    } catch (e) {
      if (noneOf((e as AmapError).code ?? '')) return []
      throw e
    }
    return arr<any>(j.pois).flatMap((p) => {
      const at = point(p?.location),
        name = text(p?.name)
      return at && name
        ? [
            {
              name,
              // 新版放在 business 里，老版直接放在外面；没有时是空数组
              alias: (text(p.business?.alias) || text(p.alias)).split(/[|;；,，]/).filter(Boolean),
              at,
              area: text(p.adname),
              address: text(p.address),
              type: text(p.typecode),
            },
          ]
        : []
    })
  }

  /** 地理编码：门牌、路口这类写得清楚的地址用它最准。认不出来是 null */
  async geocode(address: string, signal?: AbortSignal): Promise<Place | null> {
    const j = await this.get('/v3/geocode/geo', { address, city: '010' }, signal).catch((e) => {
      if (noneOf((e as AmapError).code ?? '')) return {}
      throw e
    })
    const g = arr<any>(j.geocodes)[0]
    if (!g) return null
    const [x, y] = text(g.location).split(',').map(Number)
    return Number.isFinite(x) && Number.isFinite(y)
      ? { name: text(g.formatted_address) || address, at: [x, y], district: text(g.district), level: text(g.level) }
      : null
  }
}

export const nextDay = (d: string) => {
  const [y, m, x] = d.split('-').map(Number),
    t = new Date(Date.UTC(y, m - 1, x + 1))
  return `${t.getUTCFullYear()}-${t.getUTCMonth() + 1}-${t.getUTCDate()}`
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** 「2300」「0:15」这类写法 → 分钟。凌晨 4 点以前的算第二天 */
export function hhmm(x: unknown): number | null {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(String(x ?? '').trim())
  if (!m) return null
  const t = Number(m[1]) * 60 + Number(m[2])
  return t < 240 ? t + 1440 : t
}

const one = (x: any): any => (Array.isArray(x) ? x[0] : x)
/** 突发提示：文档写在整条方案上，线路上也看一眼。高德没有时给空数组 */
function noticesOf(t: any): Notice[] {
  const from = [
    t.emergency,
    ...arr<any>(t.segments).flatMap((s) => arr<any>(s?.bus?.buslines).map((b) => b?.emergency)),
  ].flatMap((x) => (Array.isArray(x) ? x : [x]))
  const seen = new Set<string>()
  return from.flatMap((e) => {
    if (!e || typeof e !== 'object') return []
    const n = {
        line: text(e.busname),
        tag: text(e.eventTagDesc),
        text: text(e.ldescription) || text(e.description),
        serious: String(e.linetype) === '1' || /甩站|停运/.test(text(e.eventTagDesc)),
      },
      k = `${n.line}|${n.tag}|${n.text}`
    return (n.text || n.tag) && !seen.has(k) && seen.add(k) ? [n] : []
  })
}
export function parseTransit(t: any): Transit {
  const legs: TransitLeg[] = []
  let walk = 0
  for (const s of arr<any>(t.segments).filter(Boolean)) {
    walk += num(s.walking?.duration) / 60
    const b = arr<any>(s.bus?.buslines)[0]
    if (!b) continue
    legs.push({
      line: text(b.name),
      from: text(b.departure_stop?.name),
      to: text(b.arrival_stop?.name), // 公交线路名里常带「地铁站」，所以只看类型
      metro: /地铁|轻轨|磁悬浮|有轨电车/.test(text(b.type)),
      tag: num(b.bustimetag),
      entrance: text(one(s.entrance)?.name),
      exit: text(one(s.exit)?.name),
      ride: num(b.duration) / 60,
      walkBefore: walk,
      lastAt: hhmm(b.station_end_time),
      lineLastAt: hhmm(b.end_time),
    })
    walk = 0
  }
  return {
    minutes: num(t.duration) / 60,
    walkMeters: num(t.walking_distance),
    legs,
    walkAfter: walk,
    night: String(t.nightflag) === '1',
    missed: String(t.missed) === '1',
    notices: noticesOf(t),
  }
}
