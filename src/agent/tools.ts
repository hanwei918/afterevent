/** 推演引擎对外的一组工具。网页里的问答、命令行、MCP Server 用的是同一份 */
import {
  AUTO_WAY,
  BARE,
  bareOf,
  BUS_LOAD,
  BUS_YUAN,
  DEFAULTS,
  gainNote,
  endEarly,
  hasMoves,
  planned,
  roomOf,
  sooner,
  typical,
  withLine,
  type Journey,
  type Late,
  type LineGain,
  type Model,
  type Scenario,
  type Venue,
} from '../app/state/scenario.ts'
import { CASES, endsOf } from '../app/analysis/cases.ts'
import { gateRate } from '../app/state/knobs.ts'
import { FIT, parseGates, tune } from '../app/analysis/tune.ts'
import { steepestOf, STEP, valueAt, type CurvePoint } from '../app/analysis/curve.ts'
import { slowExtra, type View } from '../app/state/view.ts'
import { about, afterText, bareText, dateText, lessOf, lineText, placeText } from '../app/text/text.ts'
import { onDate, serviceOf } from '../app/state/event.ts'
import { parseTickets } from '../app/analysis/tickets.ts'
import { AUTO_NOTE, closeUp, fairWalk, inBeijing, spotId, stationsNear, venueIn } from '../app/state/spot.ts'
import { heed, lastOf } from '../app/analysis/last.ts'
import { readyOf } from '../app/state/ready.ts'
import { calmOf } from '../app/analysis/ribbon.ts'
import { tightest as tight } from '../app/analysis/tight.ts'
import { SONG, stayOf } from '../app/analysis/songs.ts'
import { lastFullTrip } from '../engine/levers.ts'
import { makeWorkspace, NEVER, scanFrom } from '../engine/scan.ts'
import type { Draw, Job, Steady } from '../app/state/worker.ts'
import { BUS_STEP, BUS_WORTH, extMax, MOST_BUSES, type Advice, type Limits } from '../app/analysis/recommend.ts'
import { SOONEST } from '../app/analysis/moves.ts'
import { bestOf, type Tier, type Tiers } from '../app/analysis/tiers.ts'
import { bandOf } from '../app/analysis/doubt.ts'
import { asText, CALM, gateOf, lineSpan, offAtOnce, runsheet, sayFor, type Group } from '../app/sheet/runsheet.ts'
import { clearance } from '../engine/crowd.ts'
import { costSay, crewSay, type Risks } from '../app/sheet/brief.ts'
import { cabsBasis, cabsJam, cabsOf, cabsSay } from '../app/analysis/cabs.ts'
import { askSay, FEW, LEAST, SOON, waysOf, type Line, type Move, type Moves } from '../app/analysis/moves.ts'
import { PAGES, pageText } from '../app/sheet/posts.ts'
import { clock as hm } from '../engine/network.ts'
import { distKm } from '../engine/plans.ts'
import type { AmapRest } from '../amap/rest.ts'
import { dateFor, dayText } from '../amap/date.ts'
import { nightPlan, oddSay, shortLine, verdictOf, verify } from '../amap/verify.ts'
import type { Detour } from '../amap/detour.ts'
import { busUri, driveUri, searchUri, type UriPoint } from '../amap/uri.ts'
import type { McpClient } from '../amap/mcp.ts'
import {
  awayOf,
  awayText,
  coordsOf,
  findPlace,
  geocode,
  hallOf,
  likely,
  likelyHalls,
  noMetro,
  Unknown,
  type Spot,
} from './places.ts'
import { shareMap, type ShareLine } from '../amap/share.ts'
import { whereText } from './where.ts'
import { onPlan } from './onplan.ts'
import { lotNamed, lotsOf, yardFor, type Yard } from './yard.ts'
import { yardOf } from '../amap/parking.ts'

export interface Ctx {
  model: Model
  /** 当前这场活动；工具改了设定就写回这里 */
  event: Scenario
  run: <T>(job: Job, channel: string) => Promise<T>
  mcp?: McpClient | null
  rest?: AmapRest | null
  /** 怎样接入高德，没接时写在提示里。网页和命令行不一样 */
  hint?: string
  /** 派车前先请高德查好行车时间，返回一句说明；没接高德时没有。设定里还没定派几辆时，把常见的几档都查上。full 是连哪几班、最堵哪一段一起说 */
  refine?: (s: Scenario, c: Ctx, full?: boolean) => Promise<string | null>
  /** 哪几条接驳线要从散场人流里穿过去，绕开几分钟，给司机的链接加哪个途经点。没接高德、没查成是 null */
  detour?: (s: Scenario, c: Ctx) => Promise<Detour[] | null>
  /** 高德给这个片区的末班更早时，照它最晚几点走出场馆；不早的是一句话，说查到了什么；没核过是 null。网页里用已经核过的，命令行里现查 */
  earlier?: (d: number, v: View, c: Ctx) => Promise<number | string | null>
  /** 高德核过的几个片区加起来：查了几个、几个比我们早、照它走再多几个人。一个都没查过是 null */
  heeded?: (v: View) => { places: number; early: number; more: number } | null
  /** 每一次对外调用都报一声，界面据此列出「它查了什么」 */
  log?: (who: string, what: string, args: unknown) => void
  today?: () => Date
  /** 使用者已经看过当前设定的结果。看过了，改设定时才说「比改之前多了多少」 */
  seen?: boolean
  /** 多花十几秒，换几十组假设看结论稳不稳。命令行里开，网页里等不起 */
  thorough?: boolean
  /** 「怎么办」那一页现在比出来的三招。网页里给，免得问答和那一页说两样 */
  panel?: () => Moves | null | undefined
  /** 前面几句聊到哪了：撤销要用，「那 5 号线呢」「两条都延呢」也要用 */
  memo?: Memo
}
export interface Memo {
  /** 每次改设定之前的样子 */ past: Scenario[]
  /** 上一句调了哪些工具 */ calls: { name: string; args: Record<string, any> }[]
  /** 提到过的线，最近的在后 */ lines: string[]
  /** 最近说到的地方：「我住那儿几点走」要用 */ place?: string
  /** 上一次答完时的设定 */ left?: Scenario
}
export const newMemo = (): Memo => ({ past: [], calls: [], lines: [] })
export interface ToolResult {
  text: string
  data?: unknown
  station?: number
  /** 自动估的场馆要附的那一句，已经接在 text 后面了。一句话里答几件事时，问答只留最后一处 */
  note?: string
}
type Field = {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array'
  description: string
  enum?: string[]
  minimum?: number
  maximum?: number
  items?: { type: string }
  additionalProperties?: { type: string }
}
export interface Tool {
  name: string
  title: string
  description: string
  schema: { type: 'object'; properties: Record<string, Field>; required?: string[] }
  run: (c: Ctx, a: any) => Promise<ToolResult>
}

/** 参数错在哪、该怎么写。只说第一处。plain 是问答里说给人听的写法，不带程序里的参数名 */
export class ArgError extends Error {
  plain?: string
  constructor(message: string, plain?: string) {
    super(message)
    this.plain = plain
  }
}
/** 「12 万人」「4,500 人」 */
export const people = (n: number) =>
  n >= 10000 ? `${Number((n / 10000).toFixed(2))} 万人` : `${n.toLocaleString('zh-CN')} 人`
/** 数字超出范围时，在问答里怎么说 */
const OVER: Record<string, (v: number, lo: number, hi: number) => string> = {
  shuttle_buses: (v, _, hi) => (v < 0 ? '辆数要写正数。' : `最多算 ${hi} 辆接驳车，${v} 辆超出了。`),
  max_buses: (v, _, hi) => (v < 0 ? '辆数要写正数。' : `最多算 ${hi} 辆接驳车，${v} 辆超出了。`),
  attendance: () => '人数要写正数。',
  special_trains: (v, _, hi) => `每条线每个方向最多加开 ${hi} 列空车，${v} 列超出了。`,
  walk_speed: (v, lo, hi) => `步速只能算每分钟 ${lo} 到 ${hi} 米，${v} 米不在里面。`,
  minutes: (v, lo, hi) => `延时只能算 ${lo} 到 ${hi} 分钟，${v} 分钟不在里面。`,
  metro_share: () => '坐地铁的比例要在 0 到 100% 之间。',
  visitor_share: () => '外地观众的比例要在 0 到 100% 之间。',
  max_share: () => '比例要在 0 到 100% 之间。',
  max_stranded: (_, __, hi) => `目标人数要在 0 到 ${hi.toLocaleString('zh-CN')} 之间。`,
}
const EG: Record<string, string> = {
  place: '小区、地址或地铁站名，例如 天通苑',
  end: '22:30',
  leave: '23:50',
  from: '21:30',
  to: '23:30',
  metro_share: '0.4（四成）',
  max_share: '0.05（百分之五）',
  visitor_share: '0.5（一半）',
  attendance: '60000',
  date: '2026-12-31',
  extend: '{"5号线": 30}',
  extend_to: '{"8号线": "瀛海"}',
  extend_until: '{"8号线": "24:00"}',
  closed_stations: '["奥体中心"]',
  gate_shares: '奥林匹克公园 45%，奥体中心 24%',
  districts: '朝阳 38%，海淀 22%，通州 9%',
  no_extend: '["8号线"]',
}
const KIND = {
  string: '文字',
  number: '数字',
  boolean: 'true 或 false',
  object: '一组「名字: 数值」',
  array: '一个列表',
}
const shown = (x: unknown) => {
  const t = typeof x === 'string' ? x : JSON.stringify(x)
  return t.length > 40 ? `${t.slice(0, 40)}……` : t
}
export function checkArgs(t: Tool, raw: unknown): Record<string, any> {
  if (raw == null) raw = {}
  if (typeof raw !== 'object' || Array.isArray(raw))
    throw new ArgError(`${t.name} 的参数要写成一组「名字: 值」，例如 {"venue": "鸟巢"}`)
  const P = t.schema.properties,
    out: Record<string, any> = {},
    eg = (k: string) => (EG[k] ? `，例如 ${EG[k]}` : '')
  for (const [k, x] of Object.entries(raw as Record<string, unknown>)) {
    if (x == null) continue
    const f = P[k]
    if (!f)
      throw new ArgError(
        `${t.name} 没有「${k}」这个参数。可以写的有：${Object.keys(P).join('、') || '没有，直接调用就行'}`,
      )
    let v: unknown = x
    // 数字和是否写成了文字，能认就认
    if (f.type === 'number' && typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) v = Number(v)
    if (f.type === 'boolean' && (v === 'true' || v === 'false')) v = v === 'true'
    if (f.type === 'array' && typeof v === 'string') v = [v]
    // 各区占比写成 {"朝阳区": 0.38} 的也认
    if (k === 'districts' && typeof v === 'object' && !Array.isArray(v))
      v = Object.entries(v as object)
        .map(([d, n]) => `${d} ${n}`)
        .join('\n')
    const ok =
      f.type === 'array'
        ? Array.isArray(v)
        : f.type === 'object'
          ? typeof v === 'object' && !Array.isArray(v)
          : typeof v === f.type && (f.type !== 'number' || Number.isFinite(v))
    if (!ok) throw new ArgError(`${k} 要写${KIND[f.type]}${eg(k)}。收到的是「${shown(x)}」`)
    if (typeof v === 'number' && ((f.minimum != null && v < f.minimum) || (f.maximum != null && v > f.maximum)))
      throw new ArgError(
        `${k} ${f.maximum == null ? `不能小于 ${f.minimum}` : `要在 ${f.minimum ?? 0} 到 ${f.maximum} 之间`}${eg(k)}。收到的是 ${v}`,
        OVER[k]?.(v, f.minimum ?? 0, f.maximum ?? 0),
      )
    if (f.enum && !f.enum.includes(String(v)))
      throw new ArgError(`${k} 只能写 ${f.enum.join(' 或 ')}。收到的是「${shown(x)}」`)
    if (f.type === 'string' && (v as string).trim() === '') continue
    if (f.type === 'object' && f.additionalProperties?.type === 'number') {
      const o: Record<string, number> = {}
      for (const [n, m] of Object.entries(v as object)) {
        const y = typeof m === 'string' && m.trim() ? Number(m) : m
        if (typeof y !== 'number' || !Number.isFinite(y) || y < 0)
          throw new ArgError(`${k} 里「${n}」后面要写分钟数${eg(k)}。收到的是「${shown(m)}」`)
        o[n] = y
      }
      v = o
    }
    out[k] = v
  }
  for (const k of t.schema.required ?? [])
    if (out[k] == null) throw new ArgError(`${t.name} 要写 ${k}：${EG[k] ?? P[k].description}`)
  return out
}
/** 工具名写错时，找一个最像的 */
export function nearTool(name: string): string | null {
  const d = (a: string, b: string) => {
    const m = [...Array(b.length + 1).keys()]
    for (let i = 1; i <= a.length; i++) {
      let p = m[0]
      m[0] = i
      for (let j = 1; j <= b.length; j++) {
        const q = m[j]
        m[j] = Math.min(m[j] + 1, m[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1))
        p = q
      }
    }
    return m[b.length]
  }
  const best = TOOLS.map((t) => ({ n: t.name, d: d(name.toLowerCase(), t.name) })).sort((a, b) => a.d - b.d)[0]
  return best.d <= 4 ? best.n : null
}

/** 汉字后面紧跟「8 号线」的，补一个空格 */
export const spaced = (t: string) => t.replace(/([\u4e00-\u9fa5])(\d+ 号)/g, '$1 $2')
/** 所有入口（网页、命令行、MCP Server、大模型）都从这里调工具：先查参数，再执行 */
export async function callTool(c: Ctx, name: string, args: unknown): Promise<ToolResult> {
  const t = TOOLS.find((x) => x.name === name)
  if (!t) {
    const n = nearTool(String(name))
    throw new ArgError(
      `没有「${name}」这个工具${n ? `，是不是 ${n}？` : `。可以用的有：${TOOLS.map((x) => x.name).join('、')}`}`,
    )
  }
  const a = checkArgs(t, args),
    was = c.event.venue,
    r = await t.run(c, a),
    v = c.model.venue(c.event.venue),
    seats = v.auto ? v.seats : v.capacity
  // 人数是用户说的，不替他改，但超过场馆容量要先说一声
  if (seats && t.schema.properties.venue && a.attendance > seats)
    r.text = `${v.name}坐满约 ${people(seats)}，${people(Math.round(a.attendance))}超出了，按有内场加座算。${r.text}`
  const note = v.auto && t.schema.properties.venue ? autoSay(c, v.id !== was, a) : ''
  return {
    ...r,
    text: spaced(`${r.text}${note && `\n${note}`}`),
    ...(note && { note }),
  }
}
/** 自动估的场馆，凡是结果都带上这一句。刚换过去时，把用了哪几个站、哪些是默认的也说清楚 */
function autoSay(c: Ctx, fresh: boolean, a: Record<string, any>): string {
  const s = c.event,
    v = c.model.venue(s.venue),
    amap = Object.keys(s.walks ?? {}).length > 0,
    how = amap ? '车站是自动挑的，路程来自高德步行规划，没有现场核对' : AUTO_NOTE
  if (!fresh) return `${v.name}的${how}。`
  const guess = [
    a.attendance == null ? `${people(s.attendance)}` : '',
    a.end == null ? `${hm(s.end)} 散场` : '',
    a.visitor_share == null ? `外地观众占 ${Math.round(s.visitorShare * 100)}%` : '',
  ].filter(Boolean)
  return `${v.name}按周边 ${v.access.length} 个站算：${v.access.map((x) => `${st(placeText(x.station))}约 ${(s.walks?.[x.station] ?? x.meters).toLocaleString('zh-CN')} 米`).join('、')}。${how}。${twins.has(v.id) ? `同名的还有${twins.get(v.id)!.join('、')}，要算那里就把这个名字说全。` : ''}${guess.length ? `没说的先这样算：${guess.join('、')}。都是假设，可以改。` : ''}`
}

/** 改这一场设定的参数，多数工具都认 */
export const EVENT: Record<string, Field> = {
  venue: {
    type: 'string',
    description:
      '在哪办。鸟巢、工体、五棵松、首体、国家体育馆逐站核对过；北京别的地方也能算，写地名（首钢园、水立方）、地铁站名（望京站附近）或高德坐标（116.158,39.913 首钢园），周边车站和路程自动估。不填沿用上一次',
  },
  date: {
    type: 'string',
    description: '哪一天，写成 2026-12-31；会自动选工作日或周末的时刻表，也用来向高德查那天的末班',
  },
  day: {
    type: 'string',
    enum: ['weekday', 'weekend'],
    description: '不知道日期时，直接选工作日或周末的时刻表；节假日可以和 date 一起写，以这里为准',
  },
  end: { type: 'string', description: '散场时刻，例如 22:30；零点以后写 24:10' },
  attendance: {
    type: 'number',
    description: '到场观众人数。五个核对过的场馆不超过容量的 1.25 倍，别处最多 20 万',
    minimum: 1,
  },
  metro_share: { type: 'number', description: '坐地铁离开的比例，0 到 1', minimum: 0, maximum: 1 },
  visitor_share: { type: 'number', description: '外地观众的比例，0 到 1；他们散场后回酒店', minimum: 0, maximum: 1 },
  walk_speed: { type: 'number', description: '观众走到车站的速度，每分钟多少米，默认 58', minimum: 30, maximum: 100 },
  closed_stations: {
    type: 'array',
    items: { type: 'string' },
    description: '当晚封站、不能进的车站；写空列表表示都开',
  },
  districts: {
    type: 'string',
    description:
      '本地观众住在哪几个区、各占多少：高德千舆的到访画像、主办方的售票分布都能直接贴。写「朝阳 38%，海淀 22%，通州 9%」，没写的区按常住人口分剩下的；写「按人口」就不用任何分布。外地观众仍按酒店分布，比例用 visitor_share',
  },
}

export { about }
export function parseTime(x: string | number): number | null {
  if (typeof x === 'number') return x
  const m = /^(\d{1,2})(?:[:：点时](\d{1,2}|半)?分?)$/.exec(x.trim())
  if (!m) return null
  let h = Number(m[1])
  const min = m[2] === '半' ? 30 : Number(m[2] ?? 0)
  if (h > 29 || min > 59) return null
  if (h < 5) h += 24
  return h * 60 + min
}
const mustTime = (k: string, x: string): number => {
  const t = parseTime(x)
  if (t == null)
    throw new ArgError(
      `看不懂 ${k} 写的时刻「${x}」。写成 22:30 这样，分钟不超过 59；零点以后写 24:10`,
      `看不懂「${x}」这个时刻，写成 22:30 这样；零点以后写 0:10。`,
    )
  return t
}
/** 说的是哪个场馆：五个核对过的、清单里的、地铁站旁边、写明的坐标都认；接了高德，别的地名也认。
 *  认不出、不在北京、附近没有地铁的，都在这里挡下，不会改到当前场次 */
export async function findVenue(c: Ctx, q: string): Promise<Venue> {
  const away = awayOf(q)
  if (away) throw new ArgError(awayText(away))
  const packs = c.model.packs,
    v = hallOf(packs, q)
  if (v) return v
  const name = closeUp(q),
    own = coordsOf(q)
  if (!own && /^\d{2,3}\.\d+[,，、]\d{2,3}\.\d+/.test(name))
    throw new ArgError(
      `坐标 ${q.trim()} 不在北京，这里只算北京，这一场的设定没有动。写成「经度,纬度 名字」，例如 116.158,39.913 首钢园。`,
    )
  const wild = own ? undefined : noMetro(name)
  if (wild) throw new ArgError(`${wild}不通地铁，那里散场靠不上地铁，这里算不了，这一场的设定没有动。`)
  const g =
      own || !(c.mcp || c.rest)
        ? null
        : await geocode(name, c, c.log).catch((e) => {
            throw new ArgError(
              `高德这次没查成：${(e as Error).message.replace(/[。.]$/, '')}。「${name}」在哪还不知道，这一场的设定没有动。可以先说旁边的地铁站，例如「望京站附近」。`,
            )
          }),
    at = own ? ([own[0], own[1]] as const) : g?.at
  if (!at) {
    const xs = likelyHalls(q, packs)
    throw new Unknown(
      `没认出「${name}」在哪，这一场的设定没有动。${xs.length ? `是不是${xs.join('，还是')}？` : ''}可以说旁边的地铁站，例如「望京站附近 1 万人 22:00 散场」。${c.mcp || c.rest ? '' : `接入高德（${hintOf(c)}）后，北京的地名都认得。`}`,
      xs,
      true,
    )
  }
  // 同名的有几处，名字后面带上区，网址里也分得清
  const near = venueIn(packs, spotId(at[0], at[1], own?.[2] || (g?.twins.length ? g.name : name), !own))
  if (near) {
    if (g?.twins.length) twins.set(near.id, g.twins)
    return near
  }
  const [x] = stationsNear(packs.networks.weekend, at[0], at[1])
  throw new ArgError(
    inBeijing(at[0], at[1])
      ? `${own?.[2] || name}离最近的地铁站（${st(placeText(x.name))}）直线也有 ${x.km.toFixed(1)} 公里，走不过去。那里散场靠不上地铁，这里算不了，这一场的设定没有动。`
      : `高德找到的「${name}」不在北京，这里只算北京，这一场的设定没有动。`,
  )
}
/** 高德找到的场馆 → 同名的别处，换过去时说一声。只在内存里 */
const twins = new Map<string, string[]>()
/** 场馆 → 高德步行规划量过的路程。只在内存里 */
const walked = new Map<string, Record<string, number>>()
/** 自动估的场馆，接了高德就量一下走到各站多远；量不成仍按估的 */
async function walksTo(c: Ctx, v: Venue): Promise<Record<string, number> | undefined> {
  if (!v.auto || !c.rest) return undefined
  const S = c.model.packs.networks.weekend.stations
  if (!walked.has(v.id)) {
    const got: Record<string, number> = {}
    try {
      for (const a of v.access) {
        const x = S.find((y) => y.n === a.station)!
        c.log?.('高德 Web 服务', 'direction/walking', { from: v.name, to: a.station })
        got[a.station] = (await c.rest.walk([v.lng, v.lat], [x.x!, x.y!])).meters
      }
      walked.set(v.id, got)
    } catch {
      return undefined
    }
  }
  const got = walked.get(v.id)!,
    use = v.access.filter((a) => fairWalk(a, got[a.station])).map((a) => [a.station, got[a.station]] as const)
  return use.length ? Object.fromEntries(use) : undefined
}

