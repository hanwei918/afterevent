/** 「住这里，还能听几首返场」：首屏、全城图、存成的图和问答共用这一套算法。
 *  稳妥按算上排队的时刻，极限按时刻表，一首按 5 分钟算 */
import { heed, lastOf } from './last.ts'
import type { Model } from '../state/scenario.ts'
import type { View } from '../state/view.ts'

/** 返场一首歌按几分钟算。假设 */
export const SONG = 5

/** 住在一个片区，散场后还能听几首返场 */
export interface Stay {
  /** 稳妥：算上排队 */
  safe: number
  /** 极限：只看时刻表 */
  most: number
  /** 稳妥、极限各是几点走出场馆；-1 是散场时就不行了 */
  sure: number
  at: number
  /** 离场馆近，听完返场骑车打车也到得了家：直线几公里。别的片区是 null */
  ride: number | null
}
const count = (t: number, end: number) => Math.max(0, Math.floor((t - end) / SONG))
const stay = (at: number, sure: number, end: number, ride: number | null): Stay => ({
  safe: count(sure, end),
  most: count(at, end),
  sure: sure < end ? -1 : sure,
  at: at < end ? -1 : at,
  ride: ride != null && at < end + SONG ? ride : null,
})
/** amap：高德倒推的末班更早时，照早的数 */
export function stayOf(model: Model, v: View, d: number, amap: number | null = null): Stay {
  const own = lastOf(model, v, d),
    x = amap == null ? own : heed(own, amap)
  return stay(x.at, x.sure, v.scenario.end, x.ride)
}

/** 四档：一首也听不了，1 到 2 首，3 到 5 首，6 首以上。离场馆近、骑车就能回的，算最宽松的一档 */
export type Tier = 0 | 1 | 2 | 3
export const TIERS = ['一首也听不了', '1 到 2 首', '3 到 5 首', '6 首以上'] as const
export const tierOf = (x: Stay): Tier => (x.ride != null || x.safe >= 6 ? 3 : x.safe >= 3 ? 2 : x.safe >= 1 ? 1 : 0)

export interface Whole {
  /** 每个站听几首；没有观众去的站是 null */
  stays: (Stay | null)[]
  tiers: Tier[]
  /** 每一档住着多少坐地铁的观众 */
  people: [number, number, number, number]
}
/** 全城每个站。先算便宜的：要倒推坐法的，只有从场馆边上几个站骑车就能到的那几片，别的直接读时刻 */
export function staysOf(model: Model, v: View): Whole {
  const s = v.scenario,
    S = model.packs.networks[s.service].stations,
    own = new Set(model.access(s).map((a) => a.station)),
    near = new Set([...own, ...model.footOf(s.service, s.lastMile).flatMap((f) => (own.has(f.from) ? [f.to] : []))]),
    stays = S.map((_, d): Stay | null => {
      if (!(v.demand[d] > 0)) return null
      const at = v.cliffExit[d]
      if (near.has(d)) return stayOf(model, v, d)
      const late = v.sureUntil[d]
      return stay(at, v.stranded[d] < 1 ? at : late < s.end ? -1 : Math.min(at, late), s.end, null)
    }),
    people: Whole['people'] = [0, 0, 0, 0],
    tiers = stays.map((x) => (x ? tierOf(x) : 3))
  stays.forEach((x, d) => {
    if (x) people[tiers[d]] += v.demand[d]
  })
  return { stays, tiers, people }
}

/** 头一次打开放哪个片区：稳妥只剩一两首的里头，赶不上的人最多的那个。没有这样的片区，就往外放宽 */
export function pickHome(model: Model, v: View): number {
  const order = [...v.demand.keys()]
      .filter((d) => v.demand[d] > 0)
      .sort((a, b) => v.stranded[b] - v.stranded[a] || v.demand[b] - v.demand[a]),
    find = (ok: (x: Stay) => boolean) => order.find((d) => ok(stayOf(model, v, d)))
  return (
    find((x) => x.ride == null && x.safe >= 1 && x.safe <= 2) ??
    find((x) => x.ride == null && x.safe >= 1) ??
    order[0] ??
    -1
  )
}

/** 「黄村火车站」住的那一片叫黄村；别的站名照写 */
export const areaText = (name: string): string => name.replace(/^(.{2,})火车站$/, '$1')
/** 地图上名字后面的字 */
export const songText = (x: Stay): string => (x.ride != null ? '骑车能回' : `${x.safe} 首`)
/** 首屏那一行，接在「住黄村火车站」后面 */
export function rowText({ safe, most, at, ride }: Stay): string {
  if (ride != null) return '听完返场骑车也回得去'
  if (at < 0) return '散场时已经没有末班'
  if (safe >= 12) return '返场听完再走也来得及'
  if (safe > 0) return `稳妥还能听 ${safe} 首${most > safe ? `，极限 ${most} 首` : ''}`
  return most > 0 ? `稳妥一首也别听，极限 ${most} 首` : '一首也听不了'
}
/** 换成这种看法时的大字，存成的图上也是这一句 */
export function bigText({ safe, at, ride }: Stay): string {
  if (ride != null) return '听完返场骑车也能回'
  if (at < 0) return '散场就没有地铁了'
  if (safe >= 12) return '返场听完再走也行'
  return safe > 0 ? `还能听 ${safe} 首返场` : '散场就走，别听返场'
}
