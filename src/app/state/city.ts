/** 全城散场时刻图这一页的状态和说法。数从 atlas.ts 来，这里只管「现在看哪一张、选中了谁、怎么说」 */
import { repin } from './axis.ts'
import { effect, signal } from '@preact/signals'
import { clock, type NetworkPack } from '../../engine/network.ts'
import {
  BANDS,
  byRing,
  groupsOf,
  lastOf,
  loadAtlas,
  ringName,
  stillOk,
  tally,
  type AtlasData,
  type Fact,
  type Pick,
} from '../analysis/atlas.ts'
import { canExtend, CITY, city, LATEST, page, type City } from './page.ts'
import { moveTo } from './move.ts'
import { MARKS } from '../map/atlas.ts'
import { spotId } from './spot.ts'
import { placeText } from '../text/text.ts'

/** 第一次翻到这一页才去取；没取到时是 'lost'，可以再点一次 */
export const atlas = signal<AtlasData | 'lost' | null>(null)
let asking: Promise<void> | null = null
export const openAtlas = (): Promise<void> =>
  (asking ??= loadAtlas()
    .then(
      (d) => {
        atlas.value = d
      },
      () => {
        atlas.value = 'lost'
      },
    )
    .finally(() => {
      asking = null
    }))

export { canExtend, LATEST }
/** 改几样。换到没算过延时的那几档，延时的开关跟着关掉 */
export function look(patch: Partial<City>) {
  const c = { ...city.peek(), ...patch },
    extended = c.extended && canExtend(c)
  // 只有延了末班的那一张拖得过 22:30
  city.value = { ...c, extended, at: c.at != null && !extended ? Math.min(LATEST, c.at) : c.at }
}
export const pickOf = (d: AtlasData, c: City): Pick => ({
  service: c.service,
  size: Math.max(0, d.sizes.indexOf(c.people)),
  extended: c.extended,
})
/** 点一条发现，地图切到它说的那一张 */
export const lookAt = (d: AtlasData, { look: x }: Fact) =>
  look({
    service: x.pick.service,
    people: d.sizes[x.pick.size],
    extended: !!x.pick.extended,
    at: x.at ?? null,
    stations: x.marks ?? [],
  })
export const isLooking = (d: AtlasData, c: City, { look: x }: Fact): boolean =>
  c.service === x.pick.service &&
  c.people === d.sizes[x.pick.size] &&
  c.extended === !!x.pick.extended &&
  c.at === (x.at ?? null) &&
  c.stations.join() === (x.marks ?? []).join()

/** 点到一个站：第一个放左边，第二个拿来比；再点别的，换掉第二个；点已经选中的，就拿掉 */
export function choose(had: string[], name: string): string[] {
  return had.includes(name) ? had.filter((x) => x !== name) : [...had.slice(0, 1), name]
}

/** 「5 千」「1 万」：人数只有这几档，写短一点 */
export const people = (n: number): string => (n >= 10000 ? `${n / 10000} 万` : `${n / 1000} 千`)
/** 六色各是几点到几点，最亮的在前 */
export const bandNames = (step: number): string[] =>
  BANDS.map((b, k) =>
    !k
      ? `不到 ${clock(BANDS[1])}`
      : k === BANDS.length - 1
        ? `${clock(b)} 及以后`
        : `${clock(b)} 到 ${clock(BANDS[k + 1] - step)}`,
  )
/** 每一档散场还有几个站来得及。从最早到 22:30；末班延了，22:30 还没完，就到一个都不剩为止。
 *  by 是这几个站各在哪一色，柱子照着分色 */
export const counts = (d: AtlasData, row: number[]): { t: number; n: number; by: number[] }[] =>
  Array.from(
    { length: (Math.max(LATEST, Math.max(...row) + d.step) - d.early) / d.step + 1 },
    (_, i) => d.early + i * d.step,
  ).map((t) => ({ t, n: stillOk(row, t), by: tally(row.filter((v) => v >= t)) }))