/** 「2026-12-31」写得对不对；对就补齐成两位 */
export function parseDate(x: string): string | null {
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(x.trim())
  if (!m) return null
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d.toISOString().slice(0, 10) : null
}
export { serviceOf }
const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b),
  orNone = <T>(xs: T[]): T[] | undefined => (xs.length ? xs : undefined)
/** 那一场公布过的延时。不在里面的，是用户自己加的 */
const official = (s: Pick<Scenario, 'venue' | 'date' | 'notice'>) => {
  const all = CASES.find((k) => k.date === s.date && k.set.venue === s.venue)?.set.notice ?? []
  return (s.notice ?? []).filter((x) => all.some((y) => alike(x, y)))
}

/** 各区占比：和「依据」页「贴上售票分布」同一种写法。一个区也没认出来，或者有认不出的区，都不猜 */
function ticketsOf(c: Ctx, text: string): Record<string, number> | undefined {
  if (/^(?:都?按(?:常住)?人口|默认|不用|没有)/.test(text.trim())) return undefined
  const all = [...new Set(Object.values(c.model.packs.district ?? {}))],
    { tickets, miss, say } = parseTickets(text, all)
  if (!tickets || miss.length)
    throw new ArgError(
      `districts 没填进去：${[say?.replace(/。$/, ''), miss.length ? `没认出${miss.slice(0, 5).join('、')}` : ''].filter(Boolean).join('；') || '没有读到哪个区'}。写成「${EG.districts}」；能写的区有${all.join('、')}，别的区没有地铁站，不用写。`,
    )
  return tickets
}

export async function applyEvent(c: Ctx, a: any) {
  let p: Partial<Scenario> = {}
  if (a.venue) {
    const v = await findVenue(c, a.venue)
    if (v.id !== c.event.venue) {
      // 他改过散场时刻的，换场馆还按那个时刻，两处才好比；哪一天公布的那一场不带走
      const at = c.event.end + sooner(c.event),
        kept = !c.event.date && at !== { ...DEFAULTS, ...typical(c.model.venue(c.event.venue)) }.end
      p = {
        venue: v.id,
        ...typical(v),
        // 换了场馆，上一处配的对策不带过来
        ...BARE,
        orig: undefined,
        notice: undefined,
        ...(c.event.date && { service: DEFAULTS.service }),
        walks: await walksTo(c, v),
        ...(kept && { end: at }),
      }
    }
  }
  if (a.date) {
    const d = parseDate(a.date)
    if (!d) throw new ArgError(`看不懂日期「${a.date}」，写成 2026-12-31 这样`)
    const now = {
        venue: p.venue ?? c.event.venue,
        date: p.venue ? undefined : c.event.date,
        notice: p.venue ? undefined : c.event.notice,
      },
      set = onDate(now, d, a.day),
      told = set.notice ?? [],
      pub = official(now)
    // 用户自己说的「延到几点」不是哪一天的公告，换日期也留着
    p = {
      ...p,
      ...set,
      notice: orNone([
        ...told,
        ...(now.notice ?? []).filter((x) => !pub.includes(x) && !told.some((y) => y.line === x.line)),
      ]),
    }
    // 散场时刻和人数都跟那一场对得上，问的就是那一场，其余条件也照那场的
    const k = CASES.find((x) => x.date === d && x.set.venue === now.venue)
    if (k && a.end != null && endsOf(k).includes(parseTime(a.end) ?? NaN) && a.attendance === k.set.attendance)
      p = { ...p, ...k.set }
  }
  if (a.day) {
    p.service = a.day
    if (!a.date && c.event.date && serviceOf(c.event.date) !== a.day) p.date = undefined
  }
  if (a.end != null) {
    const t = mustTime('end', a.end)
    if (t < 20 * 60 + 30 || t > 24 * 60 + 40)
      throw new ArgError(
        `只推算 20:30 到次日 0:40 之间的散场，${t >= 25 * 60 ? `凌晨 ${Math.floor(t / 60) - 24}:${String(t % 60).padStart(2, '0')}` : hm(t)} 不在里面${t < 20 * 60 ? '：那时离末班还早' : ''}。`,
      )
    p.end = t
    p.orig = undefined
  }
  if (a.attendance != null) {
    const v = c.model.venue(p.venue ?? c.event.venue)
    // 网页上的人数框也是这个上限
    if (a.attendance > roomOf(v))
      throw new ArgError(
        v.auto
          ? `最多算到 ${people(roomOf(v))}，${people(Math.round(a.attendance))}超出了。`
          : `${v.name}坐满约 ${people(v.capacity)}，最多算到这个数，${people(Math.round(a.attendance))}超出了。`,
      )
    p.attendance = Math.round(a.attendance)
  }
  if (a.metro_share != null) p.metroShare = Math.min(0.95, Math.max(0.05, a.metro_share))
  if (a.visitor_share != null) p.visitorShare = a.visitor_share
  if (a.walk_speed != null) p.pace = Math.round(a.walk_speed)
  if (a.closed_stations) {
    const all = c.model.venue(p.venue ?? c.event.venue).access.map((x) => x.station)
    const shut = (a.closed_stations as string[]).map((n) => {
      const k = String(n).replace(/(地铁)?站$/, ''),
        hit = all.find((x) => x === k)
      if (!hit) throw new ArgError(`${k}不是场馆周边的进站口。能选的有${all.join('、')}。`)
      return hit
    })
    if (shut.length === all.length) throw new ArgError('周边车站全封了就没有地铁可坐，至少留一个。')
    p.closed = shut.length ? shut : undefined
  }
  if (a.districts != null) p.tickets = ticketsOf(c, a.districts)
  c.event = { ...c.event, ...p }
}

/** 不带自己加的对策。公告里的延时是既有条件，要留着 */
const plain = (s: Scenario): Scenario => ({ ...bareOf(s), rev: undefined })
/** 「瀛海」「往瀛海方向」「内环」说的是第几个方向；「双向」是 undefined，听不懂是 null。说的是中间某站，就看它在场馆的哪一头 */
export function wayOf(c: Ctx, line: string, x: string): number | null | undefined {
  if (/双向|两个方向|两头|两边/.test(x)) return undefined
  const k = x.replace(/\s/g, '').replace(/^(开?往|去|朝|向)|站?(方向|那头|那边)?$/g, '')
  const { stations, lines } = c.model.packs.networks[c.event.service],
    l = lines.find((y) => y.n === line)!,
    hit = c.model.ways(c.event.service, line).filter((w) => k.length > 1 && w.text.replace(/\s/g, '').includes(k))
  if (hit.length === 1) return hit[0].dir
  // 说「东行」，在 14 号线上是「东北行」
  const d = l.dirs.findIndex((y) => y === k || (/^[东西南北]行$/.test(k) && y.includes(k[0])))
  if (d >= 0) return d
  const at = l.seq.findIndex((i) => stations[i].n.replace(/站$/, '') === k),
    gate = l.seq.findIndex((i) => c.model.gates(c.event).some((g) => g.station === stations[i].n))
  if (at < 0 || l.loop) return null
  if (at === 0 || at === l.seq.length - 1) return at ? 0 : 1
  return gate < 0 || gate === at ? null : at > gate ? 0 : 1
}
const view = (c: Ctx, s: Scenario) => c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve')
/** 空车只加在离场馆最近的一站 */
const specialText = (c: Ctx, s: Scenario): string => {
  const a = c.model.specialAt(s)
  return `${a.station}站${a.lines.map(lineText).join('、')}${a.lines.length > 1 ? '每条线' : ''}每个方向加开 ${s.specials} 列空车`
}
const told = (s: Pick<Scenario, 'notice'>) =>
  (s.notice ?? []).map(
    (x) => `${lineText(x.line)}在${st(placeText(x.station))}${x.to ? `往${x.to}方向` : ''}延到 ${hm(x.until)}`,
  )
/** 这一场的条件，连同公告的延时和加上的对策：数是连对策一起算的，就得一起说 */
const scene = (c: Ctx) => [setting(c), ...told(c.event), ...measures(c, c.event)].join('，')
export function measures(c: Ctx, s: Scenario): string[] {
  const all = c.model.packs.networks[s.service].lines.map((l) => l.n),
    by = new Map<number, string[]>()
  for (const [l, m] of Object.entries(s.extend)) if (m > 0) by.set(m, [...(by.get(m) ?? []), l])
  const lines = [...by].map(([m, ls]) => {
    // 有只延一头的，就一条一条写清楚
    const rest = ls.some((l) => s.oneWay?.[l] != null) ? all : all.filter((l) => !ls.includes(l)),
      who = !rest.length
        ? '全部线路'
        : rest.length <= 3
          ? `除${rest.map(lineText).join('、')}外，全部线路`
          : ls.map((l) => c.model.extendName(s, l)).join('、')
    return `${who}${ls.length > 1 ? '各' : ''}延时 ${m} 分钟`
  })
  return [
    ...(sooner(s) ? [`比原定的 ${hm(planned(s))} 早散 ${sooner(s)} 分钟`] : []),
    ...lines,
    ...(s.specials ? [specialText(c, s)] : []),
    ...(s.buses ? [`${s.buses} 辆接驳车`] : []),
  ]
}
const today = (c: Ctx) => new Date((c.today?.() ?? new Date()).getTime() + 8 * 3600e3).toISOString().slice(0, 10)
/** 不是今年的，把年份写出来 */
const TABLE = { weekend: '周末', weekday: '工作日' }
const dayOf = (c: Ctx, s: Scenario) =>
  s.date
    ? `${s.date.slice(0, 4) === today(c).slice(0, 4) ? '' : `${s.date.slice(0, 4)} 年 `}${dateText(s.date)}${serviceOf(s.date) === s.service ? '' : `（按${TABLE[s.service]}时刻表）`}`
    : TABLE[s.service]
/** 站名后面补「站」：「北京南站」不再补 */
export const st = (n: string) => (/站$/.test(n) ? n : `${n}站`)
/** 和 about 同一套取整，但给数字：总数和分项要加得起来 */
const rough = (n: number) => Number(about(n).replace(/,/g, ''))
/** 总数拆成两半，取整以后仍然加得起来 */
const split = (n: number, gone: number) => {
  const all = rough(n),
    a = Math.min(all, rough(gone)),
    b = all - a
  return a <= 0
    ? '都是被排队耽误的'
    : b <= 0
      ? '都是走出场馆时就已经没车'
      : `其中 ${about(a)} 人走出场馆时就已经没车，${about(b)} 人是被排队耽误的`
}
export function setting(c: Ctx, s = c.event, end = true): string {
  const v = c.model.venue(s.venue)
  const odd = [
    s.metroShare !== DEFAULTS.metroShare ? `按 ${Math.round(s.metroShare * 100)}% 的人坐地铁算` : '',
    s.visitorShare !== (v.origin?.visitors ?? DEFAULTS.visitorShare)
      ? `按 ${Math.round(s.visitorShare * 100)}% 是外地观众算`
      : '',
    s.pace !== DEFAULTS.pace ? `按每分钟走 ${s.pace} 米算` : '',
    s.tickets && !alike(s.tickets, v.origin?.districts) ? '按给的各区占比算' : '',
  ].filter(Boolean)
  return `${dayOf(c, s)}，${v.name}，${s.attendance.toLocaleString('zh-CN')} 人${end ? `，${hm(s.end)} 散场` : ''}${s.closed?.length ? `，${s.closed.join('、')}站封站` : ''}${odd.map((x) => `，${x}`).join('')}`
}
const names = (c: Ctx, ids: number[]) =>
  ids.map((d) => placeText(c.model.packs.networks[c.event.service].stations[d].n))
const top = (x: Float64Array, n: number) =>
  [...x.keys()]
    .filter((d) => x[d] >= 1)
    .sort((a, b) => x[b] - x[a])
    .slice(0, n)
/** 「约 4,000 人赶不上」「几乎都赶得上」 */
export const leftText = (n: number, tail = '回家的地铁'): string =>
  n < 1 ? '所有人都赶得上地铁' : n < 50 ? `几乎都赶得上，约 ${about(n)} 人除外` : `约 ${about(n)} 人赶不上${tail}`
/** 差不到 2% 就算没变 */
export const same = (a: number, b: number) => Math.abs(a - b) < Math.max(20, Math.max(a, b) * 0.02)

/** 延时是不是照那晚的公告来的；自己改过就不算 */
const past = (c: Ctx, s: Scenario) =>
  !!s.date &&
  s.date < today(c) &&
  CASES.some((k) => k.date === s.date && JSON.stringify(k.set.notice) === JSON.stringify(s.notice))
/** 封了站，赶不上的人反而少，要说清为什么，不然像算错了。n 是封站后的人数 */
async function shutNote(c: Ctx, s: Scenario, n: number): Promise<string> {
  if (!s.closed?.length) return ''
  const open = (await view(c, { ...s, closed: undefined })).totals.strandedAll
  return open <= n || same(open, n)
    ? ''
    : `比不封站少约 ${about(rough(open) - rough(n))} 人：不封时，大家都去近的站，同一趟车坐不下；封站后有人改去远一点的站，分到了别的车上。多走的路算进去了，路上拥挤没有算。`
}
/** 推演当前设定，写成一段话。was 是改之前的设定：看过那场的结果，就先说净变化 */
async function summary(c: Ctx, was?: Scenario): Promise<ToolResult> {
  const s = c.event,
    b = await view(c, plain(s)),
    lev = measures(c, s),
    pub = told(s),
    v = lev.length ? await view(c, s) : b
  const n0 = b.totals.strandedAll,
    n = v.totals.strandedAll,
    worst = top(v.stranded, 5),
    out: string[] = [],
    key = (x: Scenario) =>
      JSON.stringify([x.end, x.attendance, x.service, x.metroShare, x.visitorShare, x.pace, x.closed, x.notice])
  const moved = !!was && c.seen && was.venue === s.venue && key(was) !== key(s)
  // 对策没变、只改了场次的，写明是在哪套安排上算的：前一问配的方案，问的人未必还记得
  const kept = moved && lev.length > 0 && lev.join() === measures(c, was!).join()
  const old = moved ? (await view(c, was!)).totals.strandedAll : 0,
    bare = pub.length ? (await view(c, { ...plain(s), notice: undefined })).totals.strandedAll : n0
  out.push(
    `${setting(c)}${pub.length ? `，${past(c, s) ? '按当晚公告，' : ''}${pub.join('，')}` : ''}${lev.length && !kept ? `，${lev.join('，')}` : ''}。`,
  )
  if (moved)
    out.push(
      `${kept ? `照你现在的安排（${lev.join('，')}），` : ''}` +
        (same(old, n)
          ? `赶不上的人和改之前差不多，都是约 ${about(n)} 人。`
          : `赶不上的人从约 ${about(old)} 变成约 ${about(n)}，比改之前${n > old ? '多' : '少'}约 ${about(Math.abs(n - old))} 人。`),
    )
  if (lev.length) {
    if (same(n0, n))
      out.push(n0 < 50 ? `${leftText(n)}，用不着这些对策。` : `加上这些对策，人数基本不变，仍约 ${about(n)} 人赶不上。`)
    else if (n > n0) out.push(`反而更差：不做安排约 ${about(n0)} 人赶不上，加上对策变成约 ${about(n)} 人。`)
    else
      out.push(
        moved
          ? `${pub.length ? `光靠延到的末班，还有约 ${about(n0)} 人赶不上；别的对策` : `其中不做安排会有约 ${about(n0)} 人赶不上，对策`}多送约 ${lessOf(n0, n)} 人到家。`
          : `赶不上地铁的人从约 ${about(n0)} 降到约 ${about(n)}，多送约 ${lessOf(n0, n)} 人到家。`,
      )
  } else if (pub.length) {
    const bits = [...(moved ? [] : [leftText(n)]), ...(same(bare, n) ? [] : [`要是不延时，会有约 ${about(bare)} 人`])]
    if (bits.length) out.push(`${bits.join('；')}。`)
  } else if (!moved) out.push(n < 50 ? `${leftText(n)}。` : `${leftText(n)}，${split(n, v.totals.tooLate)}。`)
  if (!lev.length) out.push(await shutNote(c, s, n))
  if (worst.length && n >= 50)
    out.push(`人数最多的片区：${worst.map((d) => `${names(c, [d])[0]} ${about(v.stranded[d])} 人`).join('、')}。`)
  c.seen = true
  return {
    text: out.join(''),
    data: {
      event: brief(c),
      stranded: Math.round(n),
      stranded_without_measures: Math.round(n0),
      ...(pub.length ? { stranded_without_announced_extension: Math.round(bare) } : {}),
      ...(moved ? { stranded_before_change: Math.round(old) } : {}),
      metro_riders: Math.round(b.totals.demand),
      too_late: Math.round(v.totals.tooLate),
      queued: Math.round(v.totals.queued),
      max_wait_min: Math.round(v.totals.maxWaitMin),
      top_areas: worst.map((d) => ({
        area: names(c, [d])[0],
        stranded: Math.round(v.stranded[d]),
        latest_exit: ((x) => (x < 0 ? null : hm(x)))(lastOf(c.model, v, d).at),
      })),
    },
  }
}
/** 只要延一头的，说清楚另一头也延能多换来什么 */
const other = (r: LineGain): string => {
  if (r.only == null) return ''
  const more = r.saved - r.ways![r.only].saved
  return `；两个方向都延要多开 ${r.trains} 列，${more < 5 ? '送到家的人一样多' : `只再多送约 ${about(more)} 人`}`
}
/** 只延一头的线各往哪头，照 apply_measures 的写法 */
export const headed = ({ event: s, model }: Ctx) =>
  s.oneWay && {
    extend_to: Object.fromEntries(Object.entries(s.oneWay).map(([l, d]) => [l, model.wayText(s.service, l, d)])),
  }
function brief(c: Ctx) {
  const s = c.event
  return {
    venue: c.model.venue(s.venue).full,
    date: s.date ?? null,
    day: s.service,
    end: hm(s.end),
    attendance: s.attendance,
    metro_share: s.metroShare,
    extend: s.extend,
    ...headed(c),
    special_trains: s.specials,
    shuttle_buses: s.buses,
    ...(s.closed?.length ? { closed_stations: s.closed } : {}),
  }
}

/** 接驳车开往哪里 */
async function shuttleText(c: Ctx): Promise<{ text: string; data?: { to: string }[] }> {
  if (!(c.event.buses > 0)) return { text: '' }
  const v = await view(c, c.event)
  if (!v.shuttle?.stops.length)
    return {
      text: c.model.venue(c.event.venue).auto
        ? `这 ${c.event.buses} 辆接驳车没有派出去：哪个方向都凑不满 ${AUTO_WAY} 人，不值得专门跑一趟，请这些人约网约车或坐夜班公交。`
        : '',
    }
  const used = new Set(v.shuttle.runs.map((r) => r.bus)).size
  return {
    text: `接驳车开往${v.shuttle.stops.map((x) => `${names(c, [x.stop])[0]}（${x.runs} 班，单程约 ${Math.round(x.driveMin)} 分钟，约 ${about(x.riders)} 人）`).join('、')}。${used < c.event.buses ? `${c.event.buses} 辆里用得上 ${used} 辆。` : ''}`,
    data: v.shuttle.stops.map((x) => ({
      to: names(c, [x.stop])[0],
      runs: x.runs,
      first: hm(x.first),
      last: hm(x.last),
      drive_min: Math.round(x.driveMin),
      riders: Math.round(x.riders),
    })),
  }
}
/** 派车前先把行车时间查好。查不成不挡着推演，只说明一声 */
async function ready(c: Ctx, s: Scenario, scout = false): Promise<string> {
  if (!(s.buses > 0) && !scout) return ''
  if (!c.refine) return '单程时间按距离估算。'
  try {
    return (await c.refine(s, c)) ?? '单程时间按距离估算。'
  } catch (e) {
    return `${(e as Error).message.replace(/[。.]$/, '')}，单程时间先按距离估算。`
  }
}
export const hintOf = (c: Ctx) => c.hint ?? '在「依据」页填 Key'
/** 没接高德时不让人白问：给高德网页的链接，不用 Key，点开就能看。链接单独占一行，网页上会写成「在高德地图打开」 */
const openIt = (c: Ctx, what: string, links: [string, string][], tail = ''): string =>
  `${what}\n${links.map(([t, u]) => `${t}：${u}`).join('\n')}\n${tail}接入高德（${hintOf(c)}）后，这里直接给数。`
