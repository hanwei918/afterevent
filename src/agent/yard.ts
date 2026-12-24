/** 上客点没定的时候，从哪起步。查行车时间、找上客点和配方案的高德复核用同一处，免得两个答案对不上 */
import type { AmapRest } from '../amap/rest.ts'
import { parkingNear, yardOf, type Parking } from '../amap/parking.ts'
import type { Scenario, Venue } from '../app/state/scenario.ts'

export type Yard = NonNullable<ReturnType<typeof yardOf>>
type Near = Awaited<ReturnType<typeof parkingNear>>
/** 一个场馆只问一次高德，只留在内存里 */
const known = new WeakMap<AmapRest, Map<string, Promise<Near>>>()
export function lotsOf(
  rest: AmapRest,
  v: Venue,
  s: Pick<Scenario, 'pace'>,
  /** 真去问高德时才报一声 */ ask?: () => void,
): Promise<Near> {
  const m = known.get(rest) ?? new Map<string, Promise<Near>>()
  known.set(rest, m)
  const key = `${v.id}|${s.pace}`
  let p = m.get(key)
  if (!p) {
    ask?.()
    p = parkingNear(rest, [v.lng, v.lat], s.pace)
    m.set(key, p)
    // 没查成的不记着，下次再问
    p.catch(() => m.delete(key))
  }
  return p
}
/** 场馆边上高德写明是地面的停车场入口；没找到、没查成都是 null，从场馆正中间算 */
export const yardFor = (rest: AmapRest, v: Venue, s: Pick<Scenario, 'pace'>, ask?: () => void): Promise<Yard | null> =>
  lotsOf(rest, v, s, ask).then(yardOf, () => null)
/** 停车场名字对得上的那一个 */
export function lotNamed(list: Parking[], q: string): Yard | null {
  const k = q.replace(/[（(].*?[)）]|\s|的|入口|门口/g, ''),
    p = k.length > 1 ? list.find((x) => x.name.replace(/\s/g, '').includes(k) || k.includes(x.name)) : undefined
  if (!p) return null
  const [lng, lat] = p.gate ?? p.at
  return { name: p.name, lng, lat, walk: p.walk }
}
