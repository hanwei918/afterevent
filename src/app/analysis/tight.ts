/** 很多人的末班卡在同一趟车上：是哪一趟、几点以后走出场馆就赶不上、有多少人。首屏、「谁赶不上」和问答共用，三处的数才一致 */
import { lastOf } from './last.ts'
import type { Model } from '../state/scenario.ts'
import { lineText, placeText } from '../text/text.ts'
import type { View } from '../state/view.ts'

export interface Tight {
  /** 从哪站、几点开出，哪条线往哪开 */
  station: string
  dep: number
  line: string
  toward: string
  /** 这一刻以后走出场馆，就赶不上它了 */
  at: number
  /** 从场馆走过去几分钟 */
  walk: number
  /** 最晚都得坐它的有多少人；占坐地铁的几成 */
  n: number
  share: number
}
export function tightest(model: Model, v: View): Tight | null {
  const pack = model.packs.networks[v.scenario.service],
    at = new Map<number, { n: number; top: number }>()
  v.demand.forEach((n, d) => {
    const t = v.cliffExit[d]
    if (n <= 0 || t < 0) return
    const k = at.get(t) ?? { n: 0, top: d }
    at.set(t, { n: k.n + n, top: n > v.demand[k.top] ? d : k.top })
  })
  const [t, k] = [...at].sort((a, b) => b[1].n - a[1].n)[0] ?? [],
    way = k && lastOf(model, v, k.top).plan
  if (t == null || !way?.legs.length) return null
  const leg = way.legs[0],
    stops = model.network(v.scenario).trips[leg.trip].stops,
    name = (i: number) => placeText(pack.stations[i].n)
  return {
    station: name(leg.from),
    dep: leg.dep,
    line: lineText(pack.lines[leg.line].n),
    toward: name(stops[stops.length - 1]),
    at: t,
    walk: way.walk,
    n: k.n,
    share: k.n / v.totals.demand,
  }
}