/** 从场馆（或已定的上客点）到某地，两头的坐标和名字 */
function ends(c: Ctx, p: Spot): [UriPoint, UriPoint] {
  const s = c.event,
    v = c.model.venue(s.venue),
    x = c.model.packs.networks[s.service].stations[p.station],
    [lng, lat] = p.at ?? [x.x!, x.y!]
  return [
    s.pickup ?? { name: v.auto ? v.name : bareText(v.full), lng: v.lng, lat: v.lat },
    { name: p.at ? p.place : `${bareText(p.name)}地铁站`, lng, lat },
  ]
}
/** 开车从哪里起步。点名的先在场馆周边的停车场里找，再当地址去认；没点名的用定好的上客点，再没有就和配方案的高德复核同一处 */
async function startFrom(
  c: Ctx,
  s: Scenario,
  said?: string,
): Promise<{ at: { name: string; lng: number; lat: number }; why: string }> {
  const v = c.model.venue(s.venue),
    rest = c.rest!,
    ask = () => c.log?.('高德 Web 服务', 'place/around', { near: v.name })
  if (said) {
    const lot = await lotsOf(rest, v, s, ask).then(
      (x) => lotNamed(x.list, said),
      () => null,
    )
    if (lot) return { at: { ...lot, name: `「${lot.name}」入口` }, why: '' }
    const g = await geocode(said, { rest }, c.log)
    if (!g) throw new ArgError(`高德没认出起点「${said}」。换成 find_pickup 列出的停车场名，或者写详细一点的地址。`)
    return { at: { name: said, lng: g.at[0], lat: g.at[1] }, why: '' }
  }
  if (s.pickup) return { at: s.pickup, why: '' }
  const yard = await yardFor(rest, v, s, ask)
  return yard
    ? {
        at: { ...yard, name: `「${yard.name}」入口` },
        why: '上客点还没定，先从这个地面停车场起步，和配方案时的高德复核一样；能不能停大巴要问场地方。',
      }
    : {
        at: { name: `${v.name}正中间`, lng: v.lng, lat: v.lat },
        why: '上客点还没定，场馆边上也没找到地面停车场，先从正中间算，会偏慢。',
      }
}
/** 定下上客点：先在场馆周边的停车场里找，再当地址去认。场馆、人数、对策都不动 */
async function choosePickup(c: Ctx, said: string) {
  const s = c.event,
    v = c.model.venue(s.venue)
  if (!said) {
    c.event = { ...s, pickup: undefined }
    return { text: '上客点不定了，行车时间回到从场馆边上起步。' }
  }
  if (!c.rest)
    return {
      text: `没接高德，认不出「${said}」在哪，上客点没有定，这一场的设定没有动。可以在网页的协调会单页里填名字和走过去几分钟；接入高德（${hintOf(c)}）后，说一句就能定。`,
    }
  const { at } = await startFrom(c, s, said),
    km = distKm(v.lng, v.lat, at.lng, at.lat)
  if (km > 3)
    return {
      text: `高德把「${said}」认在离${v.name}约 ${km.toFixed(1)} 公里的地方，走过去太远，上客点没有定。换成 find_pickup 列出的停车场，或者写详细一点的地址。`,
    }
  const name = at.name.replace(/^「|」入口$/g, ''),
    walk = 'walk' in at ? Number(at.walk) : Math.max(1, Math.round((km * 1300) / s.pace))
  c.event = { ...s, pickup: { name, lng: at.lng, lat: at.lat, walk } }
  return {
    text: `上客点定在${name}，从${v.name}走约 ${walk} 分钟。${s.buses > 0 ? `${s.buses} 辆接驳车` : '派车以后，接驳车'}、行车时间、司机导航和协调会单都从这里起步，场次和人数没有动。能不能停大巴、当晚能不能用，要和场地方确认。`,
    data: { pickup: name, walk_min: walk },
  }
}
const NOTE = (p: Spot) => (p.note ?? '') + (p.km > 0 ? `「${p.place}」离${st(p.name)}约 ${p.km.toFixed(1)} 公里。` : '')

async function locate(c: Ctx, q: string): Promise<Spot> {
  return findPlace(
    q,
    c.model.packs,
    c.model.packs.networks[c.event.service].stations,
    { mcp: c.mcp, rest: c.rest, hint: c.hint },
    c.log,
  )
}

