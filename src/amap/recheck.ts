/** 高德复核接驳车：方案一个字不动，只把同一张发车表放进高德此刻的行车时间里走一遍，看剩多少人、几班到站时接不上末班。
 *  网页、命令行和 MCP Server 共用。查不齐就整个不算，不拿半套高德、半套估算拼出一个数 */
import type { Model, Scenario } from '../app/state/scenario.ts'
import { blend, probes } from './drive.ts'
import type { Job } from '../app/state/worker.ts'
import type { TableRun, Walked } from '../engine/walk.ts'
import { clock as hm } from '../engine/network.ts'
import { about, placeText } from '../app/text/text.ts'
import { AmapError, jamKm, type Drive } from './rest.ts'

/** 一套方案最多查这么多个去处 */
export const MAX_ASK = 8
/** 查询时刻和首班发车差这么多分钟以上，路况就不是一回事了 */
const FAR = 120
/** 「路上再慢一半」 */
export const SLOW = 1.5

export interface Recheck {
  /** 几点查的，自零点起的分钟；几条不是同时查的，取最早那条 */ at: number
  /** 首班几点发 */ first: number
  /** 方案一共几班 */ runs: number
  /** 按我们估的时间，剩多少人 */ plan: number
  /** 按高德的时间，剩多少人 */ left: number
  /** 几班到站时接不上末班，分别去哪 */ late: number
  by: { stop: number; runs: number; lost: number; at?: number[] }[]
  /** 高德的时间再乘 1.5 */ slow: { left: number; late: number }
  /** 高德比我们估的平均长几分钟，按班次摊；负的是高德更快 */ diff: number
  /** 查到路线的几个去处 */ asked: number[]
  /** 高德没给路线的去处，这几条仍按我们估的 */ none: number[]
  /** 去处太多，没去查的有几个 */ more: number
  /** 最堵的一段：拥堵连着几公里，在去哪的路上 */ jam: { stop: number; km: number } | null
  /** 查的时候离散场太远 */ far: boolean
  /** 查的那天和这一场不是同一类日子 */ otherDay: boolean
}
export interface Plan {
  stops: { stop: number; driveMin: number; runs: number; first: number }[]
  /** 发车表 */ runs: TableRun[]
}

export async function examine(o: {
  s: Scenario
  plan: Plan
  /** 这套方案按我们估的时间剩多少人 */ left: number
  /** 问高德去这个站的路；高德说没有路线是 null，没查成就抛错 */ drive: (stop: number) => Promise<Drive | null>
  run: (job: Job) => Promise<Walked[] | null>
  now: () => number
}): Promise<{ r: Recheck; drives: Map<number, Drive> } | null> {
  const { s, plan } = o,
    top = [...plan.stops].sort((a, b) => b.runs - a.runs).slice(0, MAX_ASK),
    drives = new Map<number, Drive>(),
    none: number[] = []
  for (const { stop } of top) {
    const d = await o.drive(stop)
    if (d) drives.set(stop, d)
    else none.push(stop)
  }
  if (!drives.size) throw new AmapError('20802', '')
  const out = await o.run({
    kind: 'walk',
    scenario: s,
    runs: plan.runs,
    // 没查到的去处仍按我们估的
    minutes: plan.stops.map((x) => [x.stop, drives.get(x.stop)?.minutes ?? x.driveMin]),
    slow: [1, SLOW],
  })
  if (!out) return null
  const [real, slow] = out,
    seen = top.filter((x) => drives.has(x.stop)),
    n = seen.reduce((a, x) => a + x.runs, 0) || 1,
    first = Math.min(...plan.stops.map((x) => x.first)),
    at = Math.min(...[...drives.values()].map((d) => (d.at ? beijing(d.at) : o.now()))),
    gap = Math.abs(at - (first % 1440)),
    jams = [...drives].map(([stop, d]) => ({ stop, km: jamKm(d.roads) })).sort((a, b) => b.km - a.km)
  return {
    drives,
    r: {
      at,
      first,
      runs: real.runs,
      plan: o.left,
      left: o.left + real.lost,
      late: real.late,
      by: real.by,
      slow: { left: o.left + slow.lost, late: slow.late },
      diff: seen.reduce((a, x) => a + (drives.get(x.stop)!.minutes - x.driveMin) * x.runs, 0) / n,
      asked: seen.map((x) => x.stop),
      none,
      more: plan.stops.length - top.length,
      jam: jams[0].km >= 0.3 ? jams[0] : null,
      far: Math.min(gap, 1440 - gap) >= FAR,
      otherDay: dayOf(o.now()) !== s.service,
    },
  }
}
/** 重排以后去哪几站、剩多少人；slow 是路上再慢一半，剩多少人 */
export interface Trial {
  stops: number[]
  left: number
  slow: number
  /** 每个去处几班、头末班几点发 */ plan?: { stop: number; runs: number; first: number; last: number }[]
}
/** 按高德的路况试排：去处换到没查过的站就接着查，查齐了才算数。不动眼前的方案；作废了是 null。
 *  known 是查过的路，drive 查完要自己记进去 */
