/** 同一场演出办在哪儿能散得更晚：读全城散场时刻图里算好的数，不推演。网页「全城」那一页是同一份，见 src/app/analysis/atlas.ts */
import {
  byRing,
  groupsOf,
  lastOf,
  lastText,
  loadAtlas,
  rangeOf,
  spanText,
  stillOk,
  versus,
  type AtlasData,
  type Pick,
} from '../app/analysis/atlas.ts'
import type { Packs, Service, Venue } from '../app/state/scenario.ts'
import { stationsNear, venueIn } from '../app/state/spot.ts'
import { placeText } from '../app/text/text.ts'
import { clock as hm } from '../engine/network.ts'

/** 按哪个站看。「全城」那一页把首钢园标在新首钢站，别处都取离得最近的站 */
const DOOR: Record<string, string> = { shougang: '新首钢' }
/** 图上的时刻都按紧挨着车站算。离最近的站直线超过这么多公里的，不拿来排先后 */
const FAR = 1.5

interface Door {
  name: string
  /** 按哪个站看，数据里的原名；at 是它在图里排第几个 */
  station: string
  at: number
  /** 最晚几点散，分钟；0 是图上最早那一档都来不及 */
  last: number
}
function doorOf(d: AtlasData, packs: Packs, v: Venue, pick: Pick): Door | null {
  const [x] = stationsNear(packs.networks.weekend, v.lng, v.lat),
    station = DOOR[v.id] ?? x.name,
    at = d.stations.indexOf(station)
  return at < 0 || (x.km > FAR && !DOOR[v.id]) ? null : { name: v.name, station, at, last: lastOf(d, pick)[at] }
}
const st = (n: string) => (/站$/.test(placeText(n)) ? placeText(n) : `${placeText(n)}站`)
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join('、')}和${xs[xs.length - 1]}` : (xs[0] ?? ''))
/** 「1 万人」「5,000 人」 */
const crowd = (n: number) => (n >= 10000 ? `${n / 10000} 万人` : `${n.toLocaleString('zh-CN')} 人`)

export interface Want {
  /** 要比的几处；空的就看全城 */
  venues: Venue[]
  attendance?: number
  service?: Service
  /** 这个时刻散，全城还有几个站来得及 */
  end?: number
}
export async function whereText(packs: Packs, q: Want): Promise<{ text: string; data: unknown }> {
  const d = await loadAtlas(),
    ask = q.attendance ?? 10000,
    // 只算了四档人数，挑最近的一档
    people = [...d.sizes].sort((a, b) => Math.abs(Math.log(a / ask)) - Math.abs(Math.log(b / ask)))[0],
    pick: Pick = { service: q.service ?? 'weekend', size: d.sizes.indexOf(people) },
    row = lastOf(d, pick),
    t = (v: number) => lastText(d, v),
    sets = `换 ${d.doubt.length} 组假设`,
    head = `${pick.service === 'weekend' ? '周末' : '工作日'}，${crowd(people)}的场`,
    near = people === ask ? '' : `人数只算了 ${d.sizes.map(crowd).join('、')}几档，按最近的 ${crowd(people)}看。`,
    // 离站远的场地要再早散多久，和「全城」页的小字一样
    more = Math.round(900 / (d.assume.pace ?? 58) / 5) * 5,
    rule = `「最晚」是说这时候散，坐地铁的人还有 ${Math.round((1 - d.goal) * 100)}% 到得了家。场地都按紧挨着车站算，离站 1 公里，要再早散约 ${more} 分钟。只看地铁，没管那里坐不坐得下。数是仿真估算。`,
    known = [...packs.venues.filter((v) => !v.auto), ...(packs.places ?? []).flatMap((p) => venueIn(packs, p.id) ?? [])]
      .flatMap((v) => doorOf(d, packs, v, pick) ?? [])
      .sort((a, b) => b.last - a.last),
    out = (xs: Door[]) =>
      xs.map((x) => ({ place: x.name, station: placeText(x.station), latest_end: x.last ? hm(x.last) : null }))

  if (q.end != null) {
    const n = stillOk(row, q.end),
      still = known.filter((x) => x.last >= q.end!),
      span = spanText(d, pick, q.end)
    return {
      text: `${near}${head}，${hm(q.end)} 散：把它挨个搬到 ${row.length} 个地铁站旁边算过，${n ? `${n} 个站还来得及` : '没有一个站来得及'}${span ? `（${span}）` : ''}。${
        still.length
          ? `常办活动的地方里，还来得及的有${list(still.slice(0, 6).map((x) => x.name))}${still.length > 6 ? `等 ${still.length} 处` : ''}。`
          : n
            ? '常办活动的地方都来不及了。'
            : `最晚的站也只到 ${t(Math.max(...row))}。`
      }${rule}`,
      data: { attendance: people, end: hm(q.end), stations: row.length, ok: n, places: out(still) },
    }
  }

  if (q.venues.length) {
    const got = q.venues.map((v) => ({ v, x: doorOf(d, packs, v, pick) })),
      far = got.filter((g) => !g.x).map((g) => g.v.name),
      xs = got.flatMap((g) => g.x ?? []).sort((a, b) => b.last - a.last),
      // 说的本来就是车站的，不再写一遍按哪个站算
      call = (x: Door) => (x.name === `${st(x.station)}附近` ? `${st(x.station)}旁边` : x.name),
      each = xs
        .map((x) => `${call(x)}${call(x) === x.name ? `（按${st(x.station)}旁边算）` : ''}最晚 ${t(x.last)} 散`)
        .join('，'),
      skip = far.length ? `${list(far)}离最近的车站太远，图上没有。` : ''
    if (!xs.length) return { text: `${skip}直接在那里推演一场，例如「${far[0]} 1 万人 22:00 散场」。`, data: null }
    let than = ''
    if (xs.length === 1) {
      const span = rangeOf(d, pick, xs[0].at)
      than = `${span ? `${sets}，在 ${t(span[0])} 到 ${t(span[1])} 之间。` : ''}${row.length} 个站里，比它晚的有 ${row.filter((v) => v > xs[0].last).length} 个，比它早的有 ${row.filter((v) => v < xs[0].last).length} 个。`
    } else {
      const [a, b] = [xs[0], xs[xs.length - 1]],
        { gap, songs, range } = versus(d, pick, a.at, b.at)
      than =
        gap === 0
          ? `${xs.length > 2 ? '几' : '两'}处一样。`
          : `${xs.length > 2 ? `${call(a)}和${call(b)}` : ''}${gap == null ? '' : `差 ${gap} 分钟，约 ${songs} 首歌。`}${range && range[0] !== range[1] ? `${sets}，差 ${range[0]} 到 ${range[1]} 分钟。` : ''}`
    }
    return { text: `${near}${head}：${each}。${than}${skip}${rule}`, data: { attendance: people, places: out(xs) } }
  }

  // 排在两头的各说两档，时刻一样的归到一起
  const times = [...new Set(known.map((x) => x.last))],
    two = (xs: number[]) =>
      xs.map((v) => `${list(known.filter((x) => x.last === v).map((x) => x.name))}（${t(v)}）`).join('，再是'),
    rings = new Map(groupsOf(row, byRing(d)).map((g) => [g.name, g.mid])),
    ring = (n: string) => `${n} ${t(rings.get(n) ?? 0)}`
  return {
    text: `${near}${head}，挨个搬到 ${row.length} 个地铁站旁边算过。常办活动的地方里，能散得最晚的是${two(times.slice(0, 2))}；最早就得散的是${two(times.slice(-2).reverse())}。越往外越早，每圈取居中的站：${['二环内', '三环到四环', '五环到六环', '六环外'].map(ring).join('，')}。${rule}网页「全城」那一页能逐个站看；要比两处，说「首钢园和工体哪个能散得更晚」。`,
    data: { attendance: people, stations: row.length, places: out(known) },
  }
}