export const TOOLS: Tool[] = [
  {
    name: 'simulate_event',
    title: '推演一场散场',
    description:
      '设定一场演出或球赛，推演散场后有多少观众赶不上回家的地铁，以及哪些片区受影响最大。改了场馆、日期、散场时刻、人数时先调这个。',
    schema: {
      type: 'object',
      properties: { ...EVENT, reset: { type: 'boolean', description: '回到这个场馆常见的一场，清掉改过的设定和对策' } },
    },
    async run(c, a) {
      if (a.reset) {
        const v = a.venue ? await findVenue(c, a.venue) : c.model.venue(c.event.venue)
        c.event = { ...DEFAULTS, venue: v.id, ...typical(v), walks: await walksTo(c, v), rev: c.event.rev }
      }
      const was = c.event
      await applyEvent(c, a)
      await ready(c, c.event)
      const r = await summary(c, a.reset ? undefined : was)
      return a.reset ? { ...r, text: `已回到最初的设定。${r.text}` } : r
    },
  },
  {
    name: 'last_exit',
    title: '查某个片区最晚几点走',
    description:
      '给一个小区、地址、地铁站名或线名，返回从场馆回去最晚几点必须走出场馆、当晚最后一种坐法（逐班时刻），以及这个片区预计有多少人赶不上。说了几点出来，就先判断来不来得及。',
    schema: {
      type: 'object',
      properties: {
        place: { type: 'string', description: '小区、地址、地铁站名或线名，例如 天通苑西三区' },
        leave: { type: 'string', description: '打算几点走出场馆，例如 23:10；写了就先说来不来得及' },
        songs: {
          type: 'boolean',
          description: '问「还能听几首返场」时写 true：把散场后还能留的时间折成几首歌，一首按 5 分钟',
        },
        ...EVENT,
      },
      required: ['place'],
    },
    async run(c, a) {
      await applyEvent(c, a)
      const line = /线|T1/.test(a.place) ? lineName(c, a.place, true) : null
      if (line) return lineExit(c, line)
      const p = await locate(c, a.place),
        r = await exitOf(c, p, a.leave == null ? null : mustTime('leave', a.leave))
      if (a.songs) return { ...r, text: `${await songsLeft(c, p)}${r.text}` }
      // 已经来不及坐地铁的，接了高德就接着答怎么回：夜班公交和打车费
      if (c.rest && a.leave != null && (r.data as { in_time?: string } | undefined)?.in_time === 'no')
        try {
          const n = await callTool(c, 'after_last_train', { place: a.place, leave: a.leave })
          return { ...r, text: `${r.text}\n${n.text}` }
        } catch {
          /* 没查成就只说来不及 */
        }
      return r
    },
  },
  {
    name: 'venue_last_trains',
    title: '看场馆周边的末班',
    description:
      '列出场馆周边各个地铁站、每条线、每个方向当晚的末班时刻。要换乘的目的地，末班往往更早，用 last_exit 按目的地查。',
    schema: {
      type: 'object',
      properties: {
        line: { type: 'string', description: '只看某一条线，例如 8号线' },
        station: { type: 'string', description: '只看场馆周边的某一个站，例如 奥体中心' },
        ...EVENT,
      },
    },
    async run(c, a) {
      await applyEvent(c, a)
      const v = await view(c, c.event),
        line = a.line ? lineName(c, a.line) : null,
        round = runsheet(c.model, v, v).gates,
        all = a.station ? round.filter((g) => g.station === a.station.replace(/(地铁)?站$/, '')) : round
      if (!all.length)
        throw new ArgError(
          `场馆周边没有「${a.station}」，能看的是${round.map((g) => st(g.station)).join('、')}。别的站按目的地查，用 last_exit。`,
        )
      const gates = all
        .map((g) => ({ ...g, lasts: g.lasts.filter((x) => !line || x.line === lineText(line)) }))
        .filter((g) => g.lasts.length)
      if (!gates.length)
        return {
          text: `${lineText(line!)}不经过${c.model.venue(c.event.venue).name}周边，要换乘。说出目的地，例如「去天通苑最晚几点走」，按目的地查才准。`,
        }
      // 几条线、好多个方向列下来，头尾两个先挑出来说
      const order = gates
          .flatMap((g) => g.lasts.map((x) => ({ ...x, station: g.station })))
          .sort((x, y) => x.at - y.at),
        span =
          order.length > 2
            ? `最早收的是${st(order[0].station)}的${order[0].line}往${order[0].toward}，${hm(order[0].at)}；最晚的是${st(order[order.length - 1].station)}的${order[order.length - 1].line}往${order[order.length - 1].toward}，${hm(order[order.length - 1].at)}。`
            : ''
      const walk = new Map(
        c.model
          .access(c.event)
          .map((x) => [placeText(c.model.packs.networks[c.event.service].stations[x.station].n), x.walk]),
      )
      return {
        text: `${dayOf(c, c.event)}，${c.model.venue(c.event.venue).name}周边${span ? `，${span}各站的末班：` : '的末班：'}${gates.map((g) => `${st(g.station)}（走过去约 ${walk.get(g.station)} 分钟）${g.lasts.map((x) => `${x.line}往${x.toward} ${hm(x.at)}`).join('，')}`).join('；')}。要换乘的，末班往往更早，按目的地问才准。`,
        data: gates.map((g) => ({
          station: g.station,
          last_trains: g.lasts.map((x) => ({ line: x.line, toward: x.toward, at: hm(x.at) })),
        })),
      }
    },
  },
  {
    name: 'delay_curve',
    title: '比较不同散场时刻',
    description: '从早到晚逐个散场时刻推演，返回每个时刻会有多少人赶不上，再晚十分钟多多少人，以及哪一段时间涨得最快。',
    schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: '起始时刻，默认 21:30' },
        to: { type: 'string', description: '结束时刻，默认 23:30' },
        ...EVENT,
      },
    },
    async run(c, a) {
      await applyEvent(c, a)
      const FROM = 20 * 60 + 30,
        TO = 24 * 60 + 30,
        from = Math.max(FROM, mustTime('from', a.from ?? '21:30')),
        to = Math.min(TO, Math.max(from + (a.from != null && a.to != null ? 1 : 10), mustTime('to', a.to ?? '23:30'))),
        s = c.event
      // 和网页上那条曲线同一种算法、同一个范围，两处读数才一致
      const line = (x: Scenario, from: number, to: number, step: number, channel: string) =>
        c.run<CurvePoint[]>({ kind: 'curve', scenario: x, from, to, step }, channel)
      const lev = measures(c, s),
        none = await line(plain(s), FROM, TO, STEP, 'agent-curve'),
        best = steepestOf(none),
        pair = a.from != null && a.to != null
      // 带着对策重算很慢，只算要报的那几个时刻
      const at = async (end: number) =>
        lev.length || (end - FROM) % STEP
          ? (await view(c, { ...s, end })).totals.strandedAll
          : (valueAt(none, end) ?? 0)
      // 有对策时，照同一套安排执行（接驳车的去处不变），和网页、协调会单一个口径
      const ten = async () => {
        if (!lev.length) return rough(await at(s.end + 10)) - rough(await at(s.end))
        const x = await c.run<Late[]>({ kind: 'late', scenario: s, at: [0, 10] }, 'agent-late-ten')
        return rough(x[1].plan) - rough(x[0].plan)
      }
      const add = pair || s.end + 10 > TO ? null : await ten(),
        show: { end: number; stranded: number }[] = []
      for (let x = from; x < to; x += 30) show.push({ end: x, stranded: await at(x) })
      show.push({ end: to, stranded: await at(to) })
      const p = show[0],
        q = show[show.length - 1],
        gap = rough(q.stranded) - rough(p.stranded),
        read = show.map((x) => `${hm(x.end)} 散场约 ${about(x.stranded)} 人赶不上`)
      const say = pair
        ? `${read[read.length - 1]}，${same(p.stranded, q.stranded) || gap <= 0 ? `和 ${hm(p.end)} 散场差不多（约 ${about(p.stranded)} 人）` : `比 ${hm(p.end)} 散场的约 ${about(p.stranded)} 人，多约 ${about(gap)} 人`}。${
            show.length > 2
              ? `中间：${show
                  .slice(1, -1)
                  .map((x) => `${hm(x.end)} 约 ${about(x.stranded)} 人`)
                  .join('，')}。`
              : ''
          }`
        : `${add == null ? '' : `${lev.length ? '照这套安排执行，' : ''}再晚 10 分钟，${add < 10 ? '赶不上的人差不多。' : `多约 ${add.toLocaleString('zh-CN')} 人赶不上。`}`}${read.join('，')}。`
      // 五个场馆的默认场次有现成的「稳妥」和底线，先答到底几点合适
      const had = pair ? null : readyOf(plain(s)),
        calm = had?.ribbon ? calmOf(had.ribbon) : null,
        stop = had?.cutoff?.at,
        when =
          calm != null && stop != null
            ? `${hm(calm)} 前散较稳妥，最晚别拖过 ${hm(stop)}：到那时，换哪组假设都有一成以上赶不上。`
            : ''
      return {
        text: `${when}${setting(c, s, !pair)}${lev.length ? `，${lev.join('，')}` : ''}。${say}${best ? `${lev.length ? '不做安排的话，' : ''}${hm(best.from)} 到 ${hm(best.to)} 这一段涨得最快：每拖一分钟，约多 ${about(best.rate)} 人。` : ''}`,
        data: {
          curve: (lev.length || pair ? show : none.filter((x) => x.end >= from && x.end <= to)).map((x) => ({
            end: hm(x.end),
            stranded: Math.round(x.stranded),
          })),
          ten_minutes_later: add == null ? null : Math.round(add),
          steepest: best && { from: hm(best.from), to: hm(best.to), per_minute: Math.round(best.rate) },
        },
      }
    },
  },
  {
    name: 'latest_end',
    title: '办在哪里能散得更晚',
    description:
      '同一场演出办在哪里能散得更晚：比几个地方，或者看某个时刻散场全城还有几个地铁站来得及。读事先算好的全城数据，不推演，也不改当前这一场。',
    schema: {
      type: 'object',
      properties: {
        places: {
          type: 'array',
          items: { type: 'string' },
          description: '要比的几处，场馆、地名或地铁站名，例如 ["工体", "首钢园"]；不写就看全城',
        },
        attendance: {
          type: 'number',
          description: '那一场来多少人，默认 1 万。只算了 5 千、1 万、3 万、6 万四档，取最近的一档',
          minimum: 1,
        },
        day: EVENT.day,
        end: { type: 'string', description: '看这个时刻散场，全城还有几个站来得及，例如 22:30' },
      },
    },
    async run(c, a) {
      const venues: Venue[] = []
      for (const x of a.places ?? []) venues.push(await findVenue(c, x))
      if (a.end == null && venues.length > 1 && venues.every((v) => !v.auto)) return hallsLast(c, venues, a)
      return whereText(c.model.packs, {
        venues,
        attendance: a.attendance,
        service: a.day,
        end: a.end == null ? undefined : mustTime('end', a.end),
      })
    },
  },
  {
    name: 'uncertainty',
    title: '看这个数有多大把握',
    description:
      '把坐地铁比例、观众来源、放行快慢等假设同时随机改动几十次，看赶不上的人数大致落在什么范围。被问到「准不准」「误差多大」时用。',
    schema: { type: 'object', properties: EVENT },
    async run(c, a) {
      await applyEvent(c, a)
      const n = 48,
        xs = await c.run<Draw[]>({ kind: 'spread', scenario: c.event, n }, 'agent-spread'),
        band = bandOf(xs)
      const v = await view(c, c.event),
        slow = slowText(c)
      return {
        text: `${setting(c)}，约 ${about(v.totals.strandedAll)} 人赶不上。${c.model.venue(c.event.venue).id === 'birdnest' ? '站口放人快慢照高德千舆的到访数据定过，' : ''}总人数是仿真估算，还没有当晚的进站数可以核对。把各项假设同时随机改动 ${n} 次，八成情形在 ${about(band.low)} 到 ${about(band.high)} 人之间。「最晚几点走」按逐班时刻表算，比人数可靠${slow ? `；${slow}` : ''}。`,
        data: {
          stranded: Math.round(v.totals.strandedAll),
          low: Math.round(band.low),
          high: Math.round(band.high),
          runs: n,
        },
      }
    },
  },
  {
    name: 'calibrate_gates',
    title: '照客流画像给站口定标',
    description:
      '给出这个场馆某一场散场后各地铁站口的人数占比（例如用高德千舆在各站口圈出来的到访设备占比），反推每个站口每分钟放多少人，并说明定标前后这一场赶不上的人数怎么变。默认只核对、不改设定。千舆那一场的散场时刻和人数写在 end、attendance 里。',
    schema: {
      type: 'object',
      properties: {
        gate_shares: {
          type: 'string',
          description:
            '各站口占比，至少两个站，例如 "奥林匹克公园 45%，奥体中心 24%，北土城 19%，安立路 12%"；写设备数也行',
        },
        apply: {
          type: 'boolean',
          description: '定出来的速度要不要用到后面的推演。默认不用，只核对、只报怎么改；用户说「就按这个算」时写 true',
        },
        ...EVENT,
      },
      required: ['gate_shares'],
    },
    async run(c, a) {
      const was = c.event
      await applyEvent(c, a)
      const then = plain(c.event),
        gates = c.model.gates(then),
        { got, miss } = parseGates(
          a.gate_shares,
          gates.map((g) => g.station),
        ),
        on = gates.filter((g) => got.has(g.station))
      if (on.length < 2 || miss.length) {
        c.event = was
        throw new ArgError(
          `gate_shares 没填进去：${miss.length ? `没认出${miss.slice(0, 4).join('、')}` : '至少要两个站'}。${c.model.venue(then.venue).name}周边的站是${gates.map((g) => st(placeText(g.station))).join('、')}，写成「${gates
            .slice(0, 2)
            .map((g, i) => `${placeText(g.station)} ${[45, 24][i]}%`)
            .join('，')}」。`,
        )
      }
      const place = new Map(gates.map((g, i) => [g.station, i])),
        r = await tune(
          on.map((g) => ({ station: g.station, rate: g.gatePerMin })),
          on.map((g) => got.get(g.station)!),
          async (as) => {
            const x = await view(c, { ...then, gateAs: { ...then.gateAs, ...as } })
            return on.map((g) => x.gates[place.get(g.station)!].people)
          },
        ),
        pct = (x: number) => `${Math.round(x * 100)}%`,
        pts = (x: number) => `${Math.round(x * 100)} 个百分点`,
        fit = r.before <= FIT || !r.gateAs,
        // 人数按现在看的这一场算：千舆那场只拿来定站口
        now = was.venue === then.venue ? plain(was) : then,
        tuned = { ...now, gateAs: { ...now.gateAs, ...r.gateAs } },
        left = async (x: Scenario) => (await view(c, x)).totals.strandedAll,
        [x, y] = fit ? [0, 0] : [await left(now), await left(tuned)],
        use = !fit && a.apply === true,
        given = [a.date ?? a.day, a.end, a.attendance].some((k) => k != null),
        /** 没说占比是哪一场量的：照眼下这一场比，话说在最前面 */
        basis = given
          ? ''
          : `没说这份占比是哪一场量的，先按${setting(c, then)}来比。散场时刻和人数不同，占比也会变，补上那一场的日期、散场时刻和人数再比一次才准。`
      c.event = use ? { ...was, ...(was.venue === then.venue ? {} : then), gateAs: tuned.gateAs } : was
      const moved = r.rows.filter((k) => k.to !== k.from)
      return {
        text: `${basis}${
          fit
            ? `${r.before <= FIT ? `已经对得上，不用改，差得最多的站也只差 ${pts(r.before)}。推演用的是${setting(c, then)}` : `怎么调站口都不会更像，没有改：差得最多的站差 ${pts(r.before)}，多半是走路远近或观众去向的事`}：${r.rows.map((k) => `${st(placeText(k.station))}给的是 ${pct(k.seen)}，推演是 ${pct(k.was)}`).join('；')}。`
            : `照这份占比定了站口：${moved.map((k) => `${st(placeText(k.station))}从每分钟约 ${Math.round(k.from)} 人改成约 ${k.to} 人`).join('，')}。占比差得最多的站，从差 ${pts(r.before)}降到 ${pts(r.after)}。${setting(c, now)}，赶不上的人从约 ${about(x)} 变成约 ${about(y)}。${use ? '后面都按这个站口速度算，要还原就说「回到最初的设定」。' : '这里只核对，这一场的设定没有动；要用到后面，把占比连着「就按这个算」再说一遍。'}占比只说得出站口之间谁快谁慢，所以放得最快的站没有动。这是拿一场的数据校准，不能再拿它来验证。`
        }`,
        data: {
          gates: r.rows.map((k) => ({
            station: k.station,
            share_given: Number(k.seen.toFixed(3)),
            share_before: Number(k.was.toFixed(3)),
            share_after: Number(k.now.toFixed(3)),
            per_minute_before: Math.round(k.from),
            per_minute: Math.round(k.to),
          })),
          worst_gap_before: Number(r.before.toFixed(3)),
          worst_gap_after: Number(r.after.toFixed(3)),
          ...(!fit && { stranded_before: Math.round(x), stranded_after: Math.round(y) }),
          applied: use,
          event_given: given,
          event: brief(c),
        },
      }
    },
  },
  {
    name: 'rank_lines',
    title: '看延哪条线最管用',
    description:
      '逐条地铁线单独试：只把这一条线的末班往后延若干分钟，能多送多少人到家，是不是只要延一个方向，要多开几列车。已经定了早散、派车、延时的，照现在这套往下算，回再延一条还能少几人。',
    schema: {
      type: 'object',
      properties: {
        minutes: {
          type: 'number',
          description: '延多少分钟，默认 30；23:30 以后散场默认 120',
          minimum: 10,
          maximum: 120,
        },
        line: { type: 'string', description: '只问某一条线值不值得延时写它，例如 8号线' },
        lines: {
          type: 'array',
          items: { type: 'string' },
          description: '只比较这几条线，例如 ["8号线", "5号线"]；不改设定',
        },
        least: { type: 'boolean', description: '问哪条线延时最不划算时写 true，从最没用的说起' },
        ...EVENT,
      },
    },
    async run(c, a) {
      const was = c.event
      await applyEvent(c, a)
      const one = a.line ? lineName(c, a.line) : null
      // 已经定了安排的，照现在这套往下算，和「怎么办」那一页说的一样
      if (hasMoves(c.event)) return onPlan(c, { ...a, ...(one && { line: one }) }, !alike(was, c.event))
      const s = plain(c.event),
        m = Math.round(a.minutes ?? (extMax(s) > 60 ? extMax(s) : 30)),
        base = (await view(c, s)).totals.strandedAll
      const all = await c.run<LineGain[]>({ kind: 'rank', scenario: s, minutes: m }, 'agent-rank'),
        r = all.filter((x) => x.saved >= 10)
      const near = new Set(
        c.model
          .gates(s)
          .flatMap((x) =>
            c.model.packs.networks[s.service].lines
              .filter((l) => l.seq.includes(c.model.stationId(s.service, x.station)))
              .map((l) => l.n),
          ),
      )
      const data = all
        .filter((x) => x.saved >= 1)
        .map((x) => ({
          line: x.line,
          saved: Math.round(x.saved),
          extra_trains: x.trains,
          ...(x.ways && {
            directions: x.ways.map((w) => ({ to: w.text, saved: Math.round(w.saved), extra_trains: w.trains })),
          }),
          ...(x.only != null && { enough: x.ways![x.only].text }),
          serves_venue: near.has(x.line),
        }))
      if (base < 50) return { text: `${setting(c)}。${leftText(base)}，用不着延时。`, data }
      const lead = `${setting(c)}。不做安排约 ${about(base)} 人赶不上。`,
        gain = (l: string) => {
          const x = r.find((y) => y.line === l)
          return x ? `多送约 ${about(x.saved)} 人${x.only != null ? `，${gainNote(x)}` : ''}` : '基本帮不上忙'
        }
      // 只比点到的几条，不改设定
      if (a.lines?.length) {
        const few = [...new Set((a.lines as string[]).map((l) => lineName(c, l)))].sort(
            (x, y) => (r.find((k) => k.line === y)?.saved ?? 0) - (r.find((k) => k.line === x)?.saved ?? 0),
          ),
          win = r.find((x) => x.line === few[0]),
          next = r.find((x) => x.line === few[1])
        return {
          text: `${
            !win
              ? '这几条都不值得去求。'
              : few.length > 1
                ? next && same(win.saved, next.saved)
                  ? '两条差不多。'
                  : `先谈${lineText(win.line)}。`
                : ''
          }各自单独延 ${m} 分钟：${few.map((l) => `${lineText(l)}${gain(l)}`).join('；')}。${win && r[0].line !== win.line ? `全部线路里最管用的是${lineText(r[0].line)}，多送约 ${about(r[0].saved)} 人。` : ''}${lead}这一场的设定没有动。`,
          data: data.filter((x) => few.includes(x.line)),
        }
      }
      // 问的是最不划算的：从没用的说起，最后才说该先延哪条
      if (a.least) {
        const none = c.model.packs.networks[s.service].lines
            .map((l) => l.n)
            .filter((l) => !r.some((x) => x.line === l)),
          by = none.filter((l) => near.has(l)),
          low = [...r].reverse().slice(0, 3)
        return {
          text: `只延一条线 ${m} 分钟，最不划算的是${
            none.length
              ? `这 ${none.length} 条，一条多送不到 10 人：${[...by, ...none.filter((l) => !near.has(l))].slice(0, 6).map(lineText).join('、')}${none.length > 6 ? '等' : ''}`
              : `${low.map((x) => `${lineText(x.line)}（${gain(x.line)}）`).join('、')}`
          }。${none.length && low.length ? `有点用但不多的是${low.map((x) => `${lineText(x.line)}（多送约 ${about(x.saved)} 人）`).join('、')}。` : ''}${r.length ? `最管用的是${lineText(r[0].line)}（${gain(r[0].line)}）。` : ''}${lead}这一场的设定没有动。`,
          data: [...data].reverse(),
        }
      }
      if (one) {
        const k = r.findIndex((x) => x.line === one),
          best = r[0]
        return {
          text: `${k < 0 ? `只延${lineText(one)} ${m} 分钟，基本帮不上忙。` : `只延${lineText(one)} ${m} 分钟，多送约 ${about(r[k].saved)} 人到家，在各条线里排第 ${k + 1}。${r[k].ways ? `${gainNote(r[k])}${other(r[k])}。` : ''}`}${best && best.line !== one ? `最管用的是${lineText(best.line)}，多送约 ${about(best.saved)} 人。` : k === 0 ? '要延就先延它。' : ''}${setting(c)}，不做安排约 ${about(base)} 人赶不上。`,
          data,
        }
      }
      if (!r.length)
        return {
          text: `${setting(c)}。不做安排约 ${about(base)} 人赶不上，但只延一条线 ${m} 分钟，哪条都帮不上忙。可以试着几条线一起延，或者派接驳车。`,
          data,
        }
      const top1 = r[0],
        far = !near.has(top1.line) && top1.saved >= 100
      let firm = ''
      if (c.thorough) {
        const t = await c.run<Steady>(
          { kind: 'steady', scenario: s, lines: r.slice(0, 4).map((x) => x.line), minutes: m, n: 48 },
          'agent-steady',
        )
        firm = `把假设换 ${t.n} 组重算：不管哪一组都先延${lineText(top1.line)}，${t.lose < 10 ? '和当组最好的选择几乎没有差别' : `平均只比当组最好的选择少送约 ${about(t.lose)} 人`}。`
      }
      return {
        text: `先谈${lineText(top1.line)}：末班延 ${m} 分钟，多送约 ${about(top1.saved)} 人到家${top1.only != null ? `，${gainNote(top1)}` : ''}。${r.length > 1 ? '往下是' : ''}${r
          .slice(1, 4)
          .map((x) => `${lineText(x.line)}（多送约 ${about(x.saved)} 人${x.only != null ? `，${gainNote(x)}` : ''}）`)
          .join(
            '、',
          )}${r.length > 1 ? '。' : ''}${setting(c)}，不做安排约 ${about(base)} 人赶不上，每条都是单独延。${far ? `${lineText(top1.line)}并不经过场馆，说明很多人是在换乘时断掉的。` : ''}${firm}`,
        data,
      }
    },
  },
  {
    name: 'apply_measures',
    title: '试一套对策',
    description: '按指定的对策重新推演：延长哪几条线、加开几列空车、派多少辆接驳车。没写的对策保持原样；要取消就写 0。',
    schema: {
      type: 'object',
      properties: {
        extend: {
          type: 'object',
          description: '线路名到延时分钟，例如 {"5号线": 30}，最多 120；0 是取消',
          additionalProperties: { type: 'number' },
        },
        extend_to: {
          type: 'object',
          description:
            '只延一个方向的线：线路名到那一头的终点站，例如 {"8号线": "瀛海"}，环线写内环或外环；写「双向」是两个方向都延',
          additionalProperties: { type: 'string' },
        },
        extend_until: {
          type: 'object',
          description: '线路名到场馆周边车站的新末班时刻，例如 {"8号线": "24:00"}，只用于经过场馆的线',
          additionalProperties: { type: 'string' },
        },
        special_trains: {
          type: 'number',
          description: '离场馆最近的地铁站，每条线每个方向加开几列空车',
          minimum: 0,
          maximum: 12,
        },
        shuttle_buses: {
          type: 'number',
          description: '接驳车总辆数，49 座大巴，按坐 42 人算',
          minimum: 0,
          maximum: 300,
        },
        avoid_stops: {
          type: 'array',
          items: { type: 'string' },
          description: '接驳车不去的地铁站，例如交管不让停的；去处会重新挑。写空数组是都放开',
        },
        clear: { type: 'boolean', description: '先清掉已有对策' },
        ...EVENT,
      },
    },
    async run(c, a) {
      const was = c.event
      await applyEvent(c, a)
      // 用户自己说的「延到几点」也是对策，一起清；公布过的延时是既有条件，留着
      let s = a.clear ? { ...plain(c.event), notice: orNone(official(c.event)) } : c.event
      // 每条线往哪一头：只写了方向、没写分钟数的，按现在延的算，没延就延半小时
      const to = new Map<string, number | undefined>(),
        timed = Object.keys(a.extend_until ?? {}).map((l) => lineName(c, l))
      for (const [l, x] of Object.entries((a.extend_to ?? {}) as Record<string, string>)) {
        const n = lineName(c, l),
          dir = wayOf(c, n, String(x))
        if (dir === null)
          throw new ArgError(
            `听不出「${x}」是${afterText(n)}的哪个方向。${lineText(n)}有${c.model
              .ways(s.service, n)
              .map((w) => w.text)
              .join('、')}。`,
          )
        to.set(n, dir)
        if (!timed.includes(n)) s = { ...s, ...withLine(s, n, s.extend[n] ?? 30, dir) }
      }
      if (a.extend) {
        for (const [l, m] of Object.entries(a.extend as Record<string, number>)) {
          const n = lineName(c, l)
          if (m > 120) throw new ArgError(`${lineText(n)}最多延 120 分钟，收到的是 ${m}`)
          s = { ...s, ...withLine(s, n, Math.round(m), to.has(n) ? to.get(n) : s.oneWay?.[n]) }
        }
        // 说「取消 8 号线延时」，按公告延的也一起取消
        s = {
          ...s,
          notice: s.notice?.filter(
            (x) =>
              !Object.entries(a.extend as Record<string, number>).some(
                ([l, m]) => m === 0 && lineName(c, l) === x.line,
              ),
          ),
        }
        if (!s.notice?.length) s.notice = undefined
      }
      if (a.extend_until) {
        const P = c.model.packs.networks[s.service]
        let list = s.notice ?? []
        for (const [l, t] of Object.entries(a.extend_until as Record<string, string>)) {
          const n = lineName(c, l),
            until = mustTime('extend_until', String(t)),
            id = P.lines.findIndex((x) => x.n === n),
            at = c.model.gates(s).find((g) => P.lines[id].seq.includes(c.model.stationId(s.service, g.station)))
          if (!at)
            throw new ArgError(
              `${lineText(n)}不经过场馆周边，说不准「延到几点」是哪一站。请说延多少分钟，例如「${lineText(n)}延 30 分钟」。`,
            )
          // 先和平时的末班比：两个方向都不比平时晚，就是没延
          const stop = c.model.stationId(s.service, at.station),
            trips = c.model.baseTrips(s.service)
          const usual = P.lines[id].dirs.flatMap((_, dir) => {
              const x = lastFullTrip(trips, id, dir),
                k = x ? x.stops.indexOf(stop) : -1
              return !x || k < 0 || k === x.stops.length - 1 || (to.get(n) ?? dir) !== dir
                ? []
                : [{ to: P.stations[x.stops[x.stops.length - 1]].n, at: x.dep[k] }]
            }),
            more = usual.filter((x) => x.at < until)
          if (!more.length)
            throw new ArgError(
              `${lineText(n)}在${st(at.station)}平时的末班是${usual.map((x) => `往${placeText(x.to)} ${hm(x.at)}`).join('、')}，${hm(until)} 不比平时晚，等于没延。请说更晚的时刻。`,
            )
          list = [
            ...list.filter((x) => x.line !== n),
            {
              line: n,
              station: at.station,
              until,
              ...(more.length < usual.length || to.get(n) != null ? { to: more[0].to } : {}),
            },
          ]
        }
        s = { ...s, notice: list }
      }
      if (a.special_trains != null) s = { ...s, specials: Math.round(a.special_trains) }
      if (a.shuttle_buses != null) s = { ...s, buses: Math.round(a.shuttle_buses) }
      let avoid = ''
      if (a.avoid_stops) {
        const P = c.model.packs.networks[s.service].stations,
          names = (a.avoid_stops as string[]).map((x) => String(x).replace(/站$/, '')),
          bad = names.filter((x) => !P.some((y) => bareText(y.n) === x))
        if (bad.length) throw new ArgError(`没有认出这几个站：${bad.join('、')}`)
        s = { ...s, skip: orNone(names) }
        avoid = !names.length
          ? '去处都放开了。'
          : s.buses > 0
            ? `接驳车不去${names.join('、')}，去处重新挑过。`
            : `记下了，接驳车不去${names.join('、')}。现在还没派车，说「派 20 辆接驳车」就照这个排。`
      }
      const note = await ready(c, s)
      c.event = s
      const r = await summary(c, was),
        bus = await shuttleText(c)
      if (a.clear) r.text = `对策已清空。${r.text}`
      if (avoid) r.text = `${avoid}${r.text}`
      if (bus.text) {
        r.text += `\n${bus.text}${note}`
        ;(r.data as any).shuttles = bus.data
      }
      return r
    },
  },
  {
    name: 'recommend',
    title: '配一套方案',
    description:
      '给一个目标（最多允许多少人赶不上，或占坐地铁人数的比例）和限制条件，自动配出对策，并说明每一步能减少多少人。接了高德的，按当前路况把接驳车走一遍，有班次赶不上末班就给出换去处的排法和人数。',
    schema: {
      type: 'object',
      properties: {
        max_stranded: { type: 'number', description: '最多允许多少人赶不上', minimum: 0, maximum: 200000 },
        max_share: { type: 'number', description: '或者占坐地铁人数的比例，0 到 1，默认 0.05', minimum: 0, maximum: 1 },
        allow_metro: { type: 'boolean', description: '能不能请地铁延时、加开。用户明说不行才写 false，没说就不填' },
        allow_buses: {
          type: 'boolean',
          description:
            '能不能派接驳车。用户明说不行才写 false，没说就不填；和 allow_metro 都写 false 时，只回答最晚几点散场能达到目标',
        },
        max_buses: {
          type: 'number',
          description: '最多多少辆接驳车；先配早散和这些车，不够才请地铁延时',
          minimum: 0,
          maximum: 300,
        },
        allow_early: {
          type: 'boolean',
          description: '能不能请主办方提前散场。用户明说不行才写 false，照原定时刻配；没说就不填',
        },
        no_extend: {
          type: 'array',
          items: { type: 'string' },
          description: '不能延时的线路，例如 ["8号线"]；方案会避开它们',
        },
        ...EVENT,
      },
    },
    async run(c, a) {
      await applyEvent(c, a)
      const bare = plain(c.event),
        b = await view(c, bare),
        base = b.totals.strandedAll
      const target = Math.round(a.max_stranded ?? b.totals.demand * (a.max_share ?? 0.05)),
        buses = a.allow_buses !== false && a.max_buses !== 0
      if (a.allow_metro === false && !buses)
        return onlyEnd(c, bare, base, target, a.max_stranded == null ? (a.max_share ?? 0.05) : undefined)
      if (base <= target) {
        const had = measures(c, c.event).length > 0
        c.event = { ...bare, rev: c.event.rev }
        return {
          text: `${setting(c)}。不做安排也只有约 ${about(base)} 人赶不上，已经在${a.max_stranded != null ? ` ${about(target)} 人` : ''}目标以内，不用派车，也不用延时。${had ? '原来填的对策已清掉，说「撤销」可以恢复。' : ''}`,
          data: { target, base: Math.round(base), final: Math.round(base), reached: true, steps: [], event: brief(c) },
        }
      }
      const shut = await shutNote(c, bare, base)
      if (buses) await ready(c, bare, true)
      const no = [...new Set(((a.no_extend ?? []) as string[]).map((l) => lineName(c, l)))]
      const goal = `${setting(c)}。目标是不超过 ${about(target)} 人${a.max_stranded == null ? `（坐地铁的人的 ${Math.round((a.max_share ?? 0.05) * 1000) / 10}%）` : ''}，不做安排是约 ${about(base)} 人。${shut}`
      // 没说什么不能动的，和网页「怎么办」给同样的几档：只靠自己，只求一件事，能求的都求
      if (a.allow_metro !== false && buses && a.max_buses == null && !no.length && a.allow_early !== false)
        return await byTiers(c, bare, target, goal, a.max_stranded != null || a.max_share != null)
      // 只说了没钱派车：先给自己能定、也不花钱的早散，够用就停，不替他去求地铁。说了不能早散、只要延时的，才往下配
      if (!buses && !no.length && a.allow_early !== false)
        for (let early = 10; early <= FREE_EARLY && bare.end - early >= SOONEST; early += 10) {
          const s = { ...bare, ...endEarly(bare, early), rev: c.event.rev },
            left = (await view(c, s)).totals.strandedAll
          if (left > target && !same(left, target)) continue
          c.event = s
          c.seen = true
          return {
            text: `早 ${early} 分钟、${hm(s.end)} 散，不花包车钱，赶不上的人从约 ${about(base)} 降到约 ${about(left)}，达到目标。\n${goal}提前开演要改票面，删返场要艺人点头，这两样主办方自己能谈。散场时刻也动不了的话，再去求地铁延时：说「没钱派车，也不能早散」，就按这个配。`,
            data: {
              target,
              base: Math.round(base),
              final: Math.round(left),
              reached: true,
              steps: [{ measure: `早 ${early} 分钟散`, stranded_after: Math.round(left) }],
              event: brief(c),
            },
          }
        }
      const limits: Limits = {
        ...(no.length ? { noLines: no } : {}),
        metro: a.allow_metro !== false,
        specials: a.allow_metro !== false,
        buses,
        ...(a.max_buses != null ? { maxBuses: Math.round(a.max_buses) } : {}),
      }
      const plan = (x: Partial<Limits> = {}) =>
        c.run<Advice | null>(
          { kind: 'recommend', scenario: bare, target, limits: { ...limits, ...x } },
          'agent-recommend',
        )
      // 只说了车有限，没说不能早散的：先试自己能定的早散 10 分钟、20 分钟，都不够才去求地铁
      let r: Advice | null = null
      if (buses && a.max_buses != null && a.allow_early !== false)
        for (const early of [10, 20]) {
          if (r?.reached || bare.end - early < SOONEST) break
          r = await plan({ metro: false, specials: false, early })
        }
      if (!r?.reached) r = await plan()
      if (!r) throw new Error('这次推演被新的任务打断了，再问一次。')
      const s = { ...r.scenario, rev: c.event.rev },
        note = await ready(c, s)
      c.event = s
      const final = (await view(c, s)).totals.strandedAll,
        moved = !same(final, r.final),
        ok = final <= target || same(final, target),
        bus = await shuttleText(c)
      const each = (x: Advice['steps'][number]) =>
          x.trains ? `（多开 ${x.trains} 列，每列多送约 ${about(x.saved / x.trains)} 人）` : '',
        n = r.steps.length
      // 步数多时先说合起来是什么，再挑最管用的三步说
      const steps =
        n > 3
          ? `${measures(c, s).join('，')}，合起来降到约 ${about(r.final)} 人。最管用的三步：${[...r.steps]
              .sort((x, y) => y.saved - x.saved)
              .slice(0, 3)
              .map((x) => `${x.label}，少约 ${about(x.saved)} 人${each(x)}`)
              .join('；')}`
          : r.steps.map((x) => `${x.label}${each(x)}，降到约 ${about(x.stranded)} 人`).join('；')
      let firm = ''
      if (c.thorough && ok) {
        const xs = await c.run<Draw[]>({ kind: 'spread', scenario: s, n: 48 }, 'agent-spread')
        firm = `换 ${xs.length} 组假设重算，有 ${xs.filter((x) => x.stranded <= target).length} 组能压到目标以内。`
      }
      c.seen = true
      // 先给结果：剩多少人、花多少钱、车开去哪；目标和每一步排在后面
      const head = n
        ? `赶不上的人从约 ${about(base)} 降到约 ${about(final)}${ok ? '' : `，压不到 ${about(target)} 人的目标`}${s.buses ? `，包车约 ${yuan(s.buses)}` : ''}${bus.data ? `，车开往${bus.data.map((x) => x.to).join('、')}` : ''}。\n`
        : ''
      return {
        text: `${head}${goal}${
          no.length
            ? `${
                no.length > 5
                  ? `只考虑延${c.model.packs.networks[c.event.service].lines
                      .map((l) => l.n)
                      .filter((l) => !no.includes(l))
                      .map(lineText)
                      .join('、')}`
                  : `${no.map(lineText).join('、')}不延`
              }。`
            : ''
        }${n ? `建议：${steps}。${s.buses ? `包车约 ${yuan(s.buses)}。` : ''}` : '在这些限制下，没有找到管用的办法。'}${moved ? `按查到的行车时间再算一遍，是约 ${about(final)} 人。` : ''}${ok ? '达到目标。' : shortSay(s, final - target, a, no.length > 0)}${firm}${a.allow_early === false ? '' : r.endOnly != null ? `只靠提前散场的话，要在 ${hm(r.endOnly)} 前结束。` : '只靠提前散场，提前两小时也做不到。'}${bus.text}${bus.text ? note : ''}`,
        data: {
          target,
          base: Math.round(base),
          final: Math.round(final),
          reached: ok,
          steps: r.steps.map((x) => ({
            measure: x.label,
            stranded_after: Math.round(x.stranded),
            ...(x.trains ? { extra_trains: x.trains } : {}),
          })),
          end_only: r.endOnly == null ? null : hm(r.endOnly),
          ...(bus.data ? { shuttles: bus.data } : {}),
          event: brief(c),
        },
      }
    },
  },
  {
    name: 'announcement',
    title: '写一条广播',
    description:
      '写一条散场时用的现场播报；kind 写 sms 时，给开演前群发给观众的短信。播报说去哪个站，赶不赶得上，赶不上去哪。可以指定片区或线路；不指定时给散场后循环念的那几句。为免人群奔跑，不催时间；个人问「几点要走」用 last_exit。',
    schema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: '地铁线名、站名或小区；不写就是给全场的那几句' },
        kind: {
          type: 'string',
          enum: ['broadcast', 'sms'],
          description: '默认 broadcast 现场播报；sms 是提前发给观众的短信',
        },
        ...EVENT,
      },
    },
    async run(c, a) {
      await applyEvent(c, a)
      const v = await view(c, c.event)
      if (!a.to && a.kind === 'sms') {
        const sms = runsheet(c.model, await view(c, plain(c.event)), v).sms
        return {
          text: sms
            ? `${sms}\n这一条开演前发给全场观众，协调会单里也有。安排变了要重发。`
            : `${setting(c)}。这一场散场后各条线都还有车，不用提前发提醒。`,
          data: { sms },
        }
      }
      if (!a.to) {
        const first = runsheet(c.model, await view(c, plain(c.event)), v).rows.find((x) => x.say),
          say = first?.say ?? [`今晚地铁时间充足，请按引导到车站进站。${CALM}`]
        return {
          text: `${say.join('\n')}\n散场后循环念这几句，念完停 10 秒。站名清单不念，放大屏；几点换词、大屏写什么，都在协调会单里。要单独写给一部分人，可以说「给昌平线写一条广播」「给回龙观写一条广播」。`,
          data: { announcements: say, screen: (first?.board ?? []).map(({ head, text }) => ({ head, text })) },
        }
      }
      const line = /线|T1/.test(a.to) ? lineName(c, a.to, true) : null,
        hit = line ? sayFor(c.model, v, line) : null
      if (hit) return { text: hit.text, data: { line, people: Math.round(hit.people), state: hit.state } }
      if (line)
        return {
          text: `${setting(c)}。估计没有多少观众最后一段坐${lineText(line)}回家，不用单独给这条线写。可以换一条线，或说出具体片区。`,
        }
      const p = await locate(c, a.to)
      return { text: `${NOTE(p)}${NOTE(p) ? '\n' : ''}${areaSay(c, v, p)}`, station: p.station }
    },
  },
  {
    name: 'runsheet',
    title: '出一份协调会单',
    description:
      '把当前设定和对策写成散场交通协调会单（纯文本）。最前面是一页协调会单：谁拍什么板、当晚几点做什么、接驳车、晚散各剩多少人、人和钱；后面是全本：播报词和大屏、方向牌、接驳车班次、各站预计进站、还要另外安排的人。只要其中一页，或者只给一个岗位看，用 page。',
    schema: {
      type: 'object',
      properties: {
        page: { type: 'string', enum: [...PAGES], description: '只要这一页：协调会单，或一个岗位的那一页。不写给全本' },
        ...EVENT,
      },
    },
    async run(c, a) {
      await applyEvent(c, a)
      await ready(c, c.event)
      const s = c.event,
        b = await view(c, plain(s)),
        v = measures(c, s).length > 0 ? await view(c, s) : b
      const late = await c.run<Late[]>({ kind: 'late', scenario: s }, 'agent-late'),
        risks = await c.run<Risks>({ kind: 'risks', scenario: s }, 'agent-risks')
      const r = runsheet(c.model, b, v, { late, ...risks })
      return { text: a.page ? pageText(r, a.page, waysOf(c.model, s, readyOf(s)?.moves)) : asText(r) }
    },
  },
  {
    name: 'driver_map',
    title: '给司机发高德导航',
    description:
      '把当前方案里的接驳线路变成司机能直接导航的高德链接，每个方向一条，不用 Key。接入高德后，再请高德 MCP 把全部线路做成一张专属地图。要先派接驳车。',
    schema: { type: 'object', properties: {} },
    async run(c) {
      await ready(c, c.event)
      const v = await view(c, c.event)
      if (!(c.event.buses > 0)) throw new Error('现在的方案里没有接驳车，先说要派多少辆，例如「派 20 辆接驳车」。')
      if (!v.shuttle?.stops.length) throw new Error('这场几乎没有人赶不上，接驳车用不上，也就没有路线。')
      // 上客点没定的，和配方案、查行车时间用同一处停车场入口，免得两个答案的起点对不上
      const yard =
          c.event.pickup || !c.rest
            ? null
            : await yardFor(c.rest, c.model.venue(c.event.venue), c.event, () =>
                c.log?.('高德 Web 服务', 'place/around', { venue: c.model.venue(c.event.venue).name, radius: 1500 }),
              ),
        [title, lines] = shuttleLines(c.model, v, yard),
        round = c.rest ? ((await c.detour?.(c.event, c).catch(() => null)) ?? []) : [],
        links = lines.map((l, i) => {
          const d = round.find((x) => x.stop === v.shuttle!.stops[i]?.stop)
          return { to: l.title, url: driveUri(l.stops[0], l.stops[1], d?.via), ...(d?.via && { around: true }) }
        })
      let whole: string | null = null,
        why = ''
      if (c.mcp)
        try {
          whole = await shareMap(c.mcp, title, lines, (what, args) => c.log?.('高德 MCP', what, args))
        } catch (e) {
          why = (e as Error).message
        }
      const from = c.event.pickup
        ? ''
        : yard
          ? `上客点还没和场地方敲定，链接暂按「${yard.name}」入口起步。定下来了，说一句「上客点定在某某停车场」就从那里起。`
          : '上客点还没定，链接先从场馆中心点起。说一句「上客点定在某某停车场」就从那里起。'
      return {
        text: `${whole ? `全部线路在一张高德专属地图里，用手机上的高德地图打开：${whole}\n` : why ? `专属地图没做成（${why}），先用逐条的导航链接。\n` : ''}${links.map((l) => `${l.to}：${l.url}`).join('\n')}\n${
          links.some((l) => l.around)
            ? `${links
                .filter((l) => l.around)
                .map((l) => l.to.split('，')[0])
                .join('、')}：平时的路要从散场人流里穿过去，链接里已经加了一个绕行点，从上客点出发时再点开。`
            : ''
        }${from}高德按小客车算路，大巴的限高、限行和停靠要由车队核对。`,
        data: { links, map: whole },
      }
    },
  },
  {
    name: 'find_pickup',
    title: '找接驳车上客点',
    description:
      '请高德查场馆周边 1.5 公里内能当接驳上客点的停车场。不按远近排：高德写明是地面的排前面，没写的排后面，酒店、公寓、餐馆自己的又往后放；每个都带步行时间。写了 choose 就把上客点定下来，后面的派车、行车时间、司机导航和协调会单都从那里起步。没接高德时给一个高德网页的链接。',
    schema: {
      type: 'object',
      properties: {
        choose: { type: 'string', description: '把上客点定在哪：上面列出的停车场名，或者地址；写空字符串是不定了' },
        ...EVENT,
      },
    },
    async run(c, a) {
      await applyEvent(c, a)
      if (a.choose != null) return choosePickup(c, String(a.choose).trim())
      const s = c.event,
        v = c.model.venue(s.venue),
        now = s.pickup
          ? `现在的上客点是${s.pickup.name}，从场馆走约 ${s.pickup.walk} 分钟。`
          : '上客点还没定，方案里的行车时间先从场馆正中间按距离估。'
      if (!c.rest)
        return {
          text: openIt(
            c,
            `${now}周边能停车的地方，点开就能看：`,
            [
              [
                `${v.name}周边的停车场`,
                searchUri(`${v.auto ? v.name.replace(/附近$/, '') : bareText(v.full)} 停车场`, v),
              ],
            ],
            '能不能停大巴、当晚能不能用，要和场地方确认。',
          ),
        }
      const near = await lotsOf(c.rest, v, s, () =>
          c.log?.('高德 Web 服务', 'place/around', { venue: v.name, radius: 1500 }),
        ),
        xs = near.list.slice(0, 5),
        yard = s.pickup ? null : yardOf(near)
      if (!xs.length) return { text: `${now}高德在${v.name}周边 1.5 公里内没有找到合适的停车场。` }
      return {
        text: `${now}${yard ? `查高德的行车时间时，先从「${yard.name}」入口算。` : ''}${v.name}周边 1.5 公里内，高德列出的停车场，地面的排在前面：${xs.map((x) => `${x.name}（走约 ${x.walk} 分钟）`).join('、')}。能不能停大巴、当晚能不能用，要和场地方确认。${s.pickup ? '' : `定下来就说「上客点定在${xs[0].name}」。`}`,
        data: xs.map((x) => ({ name: x.name, walk_min: x.walk, kind: x.parking || '高德没写', location: x.at })),
      }
    },
  },
  {
    name: 'drive_time',
    title: '查开车多久',
    description:
      '请高德按此刻路况查从上客点开车到某地要多久。上客点还没定时，从场馆边上的地面停车场入口起步，和 recommend 的高德复核用同一处。没接高德时给一个高德网页的链接。',
    schema: {
      type: 'object',
      properties: {
        place: { type: 'string', description: '小区、地址或地铁站名' },
        from: {
          type: 'string',
          description: '从哪里起步：停车场名或地址，例如 find_pickup 列出的停车场；不写就按上面说的',
        },
        ...EVENT,
      },
      required: ['place'],
    },
    async run(c, a) {
      await applyEvent(c, a)
      const p = await locate(c, a.place),
        s = c.event,
        v = c.model.venue(s.venue),
        home = c.model.packs.networks[s.service].stations[p.station]
      if (!c.rest)
        return {
          text: openIt(
            c,
            `${NOTE(p)}开车要多久看当时的路况。点开就能看，按点开那一刻算：`,
            [[`从${s.pickup?.name ?? v.name}开车到${p.place}`, driveUri(...ends(c, p))]],
            a.from ? `没接高德认不出「${a.from}」，链接从${s.pickup?.name ?? '场馆'}出发，点开以后可以改。` : '',
          ),
          station: p.station,
        }
      const { at: from, why } = await startFrom(c, s, a.from)
      c.log?.('高德 Web 服务', 'direction/driving', { from: from.name, to: p.place })
      const r = await c.rest.drive([from.lng, from.lat], p.at ?? [home.x!, home.y!])
      return {
        text: `${p.note ?? ''}从${from.name}开车到${p.place}约 ${Math.round(r.minutes)} 分钟，${r.km.toFixed(1)} 公里。${why}这是高德按此刻路况、小客车算的，散场时会不一样，大巴也更慢。`,
        station: p.station,
        data: { from: from.name, minutes: Math.round(r.minutes), km: Number(r.km.toFixed(1)) },
      }
    },
  },
  {
    name: 'weather',
    title: '查散场那天的天气',
    description: '请高德查北京的天气预报，一般只有今天起四天。要接入高德。',
    schema: { type: 'object', properties: { date: EVENT.date } },
    async run(c, a) {
      const day = a.date ? parseDate(a.date) : (c.event.date ?? null),
        rest = c.rest
      if (a.date && !day) throw new ArgError(`看不懂日期「${a.date}」，写成 2026-12-31 这样`)
      if (day && day < today(c))
        return {
          text: `${dayOf(c, { ...c.event, date: day, service: serviceOf(day) })}已经过去了，高德只有今天起几天的预报。下雨可以按走得慢算，问「下雨的话多少人赶不上」；打车难、坐地铁的人变多没有算。`,
          data: { asked: day, forecast: null },
        }
      if (!c.mcp && !rest)
        return {
          text: `这里没接高德，查不到天气预报（${hintOf(c)}就能查）。下雨可以按走得慢算，问「下雨的话多少人赶不上」；打车难、坐地铁的人变多没有算。`,
        }
      let r: any
      if (rest) {
        c.log?.('高德 Web 服务', 'weather/weatherInfo', { city: '北京' })
        r = await rest.weather('110000')
      } else {
        c.log?.('高德 MCP', 'maps_weather', { city: '北京' })
        await c.mcp!.connect()
        r = await c.mcp!.call('maps_weather', { city: '北京' })
      }
      const all: any[] = [r?.forecasts ?? r]
        .flat()
        .flatMap((x: any) => x?.casts ?? x ?? [])
        .filter((x: any) => typeof x?.date === 'string')
      if (!all.length) return { text: '高德这次没有返回北京的天气预报，过一会儿再问。' }
      const say = (x: any) => `${dateText(x.date)}夜间${x.nightweather ?? '未知'}，最低 ${x.nighttemp ?? '？'} 度`,
        hit = day ? all.find((x) => x.date === day) : null
      return {
        text: `${day && !hit ? `${dateText(day)}还不在高德的预报范围里，现在能看到的是：${all.map(say).join('；')}。` : `高德的北京天气预报：${hit ? say(hit) : all.map(say).join('；')}。`}下雨可以按走得慢算，问「下雨的话多少人赶不上」；打车难、坐地铁的人变多没有算。`,
        data: { asked: day, forecast: hit ?? all },
      }
    },
  },
  {
    name: 'after_last_train',
    title: '末班过后怎么回',
    description:
      '地铁末班已过，或者打算待到很晚时，请高德查还能坐的夜班公交和打车费。没接高德时给高德网页的链接。问「几点前要走」用 last_exit。',
    schema: {
      type: 'object',
      properties: {
        place: { type: 'string', description: '小区、地址或地铁站名' },
        leave: { type: 'string', description: '几点走出场馆，例如 23:50；不填按散场后一小时' },
        ...EVENT,
      },
      required: ['place'],
    },
    async run(c, a) {
      await applyEvent(c, a)
      const p = await locate(c, a.place),
        s = c.event,
        v = c.model.venue(s.venue),
        home = c.model.packs.networks[s.service].stations[p.station]
      if (!c.rest)
        return {
          text: openIt(
            c,
            `${NOTE(p)}不坐地铁怎么去${p.place}，点开就能看：`,
            [
              ['夜班公交和普通公交', busUri(...ends(c, p), true)],
              ['打车或开车走的路', driveUri(...ends(c, p))],
            ],
            '高德按点开的那一刻算，不是散场那晚；末班以这里说的为准。',
          ),
          station: p.station,
        }
      const at = a.leave ? mustTime('leave', a.leave) : Math.max(s.end + 60, 23 * 60 + 30),
        { date, note } = dateFor(s, c.today?.() ?? new Date())
      c.log?.('高德 Web 服务', 'direction/transit/integrated', { to: p.place, date, time: hm(at), nightflag: 1 })
      const r = await c.rest.transit([v.lng, v.lat], p.at ?? [home.x!, home.y!], { date, at, night: true }),
        n = nightPlan(r.plans, at)
      // 说了几点出来的，先看那时是不是真没地铁了
      const last = a.leave ? lastOf(c.model, await view(c, s), p.station).at : -1
      return {
        text: `${p.note ?? ''}${last >= at ? `${hm(at)} 出来其实还有地铁，去${p.name}最晚 ${hm(last)} 走出场馆。` : ''}${note ? `${note}。` : ''}${hm(at)} 从${v.name}去${p.place}：${n ? `高德给的走法是${n.legs.map((l) => `${l.from}上${shortLine(l.line)}`).join('，再')}，全程约 ${Math.round(n.minutes)} 分钟。发车间隔大，出发前再在高德地图里看一眼。` : '高德没有给出还走得成的公交方案。'}${r.taxiYuan > 0 ? `打车约 ${Math.round(r.taxiYuan)} 元。` : ''}`,
        station: p.station,
        data: {
          leave: hm(at),
          date,
          plan: n && { lines: n.legs.map((l) => shortLine(l.line)), minutes: Math.round(n.minutes) },
          taxi_yuan: r.taxiYuan > 0 ? r.taxiYuan : null,
        },
      }
    },
  },
  {
    name: 'check_with_amap',
    title: '请高德核对末班',
    description:
      '用高德公交路径规划查同一个目的地，按它给出的上车站末班时间倒推最晚几点要进站，和推演引擎的结果对照。没接高德时只给我们算的时刻和一个高德网页的链接。',
    schema: {
      type: 'object',
      properties: { place: { type: 'string', description: '小区、地址或地铁站名' }, ...EVENT },
      required: ['place'],
    },
    async run(c, a) {
      await applyEvent(c, a)
      const p = await locate(c, a.place),
        s = plain(c.event),
        v = await view(c, s),
        now = c.today?.() ?? new Date(),
        { date, note } = dateFor(s, now)
      if (v.demand[p.station] <= 0)
        return { text: `${NOTE(p)}${p.name}就在场馆附近，走路就能到，不用核对。`, station: p.station }
      if (!c.rest)
        return {
          text: openIt(
            c,
            `${NOTE(p)}这里没接高德，没法逐班核对。我们按逐班时刻算，${((t) => (t < 0 ? `这个时段坐地铁到不了${p.name}` : `去${p.name}最晚 ${hm(t)} 走出场馆`))(lastOf(c.model, v, p.station).at)}。高德给的走法，点开就能看：`,
            [[`公交地铁去${p.name}`, busUri(...ends(c, p))]],
            '高德按点开的那一刻算，不是散场那晚，末班以这里的为准。',
          ),
          station: p.station,
        }
      c.log?.('高德 Web 服务', 'direction/transit/integrated', { to: p.name, date })
      const r = await verify(c.rest, c.model, s, p.station, v.cliffExit[p.station], date),
        ours = r.ours < 0 ? `早于 ${hm(r.floor)}` : hm(r.ours)
      const lead = `${NOTE(p)}${note ? `${note}。` : ''}`,
        asked = `高德按 ${dayText(date)}查，查询于 ${hm(beijing(now))}。`
      if (r.amap == null)
        return {
          text: `${lead}去${p.name}：${r.note}。我们算出最晚走出场馆的时刻是 ${ours}。${asked}`,
          station: p.station,
        }
      const say = {
        same: '两边对得上',
        earlier: `高德早 ${Math.round(r.ours - r.amap)} 分钟，稳妥起见信早的那个`,
        later:
          r.ours < 0
            ? '高德更晚，稳妥起见信早的那个'
            : `高德晚 ${Math.round(r.amap - r.ours)} 分钟，稳妥起见信早的那个`,
        none: '',
      }[verdictOf(r)]
      return {
        text: `${lead}去${p.name}，${r.via ? `最晚几点从${st(r.via)}进站` : '最晚几点走出场馆'}：我们按逐班时刻算是 ${ours}，按高德给的各段末班倒推是 ${hm(r.amap)}，${say}。${oddSay(r)}${r.told != null ? `按公告延时后是 ${hm(r.told)}，${r.heard ? '高德也收到了这份公告，写在提示里，末班那一格仍是平常的' : '高德的末班仍是平常的'}。` : ''}高德的走法：${r.plan!.legs.map((l) => `${l.from}上${shortLine(l.line)}${l.lastAt ? `（末班 ${hm(l.lastAt)}）` : ''}到${l.to}`).join('，')}。${r.notices.map((n) => `高德提示：${n.text}。`).join('')}${r.taxi > 0 ? `打车约 ${Math.round(r.taxi)} 元。` : ''}${asked}`,
        station: p.station,
        data: {
          via: r.via,
          date,
          ours: r.ours < 0 ? null : hm(r.ours),
          amap: hm(r.amap),
          with_announced: r.told == null ? null : hm(r.told),
          verdict: verdictOf(r),
          taxi_yuan: r.taxi > 0 ? r.taxi : null,
        },
      }
    },
  },
]
/** 北京时间，自零点起的分钟 */
export const beijing = (d: Date): number => {
  const x = new Date(d.getTime() + 8 * 3600e3)
  return x.getUTCHours() * 60 + x.getUTCMinutes()
}

