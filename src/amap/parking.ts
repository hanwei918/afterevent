/** 场馆周边能当上客点的停车场。网页、命令行和 MCP Server 共用 */
import type { AmapRest, LngLat, Nearby } from './rest.ts'

/** 公共停车场、专用停车场、换乘停车场 */
const TYPES = '150903|150904|150905'
/** 搜索类接口的月额度少，最多翻到第三页 */
const PAGES = 3
export interface Parking extends Nearby {
  /** 从场馆走过去约几分钟 */ walk: number
}
/** 酒店、餐馆、公寓、商场自己的停车场：多半不借，地方也小，列在「其他停车场」里 */
export const isOther = (name: string): boolean =>
  /酒店|宾馆|饭店|旅馆|公寓|大厦|写字楼|餐|菜|火锅|酒楼|烤鸭|咖啡|商场|商城|商厦|购物|超市|百货|广场店|小区|家园|公馆/.test(
    name,
  )

/** 大巴只能停地面：高德写明是地面的排前面，没写的排后面，地下的不要。酒店、公寓、餐馆自己的多半借不到，同一类里也往后放。
 *  looked 是一共看了几个 */
export async function parkingNear(
  rest: AmapRest,
  at: LngLat,
  pace: number,
  max = 6,
  signal?: AbortSignal,
): Promise<{ list: Parking[]; ground: number; looked: number }> {
  const seen = new Set<string>(),
    all: Nearby[] = []
  let looked = 0
  const flat = (p: Nearby) => /地面/.test(p.parking),
    count = () => all.filter(flat).length
  for (let page = 1; page <= PAGES; page++) {
    const got = await rest.around(at, TYPES, 1500, signal, page)
    looked += got.length
    for (const p of got) {
      if (!p.name || seen.has(p.name) || /出入口|入口|出口|充电|非机动|自行车/.test(p.name)) continue
      seen.add(p.name)
      if (!/地下/.test(p.parking + p.name) || flat(p)) all.push(p)
    }
    if (count() >= max || got.length < 25) break
  }
  const rank = (p: Nearby) => (flat(p) ? 0 : 2) + (isOther(p.name) ? 1 : 0)
  return {
    list: all
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, max)
      .map((p) => ({ ...p, walk: Math.max(3, Math.round((p.meters * 1.3) / pace)) })),
    ground: count(),
    looked,
  }
}
/** 上客点还没定的时候，行车时间先从哪起步：排在最前面、高德写明是地面的那个，算到它的车辆入口。
 *  从场地正中间起步不作数：高德要先绕出园区，近的几站会凭空慢十几分钟 */
export function yardOf(x: { list: Parking[] }): { name: string; lng: number; lat: number; walk: number } | null {
  const p = x.list.find((y) => /地面/.test(y.parking))
  if (!p) return null
  const [lng, lat] = p.gate ?? p.at
  return { name: p.name, lng, lat, walk: p.walk }
}
/** 从哪起步，一句话，句末不带句号。say 是场馆边上找到的停车场，没找到是 null */
export const startSay = (yard: { name: string } | null): string =>
  yard
    ? `上客点还没定，高德的时间先从「${yard.name}」入口算，能不能停大巴要问场地方`
    : '上客点还没定，高德的时间先从场馆正中间算，会偏慢'
/** 一句说明；都是地面的就不用说 */
export const parkingNote = (x: { list: Parking[]; ground: number; looked: number }): string | undefined =>
  !x.looked
    ? '1.5 公里内没查到停车场'
    : !x.ground
      ? `最近 ${x.looked} 个里没有写明是地面的${x.list.length ? '，下面这几个高德没写是地面还是地下，要去现场看' : ''}`
      : x.list.length > x.ground
        ? `前 ${x.ground} 个是地面停车场，后面的高德没写是地面还是地下`
        : undefined
