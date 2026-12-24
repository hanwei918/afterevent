/** 全城散场时刻：同样一场演出，办在哪个地铁站旁边能散得更晚。
 *  数在 data/app/atlas.json，离线算好，按什么口径算的写在那个文件开头；这里只读，不推演 */
import { distKm } from '../../engine/plans.ts'
import { clock, type NetworkPack } from '../../engine/network.ts'
import type { Scenario, Service } from '../state/scenario.ts'
import { about } from '../text/text.ts'

/** 延时以后：平均每处还有多少人赶不上，几个站达标 */
export interface Better {
  left: number
  ok: number
}
export interface AtlasData {
  /** 达标线：打算坐地铁的人里，赶不上的不超过这个比例 */
  goal: number
  /** 几分钟一档，最早看到几点散场 */
  step: number
  early: number
  /** 算了几档人数 */
  sizes: number[]
  /** 算的时候用的假设，和 scenario.ts 的 DEFAULTS 一样 */
  assume: Partial<Scenario>
  /** 下面每个数组都按这个车站顺序，和路网包里的顺序一样 */
  stations: string[]
  /** [第几档人数][车站]：最晚几点散场，分钟。0 是 early 散都来不及 */
  last: Record<Service, number[][]>
  /** 换着用的几组假设，和每组各算出来的最晚时刻，都是周末 1 万人 */
  guesses: Partial<Scenario>[]
  doubt: number[][]
  /** 人最多的那一档最吃进站快慢：放行速度取假设的下限、上限各算一遍，周末 end 散场还有几个站达标 */
  big: { end: number; gate: Partial<Scenario>[]; ok: number[] }
  /** 在几环里：2 是二环以内，6 是五环和六环之间，7 是六环以外 */
  ring: number[]
  /** 末班车延时的好处：周末 1 万人，end 散场 */
  extend: {
    minutes: number
    end: number
    /** 打算坐地铁的人 */
    people: number
    /** 不延时，平均每处有多少人赶不上 */
    none: number
    /** 每处各挑对它最管用的一条线延；一起延 lines 这几条；全网都延 */
    own: Better
    few: Better & { lines: string[] }
    net: Better
    /** 只延这一条线，平均每处少几个人赶不上，从多到少 */
    lines: { line: string; less: number }[]
    /** 全网都延以后，各站最晚几点 */
    last: number[]
  }
}
/** 网页打开这一页时才去取，不拖慢首屏。命令行和测试直接 import 那个 JSON 就行 */
export const loadAtlas = async (): Promise<AtlasData> =>
  (await import('../../../data/app/atlas.json')).default as unknown as AtlasData

/** 看哪一张：周末还是工作日，第几档人数；extended 是所有线路末班都延了 30 分钟，只有周末 1 万人这一张 */
export interface Pick {
  service: Service
  size: number
  extended?: boolean
}

/** 各站最晚几点散场 */
export const lastOf = (d: AtlasData, p: Pick): number[] => (p.extended ? d.extend.last : d.last[p.service][p.size])
/** t 这个时刻散场，还有几个站来得及 */
export const stillOk = (row: number[], t: number): number => row.reduce((n, v) => n + (v >= t ? 1 : 0), 0)
/** 拖时间用：从全都来得及，到一个都来不及，每一档还剩几个站 */
export function fading(d: AtlasData, row: number[]): { t: number; n: number }[] {
  const out: { t: number; n: number }[] = []
  for (let t = Math.max(d.early, Math.min(...row)); !out.length || out[out.length - 1].n > 0; t += d.step)
    out.push({ t, n: stillOk(row, t) })
  return out
}

/** 图上分几色：每一色从几点起，到下一色为止。各档人数用同一把尺，换一档才看得出早了多少 */
/** 最后一色只有末班延了才用得上 */
export const BANDS = [0, 21 * 60, 21.5 * 60, 21.75 * 60, 22 * 60, 22.25 * 60, 22.5 * 60]
export const bandOf = (v: number): number => BANDS.filter((b) => v >= b).length - 1
/** 每一色有几个站，画图例用 */
export const tally = (row: number[]): number[] => BANDS.map((_, k) => row.filter((v) => bandOf(v) === k).length)