/** 走得慢的人要再早几分钟；不用说时是空 */
export function slowText(c: Ctx): string {
  const [a, b] = slowExtra(c.model, c.event)
  return b < 0.5 ? '' : `走得慢的话，再早 ${a === b ? a : `${Math.max(1, a)} 到 ${b}`} 分钟出来`
}
/** t 时走出场馆，还能先坐到离家最近的哪一站，差几公里；8 公里内、又比从场馆直接回近得多的才算 */
function nearest(c: Ctx, s: Scenario, d: number, t: number): { station: number; km: number } | null {
  const net = c.model.network(s),
    n = net.nStations,
    km = c.model.stationKm(s.service),
    ws = makeWorkspace(net),
    acc = c.model.access(s),
    from = Math.min(...acc.map((a) => km[a.station * n + d]))
  let best = -1,
    low = Math.min(8, from * 0.6)
  for (const a of acc) {
    const r = scanFrom(net, [{ station: a.station, at: t + a.walk }], ws).arrive
    for (let e = 0; e < n; e++)
      if (r[e] < NEVER && km[e * n + d] < low) {
        low = km[e * n + d]
        best = e
      }
  }
  return best < 0 ? null : { station: best, km: low }
}

/** 去某地最晚几点走出场馆。说了几点出来，第一句先说来不来得及 */
async function exitOf(c: Ctx, p: Spot, leave: number | null): Promise<ToolResult> {
  const s = c.event,
    d = p.station,
    v = await view(c, s),
    P = c.model.packs.networks[s.service],
    n = (i: number) => placeText(P.stations[i].n),
    venue = c.model.venue(s.venue).name,
    home = st(p.name)
  /** 用的是哪个站，写在最前面，免得当成从小区门口算的 */
  const from =
    p.km > 0
      ? `${p.note ?? ''}「${p.place}」按最近的${home}算，直线约 ${p.km.toFixed(1)} 公里，下车后这段路没算。`
      : (p.note ?? '')
  if (v.demand[d] <= 0) return { text: `${from}${home}就在${venue}附近，走路就能到，不受末班车影响。`, station: d }
  const own = lastOf(c.model, v, d),
    told0 = own.strict >= 0 ? await c.earlier?.(d, v, c) : null,
    amap = typeof told0 === 'number' ? told0 : null,
    y = amap == null ? own : heed(own, amap),
    /** 高德给的末班更早的，照早的走，这一场别处写的也是这个时刻 */
    x = y === own ? own : { ...y, plan: (y.at !== own.at && y.at >= 0 && c.model.journey(s, d, y.at)) || own.plan },
    who = `${dayOf(c, s)}，${venue} ${hm(s.end)} 散场`,
    spare = x.at - s.end,
    far = (k: number) => k.toFixed(k < 10 ? 1 : 0)
  const by = (j: Journey) => (j.lastKm > 1.2 ? '骑车或打车' : '步行')
  const how = (j: Journey | null) =>
    j
      ? [
          `走 ${j.walk} 分钟到${st(n(j.station))}`,
          ...j.legs.map(
            (l) =>
              `${hm(l.dep)} 在${bareText(P.stations[l.from].n)}上${lineText(P.lines[l.line].n)}，${hm(l.arr)} 到${bareText(P.stations[l.to].n)}`,
          ),
          ...(j.off !== d ? [`${by(j)} ${j.lastKm.toFixed(1)} 公里到${p.name}一带`] : []),
        ].join('；')
      : ''
  const queue =
    x.sure < 0
      ? x.at < s.end
        ? ''
        : '算上排队，散场后马上走也有人赶不上。'
      : x.sure < x.at
        ? x.sure > s.end
          ? `算上排队，${hm(x.sure)} 前出来才稳妥。`
          : '算上排队，散场就得马上走，一分钟余量都没有。'
        : ''
  const miss =
    v.stranded[d] >= 1
      ? `这个片区预计约 ${about(v.stranded[d])} 人赶不上${v.bus[d] >= 1 ? `，另有约 ${about(v.bus[d])} 人坐接驳车` : ''}。`
      : v.bus[d] >= 1
        ? `约 ${about(v.bus[d])} 人坐接驳车。`
        : ''
  // 极限那一班只到附近某站，剩下的路自己走；想坐到底的，时刻要早一些
  const near = x.plan && x.plan.off !== d ? `，坐到${st(n(x.plan.off))}再${by(x.plan)}` : '',
    whole = near && x.strict >= s.end ? `想坐到${home}，要在 ${hm(x.strict)} 前走` : '',
    part = near + (whole && `；${whole}`),
    /** 说了几点出来：离最晚那一刻还有几分钟。最晚那条只坐到附近的，说清坐到本站还剩几分钟 */
    left =
      leave == null
        ? ''
        : `还有 ${x.at - leave} 分钟余量${near && x.strict < x.at ? `（只坐到附近；${x.strict < leave ? `坐到${home}已经来不及` : `坐到${home}只剩 ${x.strict - leave} 分钟`}）` : ''}`
  let text: string,
    ok: 'yes' | 'maybe' | 'no' | null = null
  if (leave != null) {
    const late = leave > x.at,
      j = late ? null : c.model.journey(s, d, leave, x.ride != null),
      hub = late && x.ride == null ? nearest(c, s, d, leave) : null
    ok = late ? 'no' : v.stranded[d] >= 1 && leave >= s.end && leave > x.sure ? 'maybe' : 'yes'
    if (late && x.ride != null)
      text = `${hm(leave)} 从${venue}出来，已经坐不到${home}。离场馆直线约 ${far(x.ride)} 公里，骑车或打车就能到。${x.at >= s.end ? `想坐地铁，要在 ${hm(x.at)} 前走出场馆。` : ''}`
    else if (late)
      text = `来不及了。${x.at < 0 ? `这个时段从${venue}坐地铁已经到不了${p.name}` : `从${venue}去${p.name}，最晚 ${hm(x.at)} 就要走出场馆，${hm(leave)} 出来已经没有地铁`}，请约车。${hub ? `也可以先坐到${st(n(hub.station))}，离${p.name}直线约 ${hub.km.toFixed(1)} 公里，再打车。` : ''}`
    else if (ok === 'maybe')
      text = `时刻表上来得及，但车站要排队，不一定赶得上。从${venue}去${p.name}，最晚 ${hm(x.at)} 走出场馆，${hm(leave)} 出来${left}。${queue}这样坐：${how(j)}。`
    else if (j && j.off !== d)
      text = `坐不到${home}了，还能坐到${st(n(j.off))}，再${by(j)} ${j.lastKm.toFixed(1)} 公里。${hm(leave)} 从${venue}出来，这样坐：${how(j)}。${x.strict >= 0 ? `想坐到${home}，要在 ${hm(x.strict)} 前走。` : ''}`
    else
      text = `来得及，${left}，出场直接去${j ? st(n(j.station)) : '车站'}。${hm(leave)} 从${venue}出来，这样坐：${how(j)}。去${p.name}最晚 ${hm(x.at)} 走出场馆${part}。`
  } else if (x.ride != null)
    text =
      x.at < s.end
        ? `${who}后已经坐不到${home}，离场馆直线约 ${far(x.ride)} 公里，骑车或打车就能到。`
        : `${who}，去${p.name}坐地铁最晚 ${hm(x.at)} 走出场馆。再晚就从场馆骑车或打车，直线约 ${far(x.ride)} 公里，不赶末班。${queue}坐地铁这样走：${how(x.plan)}。`
  else if (x.at < 0) text = `${who}。这个时段坐地铁已经到不了${p.name}，请提前约好车。`
  else if (spare < 0)
    text = `${who}后，已经没有地铁能到${p.name}：最晚 ${hm(x.at)} 就要走出场馆，比散场早 ${-spare} 分钟。请提前约好车。提前走的话，最后一种坐法：${how(x.plan)}。${miss}`
  // 观众只扫一眼：先说算上排队的时刻，和片区卡、表格一个次序
  else if (x.sure >= s.end && x.sure < x.at)
    text = `${who}，去${p.name}，${x.sure > s.end ? `${hm(x.sure)} 前出来才稳妥` : '散场就得马上走，一分钟余量都没有'}。${hm(x.sure)} 到 ${hm(x.at)} 之间出来，要看排队，不一定赶得上。\n最晚 ${hm(x.at)} 走出场馆${near}，这样坐：${how(x.plan)}。${whole && `${whole}。`}${miss}`
  else
    text = `${who}，去${p.name}最晚 ${hm(x.at)} 走出场馆${part || (spare > 0 && spare <= 60 ? `，也就是散场后 ${spare} 分钟内` : '')}。${queue || (v.stranded[d] < 1 ? '按这场的人流，这里的人都能赶上。' : '')}最后一种坐法：${how(x.plan)}。${miss}`
  if (x !== own) {
    // 高德改了答案的，紧跟在时刻后面说，不留到最后
    const why = `这是照高德的末班倒推的，比我们按逐班时刻表算的 ${hm(own.strict)} 早 ${own.strict - x.strict} 分钟，稳妥起见信早的那个。`,
      cut = text.indexOf('。', text.indexOf(hm(x.at))) + 1
    text = cut > 0 ? text.slice(0, cut) + why + text.slice(cut) : text + why
  } else if (typeof told0 === 'string') text += told0
  // 时刻是靠还没谈成的延时、加开撑起来的，要说明白，并给出没有它们时的时刻
  const pub = official(s),
    plan = [...measures(c, { ...s, buses: 0 }), ...told({ notice: (s.notice ?? []).filter((y) => !pub.includes(y)) })]
  if (plan.length && x.at >= 0) {
    const b = lastOf(c.model, await view(c, { ...plain(s), notice: orNone(pub) }), d).at
    // 两头都按时刻表比，免得把高德早的那几分钟算到延时头上
    if (b !== own.at)
      text += `${x === own ? '' : '按时刻表算的 '}${hm(own.at)} 是按${plan.join('，')}算的；没有这些，${b < 0 ? '坐地铁到不了' : `最晚是 ${hm(b)}${b < s.end ? '，比散场还早' : ''}`}。`
  }
  // 算上排队的时刻早一些，就从那个时刻往前让；没有余量的，只能散场前先走
  const limit = x.sure >= 0 ? Math.min(x.sure, x.at) : x.at
  if (x.at >= s.end && ok !== 'no')
    text += `没算安检和下站台，${limit - 5 >= s.end ? '请再早 5 分钟' : '最好散场前就先走'}。`
  // 说了几点出来的，给那一趟；没说的，给最后一趟
  const way = (leave != null && leave <= x.at && c.model.journey(s, d, leave, x.ride != null)) || x.plan
  return {
    text: from + text,
    station: d,
    data: {
      area: p.name,
      distance_km: Number(p.km.toFixed(2)),
      latest_exit: x.at < 0 ? null : hm(x.at),
      latest_exit_to_the_station: x.strict < 0 ? null : hm(x.strict),
      minutes_after_end: x.at < 0 ? null : spare,
      ...(x !== own && { source: '高德末班倒推', latest_exit_by_timetable: hm(own.strict) }),
      safe_exit_with_queue: x.sure < 0 ? null : hm(x.sure),
      stranded: Math.round(v.stranded[d]),
      ...(x.ride != null ? { ride_or_taxi_km: Number(x.ride.toFixed(1)) } : {}),
      ...(leave != null ? { leave: hm(leave), in_time: ok } : {}),
      journey: way && {
        walk_min: way.walk,
        enter: n(way.station),
        legs: way.legs.map((l) => ({
          line: P.lines[l.line].n,
          from: n(l.from),
          dep: hm(l.dep),
          to: n(l.to),
          arr: hm(l.arr),
        })),
      },
    },
  }
}

