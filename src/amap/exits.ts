/** 高德里的地铁站口。名字拆成站名和哪个口，对上我们的车站，再挑离得近的。位置只在内存里，不写进网址和单子 */
import { distKm } from '../engine/plans.ts'
import type { LngLat, Nearby, Poi } from './rest.ts'

/** 地铁站出入口的分类码 */
export const EXIT_TYPE = '150501'
/** 找站口找多远：五个场馆的车站都在这个范围里，一页放得下 */
export const EXIT_REACH = 2000

export interface Exit {
  /** 「D 东南口」 */ name: string
  at: LngLat
}
/** 「某某地铁站D东南口」「某某(地铁站)D东南口」「某某站A1口」拆成站名和口。
 *  没写编号的「出入口」、停用的、只有电梯的不要：指给人看的得是一个找得到的口 */
export function splitExit(name: string): { station: string; exit: string } | null {
  const x = name.normalize('NFKC').replace(/\s/g, '')
  if (/暂停|关闭|未开|停用|封闭|装修|施工|电梯/.test(x)) return null
  const m =
    /^(.+?)(?:\(地铁站\)|地铁站|站)[-·(]?([A-Z]\d{0,2})([东南西北]{0,2})(?:出入口|出口|入口|口)\)?(?:\(.*\))?$/.exec(x)
  return m && { station: m[1], exit: `${m[2]} ${m[3]}口` }
}
/** 站名去掉括号里的线名和末尾的「站」再比 */
const bare = (n: string): string => n.replace(/[（(].*[)）]/g, '').replace(/站$/, '')
export interface Stop {
  name: string
  at: LngLat
}
const km = (a: LngLat, b: LngLat): number => distKm(a[0], a[1], b[0], b[1])

/** 一页站口分到各站名下。同名的两个站（大钟寺、木樨地），归离得近的那个；离站中心一公里以外的不算 */
export function exitsBy(list: Nearby[], stops: Stop[]): Map<string, Exit[]> {
  const out = new Map<string, Exit[]>()
  for (const p of list) {
    const x = splitExit(p.name),
      [s] = stops.filter((s) => x && bare(s.name) === bare(x.station)).sort((a, b) => km(a.at, p.at) - km(b.at, p.at))
    if (!x || !s || km(s.at, p.at) > 1) continue
    const had = out.get(s.name) ?? []
    if (!had.some((y) => y.name === x.exit)) out.set(s.name, [...had, { name: x.exit, at: p.at }])
  }
  return out
}
/** 直线最近的两个口。走起来谁近，要再问高德 */
export const nearTwo = (from: LngLat, exits: Exit[]): Exit[] =>
  [...exits].sort((a, b) => km(from, a.at) - km(from, b.at)).slice(0, 2)
/** 场馆跟前的检票口。只有鸟巢在高德里标了 */
export const ticketGates = (list: Poi[], venue: LngLat): LngLat[] =>
  list.filter((p) => /检票口/.test(p.name) && km(p.at, venue) < 0.5).map((p) => p.at)