/** 网址里写的时刻可能比这一张图的最后一档还晚：图来了以后，退回最后一档 */
effect(() => {
  const d = atlas.value,
    c = city.value
  if (!d || d === 'lost' || c.at == null) return
  const all = counts(d, lastOf(d, pickOf(d, c))),
    end = all[all.length - 1].t
  if (c.at > end) city.value = { ...c, at: end }
})
/** 拖到 t 时怎么说 */
export const okText = (n: number): string => (n ? `${n} 个站还来得及` : '没有一个站来得及')
/** 播放从哪放到哪：从开始有站来不及的前一档，放到全灭 */
export function dimming(d: AtlasData, row: number[]): [number, number] {
  const c = counts(d, row),
    from = c.findIndex((x) => x.n < c[0].n),
    to = c.findIndex((x) => !x.n)
  return [c[Math.max(0, from - 1)].t, c[to].t]
}
/** 图上、卡片上怎么叫一个站：大家更熟的叫法优先，「首钢园」就是新首钢站 */
export const called = (station: string): string => MARKS.find((m) => m.station === station)?.as ?? placeText(station)
/** 点这条发现会切到哪一张，写在它右边 */
export function lookText(d: AtlasData, { look: x }: Fact): string {
  const n = d.sizes[x.pick.size],
    out = [
      ...(x.marks?.map(called) ?? []),
      ...(x.pick.service === 'weekday' ? ['工作日'] : []),
      ...(n !== CITY.people ? [`${people(n)}人`] : []),
      ...(x.pick.extended ? ['末班延时'] : []),
      ...(x.at != null ? [clock(x.at)] : []),
    ]
  return out.join(' ') || '全部时刻'
}

/** 小表：六圈各取居中的站，看人多了要早散多少 */
export const RINGS = [2, 3, 4, 5, 6, 7]
export function ringTable(d: AtlasData, service: City['service'], sizes = [10000, 30000, 60000]) {
  const by = sizes.map(
    (n) => new Map(groupsOf(lastOf(d, { service, size: d.sizes.indexOf(n) }), byRing(d)).map((g) => [g.name, g.mid])),
  )
  return { sizes, rows: RINGS.map((r) => ({ name: ringName(r), mids: by.map((m) => m.get(ringName(r)) ?? 0) })) }
}

/** 推演那一页最早只算到 20:30 散场 */
export const SOONEST = 20.5 * 60
/** 在这里办，几点散：拖到了某一刻就用那一刻，没拖就用这里最晚的那一刻 */
export const endAt = (d: AtlasData, c: City, i: number): number => Math.max(SOONEST, c.at ?? lastOf(d, pickOf(d, c))[i])
/** 按钮上写清照哪个时刻散：图上拖到了哪一刻就照那一刻，没拖就照这里最晚的 */
export function holdText(d: AtlasData, c: City, i: number): string {
  const end = endAt(d, c, i)
  if (c.at === end) return `照图上的 ${clock(end)}`
  return c.at == null && lastOf(d, pickOf(d, c))[i] === end ? `照最晚的 ${clock(end)}` : `${clock(end)} 散`
}
/** 图上拖到了某一刻，说清它和这里最晚那一刻是什么关系，两个时刻才不打架 */
export function nowText(at: number, last: number): string {
  const here = `图上正看 ${clock(at)} 散，这里`
  if (at > last) return `${here}来不及了`
  return at < last ? `${here}来得及，再晚 ${last - at} 分钟也行` : `${here}刚好来得及`
}
/** 在这个站旁边办一场，翻到推演那一页。人数、周末还是工作日、末班延没延，都照图上的。
 *  假设也用图上的那一套：在「依据」里改过的不带过去，不然图上说来得及，过去却说来不及 */
/** hall 是高德找到的场地；不给就在这个站旁边办 */
export function holdAt(d: AtlasData, pack: NetworkPack, name: string, hall?: string) {
  const c = city.peek(),
    i = d.stations.indexOf(name),
    { x, y } = pack.stations[i]
  const ok = moveTo(hall ?? spotId(x!, y!, `${placeText(name).replace(/站$/, '')}站附近`), {
    ...d.assume,
    attendance: c.people,
    service: c.service,
    end: endAt(d, c, i),
    ...(c.extended && { extend: Object.fromEntries(pack.lines.map((l) => [l.n, d.extend.minutes])) }),
  })
  // 从图上挑的时刻是新的一场，不是在原来那场上改
  if (ok) {
    repin()
    page.value = 'show'
  }
}
