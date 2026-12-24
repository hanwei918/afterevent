/** 北京哪儿都能当场馆：清单里常办活动的地方、地铁站旁边、自己给的坐标、高德找到的地方。
 *  五个场馆的车站和路程逐项核对过；这里的是按直线距离自动估的，用到时现拼 */
import { distKm } from '../../engine/plans.ts'
import type { NetworkPack } from '../../engine/network.ts'
import type { Packs, Venue } from './scenario.ts'

/** 常办活动、还没有逐项核对的地方，见 data/app/places.json，坐标的出处写在那里 */
export interface Place {
  id: string
  name: string
  full: string
  alias: string[]
  lng: number
  lat: number
  /** 座位数，有公开来源的才写，出处在 seats_source */
  seats?: number
  /** 没说来多少人时先按多少算，假设；没写就是 1 万 */
  size?: number
}

/** 凡是自动估的场馆，结果里都要带上这一句 */
export const AUTO_NOTE = '车站和路程是自动估的，没有现场核对'
/** 取直线 1.8 公里内最近的 4 个站，五个场馆也是在这个范围里挑的；一个都没有，就取 3 公里内最近的 2 个 */
const NEAR = { km: 1.8, n: 4 },
  FAR = { km: 3, n: 2 }
/** 离最近的站直线超过这么远，散场靠不上地铁，算不了 */
export const REACH = FAR.km
/** 走的路比直线长三成；挨着站也按 400 米算，从看台走出来到站口就有这么远。都是假设，和五个场馆没有公布路程时一样 */
const DETOUR = 1.3,
  LEAST = 400
/** 每分钟能放进站多少人。五个场馆里定过标的站照用那里的数，见 rated；别的站是假设，和五个场馆一样：一条线的站每小时 1 万，换乘站 1.5 万 */
const GATE = { one: 167, hub: 250 }
/** 没说来多少人时先按 1 万算。假设 */
const SIZE = 10000
/** 没核对过能坐多少人，只管填人数的上限：网页和问答都按容量的 1.25 倍封顶，正好 20 万 */
const ROOM = 160000

/** 汉字之间的空格去掉；两个英文词、数字之间留一个：「MAO Livehouse」不能连成一个词 */
export const closeUp = (x: string): string =>
  x.trim().replace(/\s+/g, (gap: string, i: number, all: string) => {
    const word = (c?: string) => /[A-Za-z0-9]/.test(c ?? '')
    return word(all[i - 1]) && word(all[i + gap.length]) ? ' ' : ''
  })
/** 名字会写进网址、印在单子上：只留中文、字母、数字和几个符号，最多 20 个字 */
export const spotName = (x: string): string =>
  closeUp(x.replace(/[^\s\u4e00-\u9fa5A-Za-z0-9·（）()-]/g, ''))
    .slice(0, 20)
    .trim() || '这个点'
/** 「三里屯（团结湖站旁）」：地方是人说的，位置按那个站算。单子上写全名；标题和地图上只写前面，另有一句说明按哪站算 */
const BESIDE = /^(.+)（([^（）]+)旁）$/
export const nearName = (place: string, station: string): string => `${place}（${station}旁）`.replace(/\s/g, '')
/** 「凤凰中心（昌平区）」：同名的有几处，名字后面带着区。标题和地图上也只写前面，区写在说明里 */
const WITHIN =
  /^(.+)（((?:东城|西城|朝阳|海淀|丰台|石景山|通州|顺义|昌平|大兴|房山|门头沟|怀柔|平谷|密云|延庆)区[^（）]*)）$/
export const shortName = (x: string): string => BESIDE.exec(x)?.[1] ?? WITHIN.exec(x)?.[1] ?? x
/** 自动估的场馆，标题下面那一句 */
export const autoNote = (name: string): string => {
  const at = BESIDE.exec(name)?.[2],
    area = WITHIN.exec(name)?.[2]
  return at ? `按${at}的位置算，${AUTO_NOTE}` : area ? `在${area}，${AUTO_NOTE}` : AUTO_NOTE
}
/** 编号就是「@经度,纬度,名字」，哪个线程拿到都能拼出同一个场馆。高德找到的点用 ~ 开头：坐标是高德的，不写进网址 */
export const spotId = (lng: number, lat: number, name: string, amap = false): string =>
  `${amap ? '~' : '@'}${+lng.toFixed(6)},${+lat.toFixed(6)},${spotName(name)}`
/** 北京市大致的范围 */
export const inBeijing = (lng: number, lat: number): boolean => lng > 115.4 && lng < 117.6 && lat > 39.4 && lat < 41.1

/** 离得最近的几个站，由近到远；km 是直线 */
export function stationsNear(net: NetworkPack, lng: number, lat: number): { i: number; name: string; km: number }[] {
  return net.stations
    .flatMap((x, i) => (x.x == null ? [] : [{ i, name: x.n, km: distKm(lng, lat, x.x, x.y!) }]))
    .sort((a, b) => a.km - b.km)
}

function read(packs: Packs, id: string): Place | undefined {
  const p = packs.places?.find((x) => x.id === id)
  if (p) return p
  const m = /^[@~](\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(.+)$/.exec(id)
  if (!m || !inBeijing(+m[1], +m[2]) || spotName(m[3]) !== m[3]) return undefined
  return { id, name: m[3], full: m[3], alias: [], lng: +m[1], lat: +m[2] }
}
/** 五个场馆旁边的站每分钟放多少人，同一个站不能换个场馆就换个数 */
const rated = (packs: Packs) =>
  new Map(packs.venues.filter((v) => !v.auto).flatMap((v) => v.access.map((a) => [a.station, a.gatePerMin] as const)))
function build(net: NetworkPack, p: Place, known: Map<string, number>): Venue | undefined {
  const all = stationsNear(net, p.lng, p.lat),
    near = all.filter((x) => x.km <= NEAR.km).slice(0, NEAR.n),
    use = near.length ? near : all.filter((x) => x.km <= FAR.km).slice(0, FAR.n)
  if (!use.length) return undefined
  return {
    id: p.id,
    name: p.name,
    full: p.full,
    alias: p.alias,
    lng: p.lng,
    lat: p.lat,
    capacity: ROOM,
    seats: p.seats,
    typical: { attendance: p.size ?? SIZE, end: 22 * 60, usual: 0 },
    access: use.map((x) => {
      const meters = Math.max(LEAST, Math.round(x.km * DETOUR * 100) * 10)
      return {
        station: x.name,
        meters,
        walk: Math.round(meters / 58),
        gatePerMin:
          known.get(x.name) ?? (net.lines.filter((l) => l.seq.includes(x.i)).length > 1 ? GATE.hub : GATE.one),
      }
    }),
    auto: true,
  }
}
/** 高德步行规划给的路程，用不用得上：有公布数字的站仍按公布的；和直线估计差得离谱的多半是绕了封闭道路，也不换 */
export const fairWalk = (a: Venue['access'][number], meters?: number): meters is number =>
  !!meters && !a.measured && meters > a.meters * 0.6 && meters < a.meters * 2.5

/** 按编号找场馆。自动估的第一次用到时拼出来，记进 packs.venues，之后就和五个场馆一样按编号查。
 *  附近 3 公里没有地铁站的，散场靠不上地铁，拼不出来 */
export function venueIn(packs: Packs, id: string): Venue | undefined {
  const hit = packs.venues.find((x) => x.id === id)
  if (hit) return hit
  const p = read(packs, id),
    v = p && build(packs.networks.weekend, p, rated(packs))
  if (v) packs.venues.push(v)
  return v
}