export { SONG }
/** 散场后还能听几首返场：先按算上排队的时刻说，再说时刻表上的极限 */
async function songsLeft(c: Ctx, p: Spot): Promise<string> {
  const s = c.event,
    v = await view(c, s)
  if (v.demand[p.station] <= 0) return ''
  const own = lastOf(c.model, v, p.station),
    // 高德的末班更早，首数也照早的数，和后面「最晚几点走」是同一个时刻
    told0 = own.strict >= 0 ? await c.earlier?.(p.station, v, c) : null,
    amap = typeof told0 === 'number' ? told0 : null,
    x = amap == null ? own : heed(own, amap),
    { safe, most, ride } = stayOf(c.model, v, p.station, amap)
  if (ride != null) return `听完返场再走也行：${p.name}离场馆直线约 ${ride.toFixed(1)} 公里，骑车或打车就能到。`
  if (x.at < s.end) return `一首也听不了：${hm(s.end)} 散场时，已经没有地铁能到${p.name}。`
  if (safe > 0)
    return `还能听 ${safe} 首，一首按 ${SONG} 分钟算：${hm(x.sure)} 前走出场馆才稳妥。${most > safe ? `一直听到第 ${most} 首，就要看排队，不一定赶得上。` : ''}\n`
  return `稳妥起见，返场别听了：${x.sure < s.end ? '算上排队，散场后马上走也有人赶不上' : `${hm(x.sure)} 前就要走出场馆，不够一首歌（按 ${SONG} 分钟算）`}。${most > 0 ? `时刻表上最多还能听 ${most} 首，但要看排队，不一定赶得上。` : ''}\n`
}

/** 问答里不用推演工具、拿现成的数就能答的几问。venue 是问的场馆，没说就是现在这个 */
export async function factText(
  c: Ctx,
  what:
    | 'walk'
    | 'hail'
    | 'queue'
    | 'room'
    | 'riders'
    | 'visitors'
    | 'taxi'
    | 'plan'
    | 'cost'
    | 'overtime'
    | 'calm'
    | 'crew'
    | 'clear'
    | 'train'
    | 'diff'
    | 'where'
    | 'setting',
  venue?: string,
  /** 分批放人时多留几分钟 */ hold = 25,
): Promise<string> {
  const s = c.event,
    v = venue ? await findVenue(c, venue) : c.model.venue(s.venue),
    here = v.id === s.venue
  if (what === 'room') {
    const most = v.auto ? v.seats : v.capacity
    return `${most ? `${v.name}坐满约 ${people(most)}${v.auto ? '' : '，人数最多填到这个数'}` : `没有查到${v.name}能坐多少人，人数由你说，最多算到 ${people(roomOf(v))}`}。${here ? `现在按 ${s.attendance.toLocaleString('zh-CN')} 人算。` : ''}`
  }
  if (what === 'crew' || what === 'cost' || what === 'overtime') {
    // 和协调会单上的「人和钱」是同一个算法，两处说的一样
    const r = runsheet(c.model, await view(c, plain(s)), await view(c, s))
    if (what === 'crew') return crewSay(r)
    // 问的是地铁延时要多少钱：先直说没有，再给能估的
    return what === 'cost'
      ? costSay(r)
      : `地铁延时、加开要多少钱，没查到公开的标准，要问地铁公司。能估的是接驳车：${costSay(r).replace(/[^。]*没查到公开的标准，没有算。/, '')}`
  }
  if (what === 'clear') {
    // 分批放人就是把走空的时间拉长，照这个试算一遍，比空讲道理清楚
    const long = Math.min(120, s.clearMin + hold),
      now = (await view(c, s)).totals.strandedAll,
      then = (await view(c, { ...s, clearMin: long })).totals.strandedAll
    return `现在按散场后约 ${s.clearMin} 分钟基本走空算，先快后慢。分批放人、错峰离场，就是把这段时间拉长。拉到 ${long} 分钟试算：约 ${about(then)} 人赶不上，${same(now, then) ? '和现在差不多' : `现在是约 ${about(now)} 人`}。${then > now ? '队伍是短了，但后走的人离末班更近。真要错开，得让末班断得早的方向先走。' : ''}这个时长在「依据」页可以改。`
  }
  if (what === 'train') {
    const P = c.model.packs.networks[s.service],
      near = c.model.gates({ venue: v.id }).map((g) => c.model.stationId(s.service, g.station)),
      caps = P.lines.flatMap((l, i) =>
        near.some((x) => l.seq.includes(x))
          ? [
              `${lineText(l.n)} ${Math.max(...P.trips.filter((t) => t[0] === i).map((t) => t[2])).toLocaleString('zh-CN')} 人`,
            ]
          : [],
      )
    return `按各线的车型算，一列车能装：${caps.join('，')}。车开到${v.name}周边时，按已经占了 ${Math.round(s.baseLoad * 100)}% 的位子算，剩下的才轮到散场的人。`
  }
  if (what === 'walk')
    return `从${v.name}走过去：${c.model
      .access({ ...s, venue: v.id, ...(here ? {} : { walks: undefined, closed: undefined }) })
      .map((x) => `${st(placeText(c.model.packs.networks[s.service].stations[x.station].n))}约 ${x.walk} 分钟`)
      .join('，')}。按每分钟 ${s.pace} 米算，散场时人多，会更慢。`
  if (what === 'visitors')
    return `现在按 ${Math.round(s.visitorShare * 100)}% 是外地观众算，约 ${about(s.attendance * s.visitorShare)} 人，散场后回酒店。比例可以改，例如说「外地观众七成」。`
  if (what === 'setting')
    return `现在按这些条件算：${setting(c)}${told(s).length ? `，${told(s).join('，')}` : ''}。对策：${measures(c, s).join('，') || '没有'}。`
  if (what === 'diff') {
    const was = c.memo?.past.slice(-1)[0]
    if (!was) return `还没有改过设定。现在是${setting(c)}。`
    const say = (x: Scenario) => [setting(c, x), ...measures(c, x), ...told(x)].join('，'),
      a = (await view(c, was)).totals.strandedAll,
      b = (await view(c, s)).totals.strandedAll
    return `改之前是${say(was)}，约 ${about(a)} 人赶不上；现在是${say(s)}，约 ${about(b)} 人赶不上${same(a, b) ? '，差不多' : `，${b > a ? '多' : '少'}了约 ${about(Math.abs(b - a))} 人`}。`
  }
  if (what === 'plan') {
    const xs = [...measures(c, s), ...told(s)]
    return xs.length
      ? `现在的对策：${xs.join('，')}。${(await shuttleText(c)).text}要全部去掉，说「清空对策」。`
      : '现在没有加任何对策，按不做安排算。可以说「派 20 辆接驳车」，或者「配一套方案」。'
  }
  const r = await view(c, s),
    t = r.totals
  if (what === 'where') {
    // 东南西北各占四分之一圈，按住处离场馆的方位分
    const P = c.model.packs.networks[s.service].stations,
      way = [...'东北西南'].map((to) => ({ to, all: 0, miss: 0 }))
    r.demand.forEach((n, d) => {
      if (n <= 0) return
      const turn = Math.atan2(P[d].y! - v.lat, (P[d].x! - v.lng) * Math.cos((v.lat * Math.PI) / 180)) / (Math.PI / 2),
        x = way[(Math.round(turn) + 4) % 4]
      x.all += n
      x.miss += r.stranded[d]
    })
    return `${scene(c)}，约 ${about(t.demand)} 人坐地铁离开。${way
      .sort((a, b) => b.all - a.all)
      .map((x) => `往${x.to}约 ${about(x.all)} 人，${x.miss < 1 ? '都赶得上' : `约 ${about(x.miss)} 人赶不上`}`)
      .join('；')}。去的人最多的片区：${top(r.demand, 8)
      .map((d) => `${names(c, [d])[0]}约 ${about(r.demand[d])} 人`)
      .join('、')}。这是按常住人口和酒店分布估的，不是统计来的。`
  }
  if (what === 'calm') {
    // 「走哪个站不挤」：队伍短的站往往远，两样一起说
    const walk = new Map(c.model.access(s).map((x) => [names(c, [x.station])[0], x.walk])),
      say = (g: (typeof r.gates)[number]) => {
        const n = names(c, [g.station])[0]
        return `${st(n)}（走过去约 ${walk.get(n)} 分钟）${g.peak >= 50 ? `最长约排 ${about(g.peak)} 人` : '几乎不排队'}`
      }
    return `${scene(c)}。按队伍从短到长：${[...r.gates]
      .sort((a, b) => a.peak - b.peak)
      .map(say)
      .join('，')}。去哪个站还要看你回哪里：说出你住哪，就告诉你怎么坐。`
  }
  if (what === 'queue')
    return `${scene(c)}。${r.gates
      .filter((g) => g.people >= 50)
      .sort((a, b) => b.people - a.people)
      .map(
        (g) =>
          `${st(names(c, [g.station])[0])}约 ${about(g.people)} 人进站${g.peak >= 50 ? `，${hm(g.peakAt)} 队伍最长，约 ${about(g.peak)} 人` : ''}`,
      )
      .join(
        '；',
      )}。${t.maxWaitMin >= 1 ? `进站加候车，等得最久的人等了约 ${Math.round(t.maxWaitMin)} 分钟。` : ''}各站放行快慢是假设的，现场可能不同。`
  if (what === 'riders')
    return `${setting(c)}，约 ${about(t.demand)} 人坐地铁离开。这是按 ${Math.round(s.metroShare * 100)}% 的人坐地铁估的，比例可以改，例如说「五成人坐地铁」。`
  const n = t.strandedAll
  return `${what === 'hail' ? '打车要排多久没有算，也没有公开的数。能算的是有多少人要打车。' : n >= 50 && cabsJam(cabsOf(n, c.event)) ? '一个上车点接不完。' : ''}${scene(c)}。${n < 1 ? '所有人都赶得上地铁，没有人非打车不可。' : `约 ${about(n)} 人赶不上回家的地铁，要靠打车或夜班公交。按每辆车坐 2 到 3 人估，要 ${about(n / 3)} 到 ${about(n / 2)} 辆次网约车。${n >= 50 ? `${cabsSay(cabsOf(n, c.event))}。${cabsBasis(cabsOf(n, c.event))}。` : ''}`}本来就打算打车的人没有算在里面。`
}
/** 「有多少人坐 8 号线」：在场馆周边坐上各条线的人 */
export async function linesText(c: Ctx, only: string[]): Promise<string> {
  const P = c.model.packs.networks[c.event.service].lines,
    on = new Map<string, number>()
  for (const x of (await view(c, c.event)).departures) on.set(P[x.line].n, (on.get(P[x.line].n) ?? 0) + x.load)
  const all = [...on].filter(([, n]) => n >= 50).sort((a, b) => b[1] - a[1]),
    none = only.filter((l) => !all.some(([n]) => n === l)).map(lineText)
  return `${scene(c)}。在场馆周边坐上车的：${all.map(([l, n]) => `${lineText(l)}约 ${about(n)} 人`).join('，')}。${none.length ? `${none.join('、')}不经过场馆周边，要换乘才坐得到，没有单独数。` : ''}换乘的人两条线都算了一次。`
}
/** 很多人的末班卡在同一趟车上：是哪一趟，和网页首屏说的是同一趟 */
function tightest(c: Ctx, v: View): { train: string; at: number; walk: number; n: number } | null {
  const k = tight(c.model, v)
  return k && { ...k, train: `${hm(k.dep)} 从${st(k.station)}开出的${afterText(k.line)}往${k.toward}` }
}
/** 「为什么涨得这么快」「怎么会这么多人赶不上」 */
export async function whyText(c: Ctx): Promise<string> {
  const v = await view(c, c.event),
    k = tightest(c, v)
  if (!k) return '各个去向的末班断得有早有晚，散场越往后，断掉的去向越多。'
  return `${scene(c)}，约 ${about(v.totals.strandedAll)} 人赶不上，很多人卡在同一趟末班车上：坐地铁的约 ${about(v.totals.demand)} 人里，约 ${about(k.n)} 人最晚都得坐它，${k.train}。走过去约 ${k.walk} 分钟，过了 ${hm(k.at)} 走出场馆就赶不上了，进站还要排队。散场后约 ${c.event.clearMin} 分钟人才走空，所以散场越往后，错过它的人越多。`
}
/** 「怎么算的」「凭什么说 4,000 人」：四句，数是现算的。头一句先把这个数从哪来说完 */
export async function howText(c: Ctx): Promise<string> {
  const s = c.event,
    v = await view(c, s),
    { demand, strandedAll: n } = v.totals,
    gone = v.tooLate.reduce((a, x) => a + x, 0)
  return [
    n < 1
      ? `把坐地铁的约 ${about(demand)} 人逐分钟送去赶逐班时刻表上的末班，人人都赶得上。`
      : `约 ${about(n)} 人，是把坐地铁的约 ${about(demand)} 人逐分钟送去赶逐班时刻表上的末班，数出来上不了车的人。`,
    `${scene(c)}，按 ${Math.round(s.metroShare * 100)}% 的人坐地铁算。`,
    n < 1
      ? ''
      : `${gone < 1 ? '' : `约 ${about(gone)} 人走出场馆时，回家方向的末班已经赶不上；`}约 ${lessOf(n, gone)} 人本来来得及，走过去、排队进站，排过了末班。`,
    '换散场时刻、延时、接驳车，用同一套办法重算一遍，所以前后的差能直接比。',
    '还没有当晚的进站数可以核对，这是仿真估算；问「准不准」，就把主要假设换成 48 组再算。每一项假设和出处在「依据」页，都能改。',
  ].join('')
}
/** 「这个数算多吗」「严不严重」：换成好掂量的说法 */
export async function scaleText(c: Ctx): Promise<string> {
  const { strandedAll: n, demand } = (await view(c, c.event)).totals
  if (n < 1) return `${scene(c)}，所有人都赶得上地铁。`
  return `${scene(c)}，约 ${about(n)} 人赶不上，占坐地铁的约 ${about(demand)} 人的 ${Math.max(1, Math.round((n / demand) * 100))}%。要把他们都送走，约合 ${Math.ceil(n / BUS_LOAD)} 车大巴，或 ${about(n / 3)} 到 ${about(n / 2)} 辆次网约车。自动配方案时，默认压到 5% 以内。`
}
/** 「现场要盯哪几处」：散场时刻、最长的队、最多人要赶的那趟末班 */
export async function watchText(c: Ctx): Promise<string> {
  const s = c.event,
    v = await view(c, s),
    late = (await view(c, { ...s, end: s.end + 10 })).totals.strandedAll,
    g = [...v.gates].sort((a, b) => b.peak - a.peak)[0],
    k = tightest(c, v)
  return `${scene(c)}。现场先盯这几处。几点散：再晚 10 分钟，赶不上的从约 ${about(v.totals.strandedAll)} 人变成约 ${about(late)} 人。${g && g.peak >= 50 ? `队伍：${st(names(c, [g.station])[0])} ${hm(g.peakAt)} 前后最长，约 ${about(g.peak)} 人。` : ''}${k ? `末班：${k.train}，约 ${about(k.n)} 人最晚都得坐它，${hm(k.at)} 以后走出来的别再往那儿引。` : ''}逐时刻谁做什么，写在协调会单里。`
}
/** 「散场后还有几趟 8 号线」「运力够不够」：场馆周边每条线、每个方向还开几列，多少人要坐，位子够不够 */
export async function trainsText(c: Ctx, only: string[], room: boolean, from = c.event.end): Promise<string> {
  const s = c.event,
    v = await view(c, s),
    { trips, pack } = c.model.network(s),
    load = new Map(v.tripLoad),
    near = new Set(v.gates.map((g) => g.station)),
    by = new Map<
      string,
      { line: string; to: number; n: number; more: number; last: number; load: number; free: number }
    >()
  trips.forEach((x, i) => {
    // 一趟车经过几个场馆站时，数在最后一个站上，和运行图一样
    const at = x.stops.slice(0, -1).reduce((a, y, k) => (near.has(y) ? k : a), -1),
      line = pack.lines[x.line].n,
      id = `${x.line}|${x.dir}`
    if (at < 0 || x.dep[at] < from || (only.length && !only.includes(line))) return
    const to = x.stops[x.stops.length - 1],
      k = by.get(id) ?? { line, to, n: 0, more: 0, last: 0, load: 0, free: 0 }
    by.set(id, {
      line,
      to: x.dep[at] >= k.last ? to : k.to,
      n: k.n + 1,
      more: k.more + (x.rush ? 1 : 0),
      last: Math.max(k.last, x.dep[at]),
      load: k.load + (load.get(i) ?? 0),
      // 加密的车是空着来的，图定的车上原来就有人
      free: k.free + x.cap * (x.empty ? 1 : 1 - s.baseLoad),
    })
  })
  const xs = [...by.values()].sort((a, b) => b.load - a.load),
    name = (x: (typeof xs)[number]) => `${lineText(x.line)}往${names(c, [x.to])[0]}`,
    sum = (f: (x: (typeof xs)[number]) => number) => xs.reduce((a, x) => a + f(x), 0)
  if (!xs.length)
    return only.length
      ? `${hm(from)} 以后，没有${only.map(lineText).join('、')}的车经过${c.model.venue(s.venue).name}周边。`
      : `${hm(from)} 以后，${c.model.venue(s.venue).name}周边没有地铁了。`
  const more = sum((x) => x.more),
    free = sum((x) => x.free),
    k = room && !only.length ? tightest(c, v) : null
  return `${scene(c)}。${hm(from)} 以后，经过场馆周边的车：${xs
    .map((x) => `${name(x)}还有 ${x.n} 列，末班 ${hm(x.last)}${x.load >= 1 ? `，约 ${about(x.load)} 人坐` : ''}`)
    .join('；')}。${
    more
      ? `其中 ${more} 列是散场时加密多开的：${s.rush ? `间隔照北京地铁的公告，公告没写撑到几点，按撑到散场后 ${s.rushMin} 分钟算，是假设` : `每条线每个方向 ${s.usual} 列，是假设`}。`
      : ''
  }${
    room
      ? `车上原有的人按占 ${Math.round(s.baseLoad * 100)}% 算，加起来还能上约 ${about(free)} 人，坐地铁的约 ${about(v.totals.demand)} 人。${free > v.totals.demand * 1.2 && k ? `位子加起来是够的，卡住的是时间：约 ${about(k.n)} 人最晚都得坐 ${k.train}，${hm(k.at)} 以后走出场馆就赶不上了，进站还要排队。` : ''}`
      : ''
  }${only.length ? '' : '在周边换乘的，两条线都算了一次。'}`
}
/** 去那儿的 all 人里多少赶不上。差不多全都赶不上时，不把两个一样的数并排念 */
const lostOf = (all: number, miss: number, lead = '') =>
  miss < 1 ? '都赶得上' : about(miss) === about(all) ? '差不多都赶不上' : `${lead}约 ${about(miss)} 人赶不上`