/** 中位数：一半的站比它晚，一半比它早。个数是双数时取靠早的那个，免得冒出没算过的时刻 */
const middle = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]
export interface Group {
  name: string
  /** 有哪些车站，最晚的在前 */
  stations: number[]
  /** 中位数，和最早、最晚的一处 */
  mid: number
  first: number
  last: number
}
/** 按区、按环、按线归拢，散得晚的组在前。换乘站在它经过的每条线里都算 */
export function groupsOf(row: number[], names: (station: number) => string[]): Group[] {
  const by = new Map<string, number[]>()
  row.forEach((_, i) => {
    for (const n of names(i)) by.set(n, [...(by.get(n) ?? []), i])
  })
  return [...by]
    .map(([name, xs]) => {
      const stations = xs.sort((a, b) => row[b] - row[a]),
        v = stations.map((i) => row[i])
      return { name, stations, mid: middle(v), first: v[v.length - 1], last: v[0] }
    })
    .sort((a, b) => b.mid - a.mid || b.last - a.last || b.stations.length - a.stations.length)
}
export const ringName = (r: number): string =>
  r > 6 ? '六环外' : r > 2 ? `${'二三四五六'[r - 3]}环到${'二三四五六'[r - 2]}环` : '二环内'
export const byRing = (d: AtlasData) => (i: number) => [ringName(d.ring[i])]
export const byDistrict = (d: AtlasData, district: Record<string, string>) => (i: number) => [district[d.stations[i]]]
export const byLine = (pack: NetworkPack) => {
  const on = pack.stations.map((): string[] => [])
  for (const l of pack.lines) for (const i of new Set(l.seq)) on[i].push(l.n)
  return (i: number) => on[i]
}

/** 换着假设算过的只有周末 1 万人这一张，别的几张没有范围可说 */
const varied = (d: AtlasData, p: Pick) => p.service === 'weekend' && !p.extended && d.sizes[p.size] === 10000
/** 换着几组假设各算一遍，这个站最早、最晚落在几点。没换着算过的那几张是 null */
export function rangeOf(d: AtlasData, p: Pick, i: number): [number, number] | null {
  const v = d.doubt.map((x) => x[i])
  return varied(d, p) ? [Math.min(...v), Math.max(...v)] : null
}
/** 同样这几组假设，t 散场最少、最多剩几个站来得及 */
export function okRange(d: AtlasData, t: number): [number, number] {
  const n = d.doubt.map((x) => stillOk(x, t))
  return [Math.min(...n), Math.max(...n)]
}
/** 图上写「还有几个站来得及」时跟在后面的范围。6 万人那一档只有 big 那一刻换过站口放行的快慢；没算过的是 null */
export function spanText(d: AtlasData, p: Pick, t: number): string | null {
  const sets = varied(d, p),
    gate = !p.extended && p.service === 'weekend' && d.sizes[p.size] === 60000 && t === d.big.end
  if (!sets && !gate) return null
  const [lo, hi] = sets ? okRange(d, t) : d.big.ok
  return lo === hi ? null : `${sets ? `换 ${d.doubt.length} 组假设` : '站口放行最慢到最快'}，${lo} 到 ${hi} 个`
}
/** 谁早谁晚靠不靠得住：默认假设下差 gap 分钟以上的两个站有几对，其中几对换到某一组假设就反过来 */
export function turns(d: AtlasData, gap: number): { pairs: number; turned: number } {
  const row = lastOf(d, { service: 'weekend', size: d.sizes.indexOf(10000) })
  let pairs = 0,
    turned = 0
  row.forEach((a, i) =>
    row.forEach((b, j) => {
      if (!b || a - b < gap) return
      pairs++
      if (d.doubt.some((x) => x[i] < x[j])) turned++
    }),
  )
  return { pairs, turned }
}

/** 一首歌连说话按几分钟算 */
export const SONG = 5
/** 同一场，办在 a 比办在 b 能晚散几分钟、多唱几首。有一处 early 散都来不及，就没法说差几分钟，gap 是 null。
 *  range 是换几组假设最少差多少、最多差多少；没换着算过的那几张、有一组没法比的，是 null */
