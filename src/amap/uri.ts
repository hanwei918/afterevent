/** 高德 URI API：不用 Key，点开就是高德的网页，手机上装了高德地图会跳过去。参数照官方文档，
 *  路线见 lbs.amap.com/api/uri-api/guide/travel/route，搜索见 lbs.amap.com/api/uri-api/guide/search/search。
 *  路线只有驾车、公交、步行、骑行四种，没有打车；也不能写几点出发，都按点开的那一刻算 */
export interface UriPoint {
  name: string
  lng: number
  lat: number
}
const p = (x: UriPoint) => `${x.lng.toFixed(6)},${x.lat.toFixed(6)},${encodeURIComponent(x.name)}`
const route = (from: UriPoint | null, to: UriPoint, mode: 'car' | 'bus', policy: number, via?: UriPoint) =>
  `https://uri.amap.com/navigation?from=${from ? p(from) : ''}&to=${p(to)}${via ? `&via=${p(via)}` : ''}&mode=${mode}&policy=${policy}&src=afterevent&callnative=1`
/** 避开拥堵。from 留空时，手机上会从当前位置出发；电脑上打开要自己填起点。via 是绕开散场人流的途经点，高德只收一个 */
export const driveUri = (from: UriPoint | null, to: UriPoint, via?: [number, number] | null): string =>
  route(from, to, 'car', 1, via ? { name: '绕开散场人流', lng: via[0], lat: via[1] } : undefined)
/** 公交路线。末班地铁过后用 noMetro：只要不坐地铁的走法 */
export const busUri = (from: UriPoint | null, to: UriPoint, noMetro = false): string =>
  route(from, to, 'bus', noMetro ? 3 : 0)
/** 从场馆坐地铁公交到某一站。车站的坐标就是高德的坐标系 */
export const stationUri = (from: UriPoint, st: { n: string; x: number | null; y: number | null }): string | null =>
  st.x == null || st.y == null
    ? null
    : busUri(from, { name: `${st.n.replace(/\(.*\)/, '')}${/站$/.test(st.n) ? '' : '地铁站'}`, lng: st.x, lat: st.y })
/** 搜一个词。带上地名，电脑上也搜得到那附近：中心点这个参数只在手机上管用 */
export const searchUri = (word: string, at?: { lng: number; lat: number }): string =>
  `https://uri.amap.com/search?keyword=${encodeURIComponent(word)}${at ? `&center=${at.lng.toFixed(6)},${at.lat.toFixed(6)}` : ''}&city=110000&view=map&src=afterevent&callnative=1`
