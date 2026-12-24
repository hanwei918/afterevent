/** 一个片区最晚几点走出场馆，才坐得到地铁。片区卡和问答共用，两处的时刻才一致 */
import { distKm } from '../../engine/plans.ts'
import type { Journey, Model } from '../state/scenario.ts'
import type { View } from '../state/view.ts'

export interface Last {
  /** 车次极限：不排队时，最晚几点走出场馆还坐得到地铁；-1 是当晚坐不到 */
  at: number
  /** 一直坐到本站，最晚几点走出场馆；-1 是坐不到本站 */
  strict: number
  /** 算上排队还稳妥的时刻；没有人被排队耽误时等于 at；一散场就走也有人赶不上是 -1 */
  sure: number
  /** 照 at 走出来怎么坐 */
  plan: Journey | null
  /** 离场馆不远的片区：过了 at，就只能从场馆骑车或打车，直线约几公里。别的片区是 null */
  ride: number | null
}

type Times = Pick<Last, 'at' | 'strict' | 'sure'>
/** 几个时刻里，把一直坐到本站的那个换成高德的。
 *  下车后还要骑车或打车一段的坐法可以更晚走，高德没核过，那两个时刻不动 */
export function heed<T extends Times>(x: T, amap: number): T {
  if (x.strict < 0 || amap >= x.strict) return x
  return { ...x, strict: amap, ...(x.at === x.strict && { at: amap, sure: Math.min(x.sure, amap) }) }
}

const known = new WeakMap<View, Map<number, Last>>()
export function lastOf(model: Model, v: View, d: number): Last {
  let m = known.get(v)
  if (!m) known.set(v, (m = new Map()))
  let x = m.get(d)
  if (!x) m.set(d, (x = find(model, v, d)))
  return x
}
function find(model: Model, v: View, d: number): Last {
  const s = v.scenario,
    edge = v.cliffExit[d],
    x = model.packs.networks[s.service].stations[d],
    h = model.venue(s.venue)
  if (edge < 0) return { at: -1, strict: -1, sure: -1, plan: null, ride: null }
  const j = model.journey(s, d, edge),
    strict = j && j.off === d && j.legs.length ? edge : model.strictLast(s, d, edge)
  // 极限那一刻一站地铁都没坐，是从车站直接骑车过去的：往前找真坐得到地铁的时刻
  const near = !!j && !j.legs.length,
    at = near ? strict : edge,
    late = v.sureUntil[d]
  return {
    at,
    strict,
    plan: near ? (at < 0 ? null : model.journey(s, d, at, true)) : j,
    sure: v.stranded[d] < 1 ? at : late < s.end ? -1 : Math.min(at, late),
    ride: near ? distKm(h.lng, h.lat, x.x!, x.y!) : null,
  }
}
/** 表格里只要两个时刻：离场馆 8 公里以外的片区不会有「一站没坐」的情形，直接读，不用逐个倒推坐法 */
export function edges(model: Model, v: View, d: number): Pick<Last, 'at' | 'sure'> {
  const x = model.packs.networks[v.scenario.service].stations[d],
    h = model.venue(v.scenario.venue),
    at = v.cliffExit[d]
  if (at >= 0 && distKm(h.lng, h.lat, x.x!, x.y!) < 8) return lastOf(model, v, d)
  return { at, sure: v.stranded[d] < 1 ? at : v.sureUntil[d] < v.scenario.end ? -1 : Math.min(at, v.sureUntil[d]) }
}
