/** 还赶不上的人都去叫网约车，上车点几分钟接得完。三个数都是假设，没有实测；车位和每辆停多久可以自己填 */
import type { Scenario } from '../state/scenario.ts'
import { about, at } from '../text/text.ts'

/** 一辆车平均坐几个人：问答里说每车 2 到 3 人，取中间 */
export const CAB_LOAD = 2.5
/** 上车点同时停几辆、每辆从进车位到开走几分钟 */
export const CAB_BAYS = 30
export const CAB_MIN = 2
/** 超过这么多分钟，一个上车点就算接不完 */
const LONG = 60

export interface Cabs {
  people: number
  runs: number
  bays: number
  /** 每辆停几分钟 */ each: number
  minutes: number
  /** 车位和分钟数是不是自己填的 */
  own: boolean
}
export function cabsOf(people: number, s: Pick<Scenario, 'cabBays' | 'cabMin'>): Cabs {
  const bays = s.cabBays ?? CAB_BAYS,
    each = s.cabMin ?? CAB_MIN,
    runs = Math.ceil(people / CAB_LOAD)
  return {
    people,
    runs,
    bays,
    each,
    minutes: Math.ceil((runs * each) / bays),
    own: s.cabBays != null || s.cabMin != null,
  }
}
const spell = (n: number) => (n < 20 ? `${n} 分钟` : `${Math.round(n / 5) * 5} 分钟`)
/** 一个上车点放不放得完 */
export const cabsJam = (c: Cabs): boolean => c.minutes > LONG
/** 几个上车点才压得进一小时 */
export const cabsPoints = (c: Cabs): number => Math.ceil(c.minutes / LONG)
/** 放不完怎么办：三处以内多设几处，再多就别指望网约车 */
export const cabsWay = (c: Cabs): string =>
  cabsPoints(c) > 3 ? '网约车接不完，先谈提前散、地铁延时' : `要设 ${cabsPoints(c)} 处，或先谈提前散、地铁延时`
/** 「约 360 车次，30 个车位约 25 分钟接完，约 23:35」。from 是什么时候开始接 */
export const cabsSay = (c: Cabs, from?: number): string =>
  `都叫网约车约 ${about(c.runs)} 车次，${c.bays} 个车位要约 ${spell(c.minutes)}${
    cabsJam(c)
      ? `，一个上车点放不完：${cabsWay(c)}`
      : from == null
        ? '接完'
        : `，${at(from)} 起接，${at(from + c.minutes)} 前后接完`
  }`
/** 前提，写在旁边一次就够 */
export const cabsBasis = (c: Cabs): string =>
  `按每车 ${CAB_LOAD} 人、${c.bays} 个车位、每辆停 ${c.each} 分钟${c.own ? '' : '，都是假设'}`