export function versus(d: AtlasData, p: Pick, a: number, b: number) {
  const row = lastOf(d, p),
    gap = row[a] && row[b] ? row[a] - row[b] : null,
    gaps = d.doubt.map((x) => x[a] - x[b])
  return {
    gap,
    songs: gap == null ? null : Math.floor(Math.abs(gap) / SONG),
    range:
      varied(d, p) && d.doubt.every((x) => x[a] && x[b]) ? ([Math.min(...gaps), Math.max(...gaps)] as const) : null,
  }
}

/** 离这个地方最近的车站；km 以内没有就是 null。鼠标指到哪、点到哪，都靠它找站 */
export function nearest(pack: NetworkPack, lng: number, lat: number, km = 2.5): number | null {
  let best: number | null = null,
    near = km
  pack.stations.forEach(({ x, y }, i) => {
    const far = x == null || y == null ? Infinity : distKm(lng, lat, x, y)
    if (far < near) [best, near] = [i, far]
  })
  return best
}

/** 时刻怎么写。0 是 early 散都来不及 */
export const lastText = (d: AtlasData, v: number): string => (v ? clock(v) : `不到 ${clock(d.early)}`)

/** 图下面那行小字：按什么算的，图上的颜色在什么条件下才作数 */
export function noteOf(d: AtlasData): string {
  const { metroShare = 0, visitorShare = 0, clearMin = 0, lastMile = 0, pace = 1 } = d.assume,
    pct = (x: number) => `${Math.round(x * 100)}%`,
    // 直线 1 公里按 1.3 倍算路程，比紧挨着站（400 米）多走的
    more = Math.round(900 / pace / 5) * 5
  return `仿真估算。「最晚」是说这时候散场，坐地铁的人还有 ${pct(1 - d.goal)} 到得了家，${d.step} 分钟一档。假设 ${pct(metroShare)} 的观众坐地铁，${pct(visitorShare)} 的观众从外地来、回市区的酒店，场馆 ${clearMin} 分钟走空，坐到离家 ${lastMile} 公里以内就算到得了家。场地都按紧挨着车站算；离站 1 公里要多走一段，得再早散约 ${more} 分钟。`
}