export async function reroute(o: {
  s: Scenario
  model: Model
  first: number[]
  known: ReadonlyMap<number, Drive | null>
  drive: (stop: number) => Promise<unknown>
  run: (job: Job) => Promise<Trial | null>
  gone?: () => boolean
}): Promise<(Trial & { minutes: [number, number][] }) | null> {
  const S = o.model.packs.networks[o.s.service].stations,
    got = () => new Map([...o.known].filter((x): x is [number, Drive] => !!x[1]))
  let out: Trial = { stops: o.first, left: NaN, slow: NaN }
  if (out.stops.length < 3) out.stops = [...out.stops, ...probes(o.model, o.s).slice(0, 3)]
  // 每查到一条，别处的估算跟着折算，可能又冒出一个新去处；最多追 12 轮
  for (let i = 0; i < 12; i++) {
    const list = out.stops.filter((x) => !o.known.has(x) && S[x].x != null)
    if (i && !list.length) break
    for (const x of out.stops) if (S[x].x != null) await o.drive(x)
    if (!got().size) throw new Error('高德没给出这几条路线')
    const next = await o.run({ kind: 'try', scenario: o.s, minutes: blend(o.model, o.s, got()) })
    if (!next || o.gone?.()) return null
    out = next
  }
  return { ...out, minutes: blend(o.model, o.s, got()) }
}
/** 重排至少少这么多人，才值得说 */
export const WORTH = 50
/** 值不值得换去处：此刻要少得多，路上再慢一半也不能不如原来的。不劝人跟着一时的路况改 */
export const holds = (r: Recheck, x: Trial): boolean => r.left - x.left >= WORTH && r.slow.left - x.slow >= WORTH

/** 北京时间，自零点起的分钟 */
export const beijing = (ms = Date.now()): number => Math.floor(((ms + 8 * 3600e3) / 60e3) % 1440)
/** 凌晨 4 点前还算前一晚 */
const dayOf = (at: number): Scenario['service'] => {
  const d = new Date(Date.now() + (at < 240 ? 4 : 8) * 3600e3).getUTCDay()
  return d === 0 || d === 6 ? 'weekend' : 'weekday'
}

/** 结论：一句话。首屏、协调会单、问答说的都是这一句 */
export const recheckSay = (r: Recheck): string =>
  `按高德 ${hm(r.at)} 的路况，同一套方案${
    r.late
      ? `剩约 ${about(r.left)} 人，有 ${r.late} 班到站时接不上末班`
      : `仍剩约 ${about(r.left)} 人，${r.runs} 班都能把人送到家`
  }`
/** 首屏标题下面的短句，分成三截：中间一截标红。和上面那句是同一个结论 */
export const roadSay = (r: Pick<Recheck, 'late' | 'runs' | 'left'>): [string, string, string] =>
  r.late
    ? ['高德此刻路况：', `${r.late} 班接不上`, `，约剩 ${about(r.left)} 人`]
    : [`高德此刻路况：${r.runs} 班都能把人送到家，约剩 ${about(r.left)} 人`, '', '']
/** 结论后面的几句，每句单独成立 */
export function recheckMore(r: Recheck, name: (stop: number) => string): string[] {
  const at = (x: number) => placeText(name(x)),
    d = Math.round(Math.abs(r.diff)),
    out: string[] = []
  if (r.by.length)
    out.push(`接不上的是${r.by.map((x) => `去${at(x.stop)}的 ${x.runs} 班约 ${about(x.lost)} 人`).join('、')}。`)
  out.push(
    d < 1
      ? '这几条路，高德和我们估的差不到 1 分钟。'
      : `这几条路，高德平均比我们估的${r.diff < 0 ? '快' : '慢'} ${d} 分钟。`,
  )
  if (r.jam) out.push(`最堵的一段约 ${r.jam.km.toFixed(1)} 公里，在去${at(r.jam.stop)}的路上。`)
  out.push(
    r.slow.late
      ? `路上再慢一半，剩约 ${about(r.slow.left)} 人，有 ${r.slow.late} 班接不上。`
      : `路上再慢一半，${r.runs} 班也都能把人送到家。`,
  )
  if (r.none.length) out.push(`高德没给去${r.none.map(at).join('、')}的路线，仍按我们估的。`)
  if (r.more) out.push(`只查了班次最多的 ${MAX_ASK} 个去处，另外 ${r.more} 个没查。`)
  return out
}
/** 这个路况能不能当真 */
export const whenSay = (r: Recheck): string =>
  r.far
    ? `这是 ${hm(r.at)} 的路况，散场时会不一样，定稿前请在同一个星期几的 ${Math.round(r.first / 60) % 24} 点前后重查。`
    : r.otherDay
      ? '查的这天和这一场不是同一类日子，路况可能不一样，定稿前请在同一个星期几再查一次。'
      : ''