/** 「多少人往通州走」：说的是区，把区里各站加起来；别的看最近的那个站 */
export async function headedText(c: Ctx, place: string): Promise<string> {
  const area = `${place.replace(/[区站]$/, '')}区`,
    zone = c.model.packs.district ?? {},
    inside = c.model.packs.networks[c.event.service].stations.flatMap((x, i) => (zone[x.n] === area ? [i] : [])),
    p = inside.length ? null : await locate(c, place),
    v = await view(c, c.event),
    sum = (x: Float64Array) => (p ? [p.station] : inside).reduce((a, i) => a + x[i], 0),
    [all, miss, bus] = [sum(v.demand), sum(v.stranded), sum(v.bus)]
  return `${p ? NOTE(p) : ''}${scene(c)}。坐地铁去${p ? `${p.name}一带` : area}的约 ${about(all)} 人，${lostOf(all, miss, '其中')}${bus >= 1 ? `，约 ${about(bus)} 人坐接驳车` : ''}。去哪里的人有多少，是按常住人口和酒店分布估的。`
}
/** 「哪个区赶不上的人最多」：把区里各站加起来排。bad 是按赶不上的人排，不然按去的人排 */
export async function areaText(c: Ctx, bad: boolean): Promise<string> {
  const zone = c.model.packs.district ?? {},
    v = await view(c, c.event),
    by = new Map<string, { all: number; miss: number }>()
  c.model.packs.networks[c.event.service].stations.forEach((x, d) => {
    if (!zone[x.n]) return
    const k = by.get(zone[x.n]) ?? { all: 0, miss: 0 }
    by.set(zone[x.n], { all: k.all + v.demand[d], miss: k.miss + v.stranded[d] })
  })
  const xs = [...by].filter(([, k]) => k.all >= 1).sort(([, a], [, b]) => (bad ? b.miss - a.miss : b.all - a.all))
  const lost = xs.filter(([, k]) => k.miss >= 1),
    part = (k: { all: number; miss: number }) => Math.round((k.miss / k.all) * 100),
    worst = [...lost].sort(([, a], [, b]) => part(b) - part(a))[0]
  return `${scene(c)}。${
    bad
      ? lost.length
        ? `按区算，赶不上的人从多到少，括号里是占去那个区的百分之几：${lost.map(([n, k]) => `${n}约 ${about(k.miss)} 人（${part(k)}%）`).join('，')}。比例最高的是${worst[0]}，去的约 ${about(worst[1].all)} 人，${lostOf(worst[1].all, worst[1].miss, '其中')}。`
        : '去各个区的人都赶得上地铁。'
      : `按区算，去的人从多到少：${xs.map(([n, k]) => `${n}约 ${about(k.all)} 人（${lostOf(k.all, k.miss)}）`).join('，')}。`
  }去哪里的人有多少，是按常住人口和酒店分布估的。`
}
/** 「赶不上的前十个片区」 */
export async function topText(c: Ctx, n: number): Promise<string> {
  const v = await view(c, c.event),
    xs = top(v.stranded, n)
  return `${scene(c)}。${
    xs.length
      ? `约 ${about(v.totals.strandedAll)} 人赶不上，最多的 ${xs.length} 个片区：${xs.map((d) => `${names(c, [d])[0]}约 ${about(v.stranded[d])} 人`).join('、')}，合起来约 ${about(xs.reduce((a, d) => a + v.stranded[d], 0))} 人。`
      : '所有人都赶得上地铁。'
  }`
}
/** 各站口每分钟能进多少人，和「依据」页写的一样 */
export const ratesText = (c: Ctx): string => {
  const P = c.model.packs.networks[c.event.service].stations
  return `安检、闸机和限流合在一起，按每个站口每分钟能进多少人算：${c.model
    .access(c.event)
    .map((a) => `${st(placeText(P[a.station].n))}约 ${gateRate(a.gatePerMin)} 人`)
    .join('，')}。没查到公开的能力数据，是假设，在「依据」页可以改。`
}
/** 「安检慢了一倍」「闸机坏了一半」：放行速度乘 k 试算一遍。只回答，不改设定 */
export async function gateText(c: Ctx, k: number): Promise<string> {
  const s = c.event,
    now = (await view(c, s)).totals.strandedAll,
    then = (await view(c, { ...s, gateFactor: s.gateFactor * k, gateRest: s.gateRest * k })).totals.strandedAll
  return `${ratesText(c)}都按原来的 ${Math.round(k * 100)}% 试算：约 ${about(then)} 人赶不上，${same(now, then) ? '和现在差不多' : `现在是约 ${about(now)} 人`}。`
}
/** 赶末班的人里有几成会走专用通道。是假设，试算用 */
const LANE = 0.8
/** 「给赶末班的人开一条通道有用吗」。只回答，不改设定 */
export async function laneText(c: Ctx): Promise<string> {
  const s = c.event,
    left = async (lane: number) => (await view(c, { ...s, lane })).totals.strandedAll,
    share = s.lane || LANE,
    none = await left(0),
    then = await left(share)
  return `每个站口给赶末班的人留一条通道：照排队就没车的人先进，末班早的在前，最多占一半闸机。按他们里有 ${Math.round(share * 100)}% 会走这条通道试算，约 ${about(then)} 人赶不上，${same(none, then) ? '和不留差不多' : `不留是约 ${about(none)} 人`}。比例是假设。通道口要有人问清去哪条线，还得地铁答应。`
}
/** 「奥体中心站口放开到每分钟 250 人会怎样」「站口放开有用吗」：只把一个站放快，试算一遍。只回答，不改设定。
 *  said 是说到站名的那一小句，没说站名的取放行最慢的站；to 是放到每分钟几人，times 是放到几倍，都没说就照放得最快的站 */
export async function openText(c: Ctx, said: string, way: { to?: number; times?: number }): Promise<string> {
  const s = c.event,
    P = c.model.packs.networks[s.service].stations,
    gates = c.model.access(s).map((a) => ({ name: P[a.station].n, rate: a.gatePerMin })),
    y = gates.find((g) => said.includes(bareText(g.name))) ?? gates.reduce((a, b) => (b.rate < a.rate ? b : a)),
    fast = Math.max(...gates.map((g) => g.rate)),
    to = Math.min(600, Math.round(way.to ?? y.rate * (way.times ?? (fast > y.rate ? fast / y.rate : 2)))),
    name = st(placeText(y.name)),
    now = `${name}口现在按每分钟约 ${gateRate(y.rate)} 人算，安检、闸机和限流合在一起`
  if (to <= y.rate) return `${now}，比每分钟 ${to} 人还快，不用再放。`
  const left = async (x: Partial<Scenario>) => (await view(c, { ...s, ...x })).totals.strandedAll,
    was = await left({}),
    then = await left({ gateTo: { ...s.gateTo, [y.name]: to } })
  return `${now}。放到每分钟 ${to} 人，开闸、免检、多开口都行，试算：约 ${about(then)} 人赶不上，${same(was, then) ? '和现在差不多' : `现在是约 ${about(was)} 人`}。现在这个速度没查到公开的数，是假设；能不能放开，要地铁和公安点头。`
}
/** 「先做哪一样最管用」「比一比三招」：和「怎么办」页那三招同一种算法。只回答，不改设定 */
export async function movesText(c: Ctx): Promise<string> {
  const s = bareOf(c.event),
    // 提前算好的直接用；没有的，换 12 组假设再说求哪条线，和那一页说的一样
    m = readyOf(s)?.moves ?? (await c.run<Moves>({ kind: 'moves', scenario: c.event, n: SOON }, 'agent-moves')),
    way = (x: Line) => c.model.extendName({ ...s, ...x.set }, x.name),
    name = (x: Move) =>
      x.id === 'early'
        ? `早 ${planned(s) - x.set.end!} 分钟散`
        : x.id === 'bus'
          ? `派 ${x.set.buses} 辆接驳车`
          : `${way(m.line!)}延时 ${m.line!.minutes} 分钟`,
    here = setting(c, s)
  if (m.base < FEW)
    return m.base < 20
      ? `${here}，几乎人人都赶得上末班地铁，不用派车，也不用求地铁延时。`
      : `${here}，约 ${about(m.base)} 人赶不上，散在很多方向，凑不满几辆车。不用派接驳车，也不用求地铁延时：散场前把这几个方向最晚几点走打上大屏，剩下的人帮他们约车就行。`
  if (!m.rows.length)
    return `${here}，约 ${about(m.base)} 人赶不上，散在很多方向。早散、派车、给一条线延时都试算过，各做一样都少不到 ${LEAST} 人。不用派接驳车，也不用求地铁延时。`
  const mine = m.rows.filter((x) => x.id !== 'line')
  return `${here}，不做安排约 ${about(m.base)} 人赶不上。只做一样，还剩多少人：${m.rows.map((x) => `${name(x)}，剩约 ${about(x.left)} 人`).join('；')}。${name(m.rows[0])}最管用。${
    mine.length > 1
      ? `早散和派车是主办方自己能定的，两样都做，剩约 ${about(m.own)} 人。${askSay(m, m.ask ? way(m.ask) : '').text}`
      : ''
  }这一场的设定没有动，要做哪样就说，例如「派 ${mine.find((x) => x.id === 'bus')?.set.buses ?? 20} 辆接驳车」。`
}
/** 「散场时地铁加密吗」「加密撑到 23:20 会怎样」：说清哪几条线、多密，再说撑到别的时刻、一列不加各会怎样。只回答，不改设定。
 *  way 是说到的那个时刻：at 几点，after 散场后几分钟，more 比现在多撑几分钟 */
export async function denseText(c: Ctx, way?: { at?: number; after?: number; more?: number }): Promise<string> {
  const s = c.event,
    on = c.model.rushOf(s),
    more = on.reduce((a, x) => a + x.each.reduce((p, q) => p + q, 0), 0),
    said = way && (way.at != null ? way.at - s.end : (way.after ?? s.rushMin + way.more!)),
    to = Math.min(120, Math.max(0, said ?? s.rushMin - 10))
  if (!more) return `${c.model.venue(s.venue).name}没有按加密算：没查到地铁为这里散场加密的公告，照平时的时刻表开。`
  const left = async (x: Partial<Scenario>) => (await view(c, { ...s, ...x })).totals.strandedAll,
    now = await left({}),
    none = await left({ rushMin: 0 })
  return `散场时地铁会加密，已经算进去：${
    s.rush
      ? `${on.map((x) => `${lineText(x.line)}约 ${x.headway} 分钟一班`).join('，')}，照北京地铁的公告，一共多开 ${more} 列。公告只写「散场阶段」，没写撑到几点，按撑到 ${hm(s.end + s.rushMin)} 算，是假设。${way ? `撑到 ${hm(s.end + to)} 试算` : '早收 10 分钟'}，约 ${about(await left({ rushMin: to }))} 人赶不上；`
      : `每条线每个方向多开 ${s.usual} 列，一共 ${more} 列，是假设。`
  }一列都不加，约 ${about(none)} 人赶不上；现在是约 ${about(now)} 人。${s.rush ? '撑到几点，开演前要和地铁公司说定。' : ''}`
}
/** 「广播有没有用」：没人引导、人人只按平时最快的路走，会多多少人赶不上。只回答，不改设定 */
export async function guideText(c: Ctx): Promise<string> {
  const s = c.event,
    now = (await view(c, s)).totals.strandedAll,
    then = (await view(c, { ...s, blind: 1 })).totals.strandedAll
  return `推演里按 ${Math.round((1 - s.blind) * 100)}% 的人听得到引导算，他们会绕开队伍长的站，这是假设。要是没人引导，人人都按平时最快的路走，约 ${about(then)} 人赶不上，${same(now, then) ? '和现在差不多' : `现在是约 ${about(now)} 人`}。这是两头的情形，当晚多半在中间。广播、短信、引导员各占多少，分不出来。`
}
/** 「住得近的走路回去行不行」「骑车可以吗」：赶不上的人里，住得近、坐一段再骑车能到的各有多少 */
export async function nearText(c: Ctx): Promise<string> {
  const v = await view(c, c.event),
    { here, near } = v.gap
  return `${scene(c)}，约 ${about(v.totals.strandedAll)} 人赶不上回家的地铁。${here >= 1 ? `其中约 ${about(here)} 人就住在场馆 5 公里内，骑车或短途打车能到。` : ''}${near >= 1 ? `约 ${about(near)} 人可以先坐一段地铁，到离家 5 公里内再骑车或打车。` : ''}能坐到离家 ${c.event.lastMile} 公里以内的，已经算作能到家。说出你住哪，就告诉你怎么走。`
}
/** 「平均多久能到家」「最晚一个人几点到」：坐上车的人几点到站 */
export async function homeText(c: Ctx): Promise<string> {
  const v = await view(c, c.event),
    all = v.arrivedCum[v.arrivedCum.length - 1],
    by = (k: number) => hm(v.t0 + v.arrivedCum.findIndex((x) => x >= all * k))
  if (all < 1) return `${scene(c)}，没有人坐得上地铁。`
  return `${scene(c)}。坐上地铁的约 ${about(all)} 人里，一半在 ${by(0.5)} 前到站，九成在 ${by(0.9)} 前到站，最后一批约 ${by(0.999)} 到站。下车后走回家的路没有算。${v.totals.maxWaitMin >= 1 ? `进站加候车，平均等约 ${Math.max(1, Math.round(v.totals.meanWaitMin))} 分钟，最久约 ${Math.round(v.totals.maxWaitMin)} 分钟。` : ''}`
}
/** 「散场半小时了，还有多少人没走」：看台上还剩多少，车站里还等着多少 */
export async function stillText(c: Ctx, after: number): Promise<string> {
  const s = c.event,
    v = await view(c, s),
    k = Math.min(v.waiting.length - 1, Math.max(0, s.end + after - v.t0)),
    inside = s.attendance * (1 - s.earlyShare) * (1 - clearance(after, s.clearMin))
  return `${scene(c)}。到 ${hm(s.end + after)}，约 ${about(s.attendance - inside)} 人走出场馆，还有约 ${about(inside)} 人没出来；坐地铁的人里，约 ${about(v.waiting[k])} 人在车站排队或等车。按散场后约 ${s.clearMin} 分钟基本走空算，这个时长在「依据」页可以改。`
}
/** 「一辆车能跑几趟」 */
export async function tripsText(c: Ctx): Promise<string> {
  const x = c.event.buses > 0 ? (await view(c, c.event)).shuttle : null
  if (!x?.runs.length)
    return '一辆车能跑几趟，看开往哪里：送到了要空车回来，才能再接一趟。先说派多少辆，例如「派 20 辆接驳车」，就会排出每个方向几点发、跑几趟。'
  const used = new Set(x.runs.map((r) => r.bus)).size
  return `现在的方案用上 ${used} 辆车，一晚发 ${x.runs.length} 班，平均每辆跑 ${(x.runs.length / used).toFixed(1)} 趟。单程：${x.stops.map((y) => `${names(c, [y.stop])[0]} ${Math.round(y.driveMin)} 分钟`).join('，')}。每辆按坐 ${BUS_LOAD} 人算。`
}
/** 「提前散场和派车哪个管用」：各算一遍，再算一起用。只回答，不改设定 */
export async function compareText(
  c: Ctx,
  way: { sooner?: number; buses?: number; minutes?: number; /** 只延这几条，没写是全部 */ lines?: string[] },
): Promise<string> {
  const s = plain(c.event),
    all = way.lines?.map((l) => lineName(c, l)) ?? c.model.packs.networks[s.service].lines.map((l) => l.n),
    ways: [string, Partial<Scenario>][] = [
      ...(way.sooner
        ? [[`提前 ${way.sooner} 分钟散场`, { end: s.end - way.sooner }] as [string, Partial<Scenario>]]
        : []),
      ...(way.buses ? [[`派 ${way.buses} 辆接驳车`, { buses: way.buses }] as [string, Partial<Scenario>]] : []),
      ...(way.minutes
        ? [
            [
              `${way.lines ? all.map(lineText).join('、') : '全部线路'}延 ${way.minutes} 分钟`,
              { extend: Object.fromEntries(all.map((l) => [l, way.minutes!])) },
            ] as [string, Partial<Scenario>],
          ]
        : []),
    ],
    left = async (x: Partial<Scenario>) => (await view(c, { ...s, ...x })).totals.strandedAll,
    base = await left({}),
    each: { name: string; n: number }[] = []
  for (const [name, x] of ways) each.push({ name, n: await left(x) })
  const both = await left(Object.assign({}, ...ways.map(([, x]) => x))),
    [a, b] = [...each].sort((x, y) => x.n - y.n)
  return `${setting(c, s)}，不做安排约 ${about(base)} 人赶不上。${each.map((x) => `${x.name}，剩约 ${about(x.n)} 人`).join('；')}。${same(a.n, b.n) ? '两样差不多' : `${a.name}更管用`}；一起用，剩约 ${about(both)} 人。${way.buses ? '接驳车的单程时间按距离估算。' : ''}这一场的设定没有动。`
}
/** 逐站核对过的几个场馆比谁能散得更晚：按各自走到车站的路现算，和「最晚几点必须散」同一条线。人数照这一场，坐不下的按坐满算 */
const EARLIEST = 20 * 60 + 30
async function hallsLast(c: Ctx, venues: Venue[], a: any): Promise<ToolResult> {
  const now = plain(c.event),
    ask = Math.round(a.attendance ?? now.attendance),
    xs: { name: string; n: number; end: number | null }[] = []
  for (const v of venues.filter((x, i) => venues.indexOf(x) === i)) {
    const s: Scenario = {
        ...now,
        ...(v.id !== now.venue && { ...typical(v), closed: undefined, notice: undefined, walks: await walksTo(c, v) }),
        venue: v.id,
        attendance: Math.min(ask, roomOf(v)),
        service: a.day ?? now.service,
        end: now.end,
      },
      { totals } = await view(c, s),
      line = await c.run<CurvePoint[]>(
        { kind: 'curve', scenario: s, from: EARLIEST, to: 24 * 60 + 30, step: STEP },
        'agent-curve',
      ),
      k = line.findIndex((x) => x.stranded > Math.round(totals.demand * 0.05))
    xs.push({ name: v.name, n: s.attendance, end: k < 0 ? line[line.length - 1].end : k ? line[k - 1].end : null })
  }
  xs.sort((x, y) => (y.end ?? 0) - (x.end ?? 0))
  const [top] = xs,
    low = xs[xs.length - 1],
    gap = (top.end ?? 0) - (low.end ?? 0),
    small = xs.filter((x) => x.n < ask),
    num = (n: number) => `${n.toLocaleString('zh-CN')} 人`
  return {
    text: `${now.service === (a.day ?? now.service) ? setting(c, { ...now }).split('，')[0] : a.day === 'weekend' ? '周末' : '工作日'}，${num(ask)}：${xs
      .map(
        (x) =>
          `${x.name}${x.n < ask ? `（坐满 ${num(x.n)}）` : ''}${x.end == null ? `${hm(EARLIEST)} 散都晚了` : `最晚 ${hm(x.end)} 散`}`,
      )
      .join('，')}。${
      low.end == null
        ? ''
        : gap
          ? `${top.name}比${low.name}能晚约 ${gap} 分钟，约 ${Math.floor(gap / SONG)} 首歌。`
          : '几处一样。'
    }${small.length ? `${small.map((x) => x.name).join('、')}坐不下 ${num(ask)}，是按坐满算的，不能直接和别处比。` : ''}「最晚」是说这时候散，赶不上的人不超过坐地铁的 5%。走到车站的路按各场馆实际的出口算。这一场的设定没有动。`,
    data: { places: xs.map((x) => ({ place: x.name, attendance: x.n, latest_end: x.end == null ? null : hm(x.end) })) },
  }
}
/** 「换到工体能少多少人」：人数、散场时刻、日子都照这一场，只换场馆。坐不下的按坐满算，并写明 */
export async function swapText(c: Ctx, q: string): Promise<string> {
  const s = plain(c.event),
    here = c.model.venue(s.venue),
    v = await findVenue(c, q)
  if (v.id === here.id) return `现在这一场就在${here.name}。这一场的设定没有动。`
  const n = Math.min(s.attendance, roomOf(v)),
    there: Scenario = {
      ...s,
      ...typical(v),
      venue: v.id,
      attendance: n,
      end: s.end,
      closed: undefined,
      walks: await walksTo(c, v),
    },
    of = (x: View) => x.totals.strandedAll,
    a = await view(c, s),
    b = await view(c, there),
    same = n < s.attendance ? await view(c, { ...s, attendance: n }) : a,
    gap = of(same) - of(b),
    num = (x: number) => x.toLocaleString('zh-CN'),
    late = (x: View) => about(x.totals.tooLate),
    wait = (x: View) => about(x.totals.queued)
  return [
    `同样 ${num(n)} 人、${hm(s.end)} 散，${here.name}约 ${about(of(same))} 人赶不上，${v.name}约 ${about(of(b))} 人，`,
    Math.abs(gap) < 50 ? '差不多。' : `${gap > 0 ? '少' : '多'}约 ${about(Math.abs(gap))} 人。`,
    n < s.attendance
      ? `${v.name}最多坐 ${num(n)} 人，所以两边都按这个数比；${here.name}原来 ${num(s.attendance)} 人是约 ${about(of(a))} 人。`
      : '',
    `差在哪：${here.name}走出来就没车的约 ${late(same)} 人、排队耽误的约 ${wait(same)} 人；${v.name}是约 ${late(b)} 人和约 ${wait(b)} 人。`,
    `两边都没算早散、派车这些安排。要换过去，就说「${v.name}，${num(n)} 人，${hm(s.end)} 散场」。这一场的设定没有动。`,
  ].join('')
}
/** 几点几分走出来，还坐得到哪些地方：按去的人多少，各挑几个说 */
export async function reachText(c: Ctx, at: number, /** 问的是从几点开始有人赶不上 */ first = false): Promise<string> {
  const s = c.event,
    v = await view(c, s),
    all = [...v.demand.keys()].filter((d) => v.demand[d] >= 1).sort((a, b) => v.demand[b] - v.demand[a]),
    still = all.filter((d) => v.cliffExit[d] >= at),
    gone = all.filter((d) => v.cliffExit[d] < at),
    say = (xs: number[]) => names(c, xs.slice(0, 5)).join('、')
  const who = `${dayOf(c, s)} ${hm(at)} 从${c.model.venue(s.venue).name}出来`
  if (first && !gone.length) {
    const next = Math.min(...still.map((d) => v.cliffExit[d]))
    return `${dayOf(c, s)}从${c.model.venue(s.venue).name}走，最先断的是${say(still.filter((d) => v.cliffExit[d] === next))}：${hm(next)} 以后走出场馆就赶不上了。这是按时刻表，没算排队。`
  }
  if (first) return `一散场就有人赶不上。${await reachText(c, at)}`
  if (!gone.length) return `${who}，有观众要去的地方都还坐得到地铁。`
  if (!still.length) return `${who}，已经没有地铁可坐，请约车。`
  return `${who}，还坐得到 ${still.length} 个站，已经坐不到的有 ${gone.length} 个。去的人多的地方里，还坐得到的有${say(still)}；坐不到的有${say(gone)}。这是按时刻表，没算排队。说出你住哪，就告诉你怎么坐。`
}
/** 「3.6 万元」 */
export const yuan = (buses: number) => `${((buses * BUS_YUAN) / 10000).toFixed(1).replace(/\.0$/, '')} 万元`

