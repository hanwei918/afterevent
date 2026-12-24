/** 返场为什么越往后越贵：最贵的那一首多出来的人，最晚都得坐哪一趟车。从推演结果里推，不写死 */
import { clock as hm } from '../../engine/network.ts'
import { lastOf } from './last.ts'
import type { Model } from '../state/scenario.ts'
import { about, afterText, lineText, placeText } from '../text/text.ts'
import type { View } from '../state/view.ts'

export interface Dear {
  /** 最晚都得坐它的那趟车：几点从哪站开，哪条线往哪开 */
  dep: number
  station: string
  line: string
  toward: string
  /** 最晚得坐它的一共多少人 */
  all: number
  /** 第 1 首、最贵那一首里，这批人各多了几个赶不上 */
  first: number
  more: number
  /** 占最贵那一首多出来的几成 */
  share: number
  /** 走出来时车已经开了的，比排队排不上的多 */
  late: boolean
}
/** a 是一首不加和加第 1 首，b 是最贵那首的前一首和这一首。末班卡在同一刻的片区算一批，和首屏「同一趟车」是同一种算法 */
export function dearOf(model: Model, a: [View, View], b: [View, View]): Dear | null {
  const [was, now] = b,
    at = new Map<number, number>()
  let sum = 0
  now.demand.forEach((n, d) => {
    const x = now.stranded[d] - was.stranded[d]
    if (n <= 0 || now.cliffExit[d] < 0) return
    sum += Math.max(0, x)
    at.set(now.cliffExit[d], (at.get(now.cliffExit[d]) ?? 0) + x)
  })
  const [t, more] = [...at].sort((x, y) => y[1] - x[1])[0] ?? []
  if (t == null || !more || more <= 0 || !sum) return null
  const ids = [...now.demand.keys()].filter((d) => now.demand[d] > 0 && now.cliffExit[d] === t),
    of = (xs: Float64Array) => ids.reduce((n, d) => n + xs[d], 0),
    top = ids.reduce((x, d) => (now.demand[d] > now.demand[x] ? d : x), ids[0]),
    way = lastOf(model, now, top).plan
  if (!way?.legs.length) return null
  const pack = model.packs.networks[now.scenario.service],
    leg = way.legs[0],
    stops = model.network(now.scenario).trips[leg.trip].stops
  return {
    dep: leg.dep,
    station: placeText(pack.stations[leg.from].n),
    line: lineText(pack.lines[leg.line].n),
    toward: placeText(pack.stations[stops[stops.length - 1]].n),
    all: of(now.demand),
    first: of(a[1].stranded) - of(a[0].stranded),
    more,
    share: more / sum,
    late: of(now.tooLate) - of(was.tooLate) > more / 2,
  }
}
/** 写在返场那一排下面的一句。add 是每一首多几个人，和格子里的数一样；n 是最贵的第几首 */
export function dearText(x: Dear, add: number[], n: number): string {
  const num = (k: number) => k.toLocaleString('zh-CN')
  if (x.share < 0.4) return `唱到第 ${n} 首最贵，多约 ${num(add[n - 1])} 人，散在好几趟末班上。`
  const train = `约 ${about(x.all)} 人最晚都得坐 ${hm(x.dep)} 的${afterText(x.line)}往${x.toward}。`,
    miss = `约 ${about(x.more)} 人${x.late ? '走出来时它已经开了' : '队排不完'}，所以最贵。`
  if (n > 1 && add[0] < add[n - 1] * 0.5 && x.first < Math.max(20, x.all * 0.005))
    return `${train}唱第 1 首，赶不上这趟的人没变多，全场只多约 ${num(add[0])} 人；唱到第 ${n} 首，又有${miss}`
  return `${train}唱到第 ${n} 首，又有${miss}`
}