/** 一条发现：标题一句，正文写全数字和条件；look 是点它时地图该切到哪一张、指给人看哪几个站 */
export interface Fact {
  head: string
  text: string
  look: { pick: Pick; at?: number; marks?: string[] }
}
/** 从数据里读出来的几条发现。数字全是现取的，数据重算以后不用改字；说法站不站得住，有测试看着 */
export function factsOf(d: AtlasData): Fact[] {
  const small = d.sizes.indexOf(5000),
    ten = d.sizes.indexOf(10000),
    thirty = d.sizes.indexOf(30000),
    sixty = d.sizes.indexOf(60000),
    pick = (size: number, service: Service = 'weekend'): Pick => ({ service, size }),
    row = lastOf(d, pick(ten)),
    week = lastOf(d, pick(ten, 'weekday')),
    large = lastOf(d, pick(sixty)),
    all = d.stations.length,
    sets = `换 ${d.doubt.length} 组假设`,
    top = Math.max(...row),
    tops = d.doubt.map((x) => Math.max(...x)),
    at = (n: string) => d.stations.indexOf(n),
    mid = (size: number, ring: number) => middle(lastOf(d, pick(size)).filter((_, i) => d.ring[i] === ring)),
    t = (v: number) => lastText(d, v),
    same = (a: number[], b: number[]) => a.filter((v, i) => v === b[i]).length,
    // 工体和首钢园都办过大型演出，站就在门口
    vs = versus(d, pick(ten), at('工人体育场'), at('新首钢')),
    { big, extend: e } = d,
    [few, many] = okRange(d, 22 * 60),
    wide = middle(
      d.stations.flatMap((_, i) => {
        const [lo, hi] = rangeOf(d, pick(ten), i)!
        return lo ? [hi - lo] : []
      }),
    ),
    { pairs, turned } = turns(d, 20)
  return [
    {
      head: `一万人的场，过了 ${t(top)}，哪个站旁边都来不及`,
      text: `周末，把 1 万人的演出挨个搬到 ${all} 个地铁站旁边。22:00 散，${stillOk(row, 22 * 60)} 个站能让 95% 坐地铁的人到家；22:15 剩 ${stillOk(row, 22.25 * 60)} 个；${t(top + d.step)} 一个都没有。${sets}，22:00 剩 ${few} 到 ${many} 个，最晚的站撑到 ${t(Math.min(...tops))} 到 ${t(Math.max(...tops))}。`,
      look: { pick: pick(ten), at: 22 * 60 },
    },
    {
      head: `从首钢园挪到工体，能多唱约 ${vs.songs} 首歌`,
      text: `同样 1 万人、周末：首钢园门口的新首钢站旁边，最晚 ${t(row[at('新首钢')])} 散；工体门口的工人体育场站旁边，最晚 ${t(row[at('工人体育场')])}，差 ${vs.gap} 分钟。一首歌按 ${SONG} 分钟算。${sets}，都差 ${vs.range?.join(' 到 ')} 分钟。`,
      look: { pick: pick(ten), marks: ['工人体育场', '新首钢'] },
    },
    {
      head: '五千人和一万人，最晚时刻差不多一样',
      text: `${all} 个站里 ${same(lastOf(d, pick(small)), row)} 个落在同一个 ${d.step} 分钟档：到一万人为止，卡住的多半是末班车，不是人多。三万人就轮到排队卡人了，二环内居中的站从 ${t(mid(ten, 2))} 提前到 ${t(mid(thirty, 2))}，六环外从 ${t(mid(ten, 7))} 提前到 ${t(mid(thirty, 7))}。图上是三万人的那一张。`,
      look: { pick: pick(thirty) },
    },
    {
      head: '往外一圈，就得早散一截',
      text: `1 万人、周末，每圈取居中的站：二环内 ${t(mid(ten, 2))}，三环到四环 ${t(mid(ten, 4))}，五环到六环 ${t(mid(ten, 6))}，六环外 ${t(mid(ten, 7))}。${sets}，没有哪一圈比里面那圈更晚。`,
      look: { pick: pick(ten) },
    },
    {
      head: '六万人的场，要看车站放人快不快',
      text: `周末 ${clock(big.end)} 散，约 ${about(60000 * (d.assume.metroShare ?? 0))} 人坐地铁。车站放行按默认速度算，${stillOk(large, big.end)} 个站能让 95% 坐地铁的人到家；放得慢（取假设的下限）剩 ${big.ok[0]} 个，放得快（取上限）有 ${big.ok[1]} 个。放行速度没有公开数字，这一项是假设，在「这一场」的「依据」里能改。`,
      look: { pick: pick(sixty), at: big.end },
    },
    {
      head: '工作日车多，也没能晚散',
      text: `1 万人：${same(week, row)} 个站的最晚时刻和周末在同一个 ${d.step} 分钟档，其余有早有晚，最多差 ${Math.max(...week.map((v, i) => (v && row[i] ? Math.abs(v - row[i]) : 0)))} 分钟。工作日晚上车次多一些，末班时刻却几乎一样。`,
      look: { pick: pick(ten, 'weekday') },
    },
    {
      head: `${clock(e.end)} 才散，只延一条线不够`,
      text: `1 万人、周末，坐地铁的约 ${about(e.people)} 人里，平均每处约 ${about(e.none)} 人赶不上。每处都挑最管用的一条线延 ${e.minutes} 分钟，少约 ${about(e.none - e.own.left)} 人，可 ${all} 个站里${e.own.ok ? `只有 ${e.own.ok} 个` : '没有一个'}能让 95% 坐地铁的人到家；所有线路一起延，有 ${e.net.ok} 个。`,
      look: { pick: { ...pick(ten), extended: true }, at: e.end },
    },
    {
      head: '时刻会挪，谁早谁晚不太变',
      text: `${sets}重算（坐地铁的多少、走空要多久、外地观众多少，都在变），同一个站的最晚时刻前后能挪约 ${wide} 分钟。可是默认差 20 分钟以上的两个站，约 ${about(pairs)} 对里只有 ${turned} 对会反过来。拿它比地方可以，别当成几点几分的准话。`,
      look: { pick: pick(ten) },
    },
  ]
}