/** 地铁不动、车也不派，最晚几点散场能达到目标，离现在还有多少余地。只回答，不改设定和对策 */
/** 配几档方案，和网页「怎么办」同一套算法、同一个次序。先填上能达标又求人最少的那一档 */
/** 没到目标：说清楚停在这里是谁定的上限，还是再加也划不来 */
function shortSay(s: Scenario, short: number, a: Record<string, any>, barred: boolean): string {
  const full = a.max_buses != null && s.buses >= a.max_buses,
    why = full
      ? `车已经用满你说的 ${s.buses} 辆。`
      : !s.buses || a.allow_buses === false
        ? ''
        : s.buses >= MOST_BUSES
          ? `最多只试到 ${MOST_BUSES} 辆。`
          : `停在 ${s.buses} 辆不是车数有上限：再多派，每 ${BUS_STEP} 辆多送不到 ${BUS_WORTH} 人，划不来。`,
    /** 说好不行的那几样，要再谈才有；提前散场没说不行，直接给 */
    talk = [
      ...(full ? ['多给几辆车'] : []),
      ...(a.allow_buses === false ? ['派接驳车'] : []),
      ...(a.allow_metro === false ? ['请地铁延时'] : []),
      ...(barred ? ['放开几条说好不延的线'] : []),
    ],
    early = a.allow_early !== false,
    more = `${early ? '可以提前散场' : ''}${early && talk.length ? '，或者' : ''}${talk.length ? `${early ? '' : '只能'}再去谈${talk.join('、')}` : ''}`
  return `还差约 ${about(short)} 人才到目标。${why}${more && `要再少，${more}；`}剩下的人安排网约车和夜班公交。`
}
async function byTiers(c: Ctx, bare: Scenario, target: number, goal: string, asked: boolean): Promise<ToolResult> {
  const t = await c.run<Tiers | null>({ kind: 'tiers', scenario: bare, target }, 'agent-recommend')
  if (!t) throw new Error('这次推演被新的任务打断了，再问一次。')
  // 没说要压到多少的，先填主办方自己能定的那一档，早 10 分钟不够的填早散到够的；说了目标的，填够得着的那一档
  const best = asked ? bestOf(t.tiers) : (t.tiers.find((x) => x.id === 'sooner' || x.id === 'own') ?? bestOf(t.tiers))
  if (!best)
    return {
      text: `${goal}没有找到管用的办法。${t.notes.join('')}`,
      data: { target, base: Math.round(t.base), final: Math.round(t.base), reached: false, tiers: [], event: brief(c) },
    }
  const s = { ...best.scenario, rev: c.event.rev },
    note = await ready(c, s)
  c.event = s
  const final = (await view(c, s)).totals.strandedAll,
    moved = !same(final, best.left),
    bus = await shuttleText(c),
    say = (x: Tier) =>
      `${x.name}：${x.what}，剩约 ${about(x.left)} 人${x.trains ? `，地铁多开 ${x.trains} 列车` : ''}${x.yuan ? `，包车约 ${Math.round(x.yuan / 1000) / 10} 万元` : ''}，要${x.who.join('、')}点头`
  let firm = ''
  if (c.thorough && best.reached) {
    const xs = await c.run<Draw[]>({ kind: 'spread', scenario: s, n: 48 }, 'agent-spread')
    firm = `换 ${xs.length} 组假设重算，这一档有 ${xs.filter((x) => x.stranded <= target).length} 组能压到目标以内。`
  }
  c.seen = true
  return {
    text: `${hm(bare.end)} 散，不做安排约 ${about(t.base)} 人赶不上；${best.what}，能降到约 ${about(best.left)} 人${best.reached ? '' : `，还没到 ${about(target)} 人的目标`}。${t.tiers.length > 1 ? `先填上的是「${best.name.split('，')[0]}」这一档。` : ''}
${t.tiers.map((x) => `${say(x)}。`).join('\n')}
${goal}${moved ? `按查到的行车时间再算一遍，是约 ${about(final)} 人。` : ''}${firm}${t.notes.join('')}${t.endOnly != null ? `只靠提前散场的话，要在 ${hm(t.endOnly)} 前结束。` : '只靠提前散场，提前两小时也做不到。'}${bus.text && `\n${bus.text}${note}`}`,
    data: {
      target,
      base: Math.round(t.base),
      final: Math.round(final),
      reached: best.reached,
      tiers: t.tiers.map((x) => ({
        name: x.name,
        what: x.what,
        stranded_after: Math.round(x.left),
        reached: x.reached,
        extra_trains: x.trains,
        shuttle_buses: x.buses,
        bus_cost_yuan: x.yuan,
        needs_approval_from: x.who,
      })),
      end_only: t.endOnly == null ? null : hm(t.endOnly),
      ...(bus.data ? { shuttles: bus.data } : {}),
      event: brief(c),
    },
  }
}

/** 不花钱的那一套，最多替他试到早散几分钟；再早，等于换一场演出 */
const FREE_EARLY = 60

async function onlyEnd(
  c: Ctx,
  bare: Scenario,
  base: number,
  target: number,
  /** 目标是占坐地铁人数的几成；用户直接说了人数时没有 */ share?: number,
): Promise<ToolResult> {
  const from = 20 * 60 + 30,
    now = bare.end,
    xs = await c.run<CurvePoint[]>(
      { kind: 'curve', scenario: bare, from, to: 24 * 60 + 30, step: STEP },
      'agent-curve',
    ),
    k = xs.findIndex((x) => x.stranded > target),
    end = k < 0 ? xs[xs.length - 1].end : k === 0 ? null : xs[k - 1].end,
    spare = end == null ? null : end - now,
    more = [1, 2, 3].flatMap((i) => {
      const n = valueAt(xs, now + i * SONG)
      return n == null ? [] : [`${hm(now + i * SONG)} 约 ${about(n)} 人`]
    })
  // 五个场馆的默认场次有现成的「稳妥」和底线：5% 只按一组假设算，两条线换了假设也站得住
  const had = share == null ? null : readyOf(bare),
    calm = had?.ribbon ? calmOf(had.ribbon) : null,
    stop = had?.cutoff?.at,
    sure =
      end != null && calm != null && stop != null && calm < end
        ? `这是按默认假设算的，要稳就 ${hm(calm)} 前散；最晚别拖过 ${hm(stop)}，过了它，换哪组假设都有一成以上赶不上。`
        : ''
  const room =
    spare != null && spare >= SONG
      ? `比现在的 ${hm(now)} 还能往后拖 ${spare} 分钟，加演最多 ${Math.floor(spare / SONG)} 首（一首按 ${SONG} 分钟算）。`
      : `${spare != null && spare < 0 ? `现在的 ${hm(now)} 已经晚了 ${-spare} 分钟，` : `现在的 ${hm(now)} `}没有加演的余地。${more.length ? `真要再拖，赶不上的人是：${more.join('，')}。` : ''}`
  return {
    text: `${end == null ? `只靠提前散场做不到：哪怕 ${hm(from)} 散场，也有约 ${about(xs[0].stranded)} 人赶不上。` : `要在 ${hm(end)} 前散场，赶不上的人才不超过约 ${about(target)}${share == null ? '' : `（坐地铁的人的 ${Math.round(share * 1000) / 10}%，这条线可以改）`}。`}${sure}现在是${setting(c)}，约 ${about(base)} 人赶不上。${room}${base > target ? '散场时刻动不了的话，可以派接驳车或请地铁延时，说「配一套方案」就给你配。' : ''}`,
    data: {
      target,
      base: Math.round(base),
      end_only: end == null ? null : hm(end),
      minutes_to_spare: spare,
      event: brief(c),
    },
  }
}

/** 问的是一条线：各站不一样，给出范围，再列它在场馆周边的末班 */
async function lineExit(c: Ctx, line: string): Promise<ToolResult> {
  const s = c.event,
    v = await view(c, s),
    g = lineSpan(c.model, v, line),
    name = lineText(line)
  const sheet = runsheet(c.model, v, v),
    lasts = sheet.gates.flatMap((x) =>
      x.lasts.filter((y) => y.line === name).map((y) => `${st(x.station)}往${y.toward} ${hm(y.at)}`),
    ),
    row = sheet.groups.find((x) => x.line === line)
  // 协调会单那张表按「最后一段坐这条线的人」算，和这里按沿线各站算，差得多时要说明，不然像是打架
  const other =
    g && row && row.state !== 'gone' && row.safe >= s.end + 5 && Math.abs(row.safe - g.safe) >= 10
      ? `协调会单表里${name}那一行建议不晚于 ${hm(row.safe)}：那张表只算最后一段坐${name}回家的人，下车后再骑车的也在内，所以和这里不同。`
      : ''
  const data = {
    line,
    first_out: g ? hm(g.from) : null,
    last_out: g ? hm(g.to) : null,
    safe_exit_with_queue: g && g.safe >= 0 ? hm(g.safe) : null,
    last_trains: lasts,
  }
  const near = lasts.length ? `${name}在场馆周边的末班：${lasts.join('，')}。` : ''
  if (!g)
    return {
      text: `${setting(c)}。这个时段坐${name}基本回不到沿线，或者沿线没有多少观众。${near}说出具体站名，可以逐站查。`,
      data,
    }
  const early = g.to < s.end
  return {
    text: `${setting(c)}。${g.from === g.to ? `去${name}沿线，多数站要在 ${hm(g.to)} 前走出场馆` : `${name}沿线各站不一样：断得早的站要在 ${hm(g.from)} 前走出场馆，断得晚的到 ${hm(g.to)}`}。${early ? '散场后再走就都赶不上了。' : g.safe < s.end ? '算上排队，散场后马上走也有人赶不上。' : g.safe < g.from ? `算上排队，${hm(g.safe)} 前出来才稳妥。` : ''}${near}${other}说出具体站名，答得更准。`,
    data,
  }
}

/** 写给一个片区的现场播报。不催时间：只有离末班还早时，才说几点前可以一直坐到本站 */
function areaSay(c: Ctx, v: View, p: Spot): string {
  const s = v.scenario,
    d = p.station,
    P = c.model.packs.networks[s.service],
    n = (i: number) => placeText(P.stations[i].n),
    all = v.demand[d],
    x = lastOf(c.model, v, d),
    last = x.at,
    home = st(p.name)
  const who = `要去${p.name}一带的观众请注意：`,
    spot = s.pickup?.name ?? '接驳车上客点',
    cars = '网约车上车点'
  if (all <= 0) return `${who}这里离场馆不远，请按引导步行离开。${CALM}`
  const by = new Map<number, number>()
  for (const r of v.shuttle?.runs ?? [])
    for (const [x, k] of r.byDest) if (x === d) by.set(r.stop, (by.get(r.stop) ?? 0) + k)
  const ride = v.bus[d] / all,
    stop = [...by].sort((a, b) => b[1] - a[1])[0]?.[0],
    bus = stop == null ? '' : `${spot}，跟「${n(stop)}」方向牌上车`
  if (ride >= 0.8) return `${who}请直接到${bus}。${CALM}`
  if (x.ride != null && last < s.end + 5)
    return `${who}去${home}的地铁，今晚散场后已经没有了。这里离场馆不远，可以骑车，或到${cars}。${CALM}`
  if (last < s.end + 5 || offAtOnce(c.model, v, d))
    return `${who}去${p.name}的地铁，今晚${last < s.end + 5 ? '散场后已经没有了' : '接不上了'}。请到${ride >= 0.2 ? `${bus}，或到` : ''}${cars}。${CALM}`
  const nA = v.gates.length,
    gate = gateOf([
      {
        via: v.gates
          .map((g, i) => ({ station: n(g.station), people: v.sent[d * nA + i] }))
          .filter((x) => x.people >= 0.5),
      } as Group,
    ])
  const strict = x.strict,
    till = Math.min(strict, v.sureUntil[d]),
    miss = (v.stranded[d] + v.bus[d]) / all
  const lead =
    last < s.end + 15
      ? `末班车快到了，请直接前往${gate}，中途不要停留。`
      : miss > 0.08
        ? `末班前车站要排长队，请直接离开场馆前往${gate}，中途不要停留。`
        : `时间充足，请按引导到${gate}进站。`
  const lineOf = (j: Journey | null) => (j?.legs.length ? lineText(P.lines[j.legs[j.legs.length - 1].line].n) : '地铁')
  const j = x.plan,
    later =
      j && j.off !== d
        ? `只能坐${lineOf(j)}到${st(n(j.off))}，下车后要再${j.lastKm > 1.2 ? '骑车或打车' : '步行'}约 ${j.lastKm.toFixed(1)} 公里`
        : ''
  const own =
    till >= s.end + 15
      ? `${hm(till)} 前走出场馆，可以坐${lineOf(c.model.journey(s, d, till, true))}一直到${home}${later ? `；更晚${later}` : ''}。`
      : later
        ? `${strict >= s.end ? '稍晚一点，' : '今晚'}${later}。`
        : ''
  return `${who}${lead}${own}${ride >= 0.2 ? `也可以到${bus}。` : ''}${CALM}`
}

/** 接驳方案 → 专属地图的标题和线路 */
export function shuttleLines(model: Model, v: View, yard?: Yard | null): [string, ShareLine[]] {
  const s = v.scenario,
    venue = model.venue(s.venue),
    S = model.packs.networks[s.service].stations,
    from = s.pickup ?? yard ?? { name: bareText(venue.full), lng: venue.lng, lat: venue.lat }
  return [
    `${venue.name}散场接驳`,
    v.shuttle!.stops.map((x) => ({
      title: `${placeText(S[x.stop].n)}，${hm(x.first)} 到 ${hm(x.last)}`,
      stops: [
        { name: from.name, lng: from.lng, lat: from.lat },
        { name: `${S[x.stop].n}地铁站`, lng: S[x.stop].x!, lat: S[x.stop].y! },
      ],
    })),
  ]
}

const CN: Record<string, string> = {
  一: '1',
  二: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
  七: '7',
  八: '8',
  九: '9',
  十: '10',
  十一: '11',
  十二: '12',
  十三: '13',
  十四: '14',
  十五: '15',
  十六: '16',
  十七: '17',
  十八: '18',
  十九: '19',
}
const NICK: Record<string, string> = {
  八通线: '1号线',
  大兴线: '4号线',
  机场线: '首都机场线',
  机场快轨: '首都机场线',
  亦庄T1: '亦庄T1线',
  S1: 'S1线',
}
/** 「五号线」「5 号线」「昌平线」→ 数据里的线名 */
export function lineName(c: Ctx, q: string, soft: true): string | null
export function lineName(c: Ctx, q: string, soft?: false): string
export function lineName(c: Ctx, q: string, soft = false): string | null {
  const k = q
    .replace(/\s/g, '')
    .toUpperCase()
    .replace(/(十[一二三四五六七八九]?|[一二三四五六七八九])号线/, (_, n) => `${CN[n] ?? n}号线`)
  const all = c.model.packs.networks[c.event.service].lines.map((l) => l.n),
    long = [...all].sort((a, b) => b.length - a.length)
  // 「14号线」里也有「4号线」三个字，所以先把数字整段认出来
  const num = /\d+号线/.exec(k)?.[0],
    nick = Object.keys(NICK).find((n) => k.includes(n))
  const real = num
    ? long.find((l) => l === num)
    : (long.find((l) => k.includes(l.toUpperCase())) ??
      (nick && all.find((l) => l === NICK[nick] || l.startsWith(NICK[nick]))))
  if (!real && !soft) throw new ArgError(`没有「${q}」这条线。能写的有${all.join('、')}。`)
  return real || null
}
