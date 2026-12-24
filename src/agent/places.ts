/** 「我住天通苑西三区」→ 离得最近的地铁站；「首钢园」「望京站旁边」→ 当成场馆的一个点。
 *  认得名字就不查网；不认得再请高德解析地址；没接高德，就给几个最像的站名 */
import { distKm } from '../engine/plans.ts'
import type { PackStation } from '../engine/network.ts'
import type { AmapRest, LngLat, Nearby } from '../amap/rest.ts'
import type { McpClient } from '../amap/mcp.ts'
import { alike, bare, findPoi, isDoor, type Cand } from '../amap/poi.ts'
import { searchUri } from '../amap/uri.ts'
import type { Packs, Venue } from '../app/state/scenario.ts'
import { inBeijing, spotId, stationsNear, venueIn } from '../app/state/spot.ts'
import { bareText, placeText } from '../app/text/text.ts'
import { seek, unless } from './look.ts'

export interface Spot {
  station: number
  name: string
  /** 住处到车站的公里数；直接说站名时是 0 */
  km: number
  place: string
  at: LngLat | null
  via: 'name' | 'mcp' | 'rest'
  /** 没有照原话去认时，先说明一句，例如「你是说天通苑吗？」 */
  note?: string
}

/** 不是站名，但一说就知道指哪儿的 */
const ALIAS: Record<string, string> = {
  首都机场: '3号航站楼',
  首都国际机场: '3号航站楼',
  T3: '3号航站楼',
  T3航站楼: '3号航站楼',
  三号航站楼: '3号航站楼',
  T2: '2号航站楼',
  T2航站楼: '2号航站楼',
  二号航站楼: '2号航站楼',
  大兴国际机场: '大兴机场',
  北京大兴国际机场: '大兴机场',
  北京首都国际机场: '3号航站楼',
  西客站: '北京西站',
  西站: '北京西站',
  南站: '北京南站',
  北京朝阳站: '朝阳站',
  北京丰台站: '丰台站',
  北京清河站: '清河站',
  北京北站: '西直门',
  通州: '通州北苑',
  通洲: '通州北苑',
  亦庄: '亦庄文化园',
  大兴: '黄村西大街',
  黄村: '黄村西大街',
  房山: '良乡大学城',
  良乡: '良乡南关',
  门头沟: '上岸',
  石景山: '古城',
  八角: '古城',
  环球影城: '环球度假区',
  北京环球影城: '环球度假区',
  三里屯: '团结湖',
  CBD: '国贸',
  天安门: '天安门东',
  故宫: '天安门东',
  颐和园: '北宫门',
  奥森: '森林公园南门',
  奥体: '奥体中心',
  北大: '北京大学东门',
  清华: '清华东路西口',
  人大: '人民大学',
  南锣: '南锣鼓巷',
  后海: '什刹海',
  簋街: '北新桥',
  副中心: '北运河西',
  798: '高家园',
  '798艺术区': '高家园',
}
/** 不通地铁的远郊和河北，直说算不了 */
const NO_METRO = [
  '延庆',
  '八达岭',
  '怀柔',
  '雁栖湖',
  '密云',
  '古北水镇',
  '平谷',
  '燕郊',
  '大厂',
  '香河',
  '固安',
  '廊坊',
  '三河',
  '涿州',
  '天津',
  '河北',
]
/** 说的地方不通地铁时，返回是哪儿。香河园在朝阳区，不是河北香河 */
export const noMetro = (x: string): string | undefined =>
  NO_METRO.find((n) => x.replace(/^北京市?/, '').startsWith(n) && !x.includes('香河园'))

/** 不在站名里，但问答要认得的地名，长的在前 */
export const NICKNAMES = [...Object.keys(ALIAS), ...NO_METRO].sort((a, b) => b.length - a.length)

/** 去掉括号的站名；「清河站」「丰台站」平时只说「清河」，「北京站」「朝阳站」不能省 */
const cache = new WeakMap<PackStation[], { bare: string[]; short: string[]; all: string[] }>()
export function namesOf(stations: PackStation[]): { bare: string[]; short: string[]; all: string[] } {
  let x = cache.get(stations)
  if (!x) {
    const bare = [...new Set(stations.map((s) => bareText(s.n)))],
      short = bare.filter((n) => /站$/.test(n) && !/^(北京|朝阳)站$/.test(n)).map((n) => n.replace(/站$/, ''))
    cache.set(stations, (x = { bare, short, all: [...bare, ...short, ...NICKNAMES] }))
  }
  return x
}

// ───────── 区名 ─────────
export const AREAS = '东城|西城|朝阳|海淀|丰台|石景山|通州|顺义|昌平|大兴|房山|门头沟|怀柔|平谷|密云|延庆'
/** 「通州梨园」「北京市朝阳区望京」：区名后面跟着认得的地名，去掉区名再认。区名是站名一部分的不动：通州北苑、朝阳门、大兴新城。
 *  mask 是拿什么顶替去掉的字，问答里要保住每个字的位置 */
export function noArea(q: string, stations: PackStation[], mask = ''): string {
  const { all } = namesOf(stations)
  return q.replace(new RegExp(`(北京市?)?(${AREAS})(区?)`, 'g'), (hit, city = '', area, qu, at) => {
    const rest = q.slice(at + hit.length),
      own = (from: string, n: number) => all.some((x) => x.length > n && from.startsWith(x))
    if ((!qu && own(q.slice(at + city.length), area.length)) || (city && own(q.slice(at), hit.length))) return hit
    return !/^[东南西北]站/.test(rest) && all.some((x) => rest.startsWith(x)) ? mask.repeat(hit.length) : hit
  })
}

// ───────── 外地 ─────────
const CITY =
  '上海|广州|深圳|杭州|南京|苏州|成都|重庆|武汉|西安|天津|长沙|郑州|青岛|济南|大连|沈阳|哈尔滨|长春|合肥|福州|厦门|泉州|宁波|温州|无锡|常州|南通|徐州|昆山|嘉兴|绍兴|义乌|金华|南昌|昆明|贵阳|南宁|桂林|海口|三亚|太原|石家庄|唐山|秦皇岛|张家口|保定|廊坊|洛阳|兰州|西宁|银川|乌鲁木齐|呼和浩特|包头|拉萨|佛山|东莞|珠海|惠州|汕头|烟台|威海|潍坊|临沂|香港|澳门|台北|高雄'
/** 后面跟着这些字的，说的是北京的地名：苏州街、长春桥、昆明湖、西安门、重庆饭店 */
const LOCAL = '(?!街|桥|路|门|湖|胡同|[\u4e00-\u9fa5]{0,2}(?:饭店|宾馆|酒店|大厦|会馆|驻京|嘉园|家园|花园|小区))'
/** 不带城市名，但一说就知道不在北京的场馆 */
const ELSEWHERE: [RegExp, string][] = [
  [/梅奔|梅赛德斯(奔驰)?(文化中心)?|八万人体育场|虹口足球场|东方体育中心|浦东足球场/, '上海'],
  [/国家会展中心/, '上海和天津'],
  [/天河体育/, '广州'],
  [/大莲花|黄龙体育/, '杭州'],
  [/大运中心|春茧/, '深圳'],
  [/东安湖|凤凰山体育/, '成都'],
  [/五台山体育/, '南京'],
  [/五源河/, '海口'],
  [/梭鱼湾/, '大连'],
  [/贺龙体育/, '长沙'],
  [/红馆|红磡|启德体育/, '香港'],
]
const HALL =
  '体育场|体育馆|体育中心|体育公园|足球场|网球中心|奥体中心|奥体|大剧院|剧院|剧场|会展中心|博览中心|文化中心|艺术中心|音乐厅|大舞台|场馆'
/** 说的是外地的场次时，返回地方名，例如「杭州奥体中心」。「上海来的观众」「回天津」不算 */
export function awayOf(q: string): string | null {
  const near = seek(
      q,
      unless(
        /(?:从|自|住|家在|回|去|到|往)$/,
        new RegExp(
          `((?:${CITY})${LOCAL}(?!来|过来|赶来|人|的?观众|的?朋友|的?游客|方向)(?:(?:[\u4e00-\u9fa5A-Za-z]{0,6}?)(?:${HALL}))?)(?=[^，。]{0,10}(?:场馆|演唱会|音乐节|演出|巡演|比赛|球赛|散场|万人|千人|\d人|呢|怎么办|怎么样)|(?:那边|的)?(?:能不能|能|可以|行|支持|有)|[，。]|$)`,
        ),
      ),
    ),
    moved = new RegExp(
      `(?:(?:换|改|挪|搬|移|放|办|开)(?:到|成|在|去)|在|算|支持)((?:${CITY})${LOCAL}(?!来|人)(?:(?:[\u4e00-\u9fa5A-Za-z]{0,6}?)(?:${HALL}))?)`,
    ).exec(q)
  if (moved) return moved[1]
  // 句子开头孤零零一个城市名，也当是在问那里；带场馆字样的，放在哪都算
  if (near && (new RegExp(HALL).test(near[1]) || near.index === 0 || /[，。那]$/.test(q.slice(0, near.index))))
    return near[1]
  const known = ELSEWHERE.find(([re]) => re.test(q))
  return known ? `${known[0].exec(q)![0]}（在${known[1]}）` : null
}
export const awayText = (x: string): string =>
  `现在只算北京，${x}算不了，这一场的设定没有动。换城市要补那里的逐班时刻表、换乘时间、车站位置和人口分布，推演引擎不用改。`

/** 这几个区没有一个站能代表，要问清楚 */
const WIDE = /^(朝阳|海淀|东城|西城)区?$/
// 「国贸附近住的」「望京附近的酒店」：说的都是那一片
const TAIL =
  /((附近|旁边|边上|周边|对面|那边|这边|一带|那里|沿线)(的?(酒店|宾馆|民宿|旅馆|房子)|住的?(人|地方)?)?|的人|的观众|观众|小区|方向|地铁口)+$/
const tidy = (s: string) =>
  s
    .replace(/[\s，。？！,.?!]/g, '')
    .replace(/^(北京市?(?![东南西北]站)|家?住在?|去|到|回|在)+/, '')
    .replace(TAIL, '')

export function byName(q: string, stations: PackStation[]): number {
  const same = (n: string) => stations.findIndex((s) => s.n === n || s.n === `${n}站` || bareText(s.n) === n)
  // 取名字最短的：「天通苑」同时有南、北站
  const head = (n: string) =>
    stations
      .map((s, j) => ({ j, n: s.n }))
      .filter((x) => x.n.startsWith(n))
      .sort((a, b) => a.n.length - b.n.length)[0]?.j ?? -1
  // 「回龙观」不能先被当成「回 + 龙观」，所以原话先认一遍
  const raw = q.trim().replace(/(地铁)?站$/, ''),
    k = tidy(q).replace(/(地铁)?站$/, '')
  if (WIDE.test(tidy(q))) return -1
  for (const n of [q.trim(), raw, tidy(q), k]) {
    if (!n) continue
    const i = same(n)
    if (i >= 0) return i
    const a = ALIAS[n.toUpperCase()] ?? ALIAS[n]
    if (a) return same(a)
  }
  if (raw.length >= 3 && head(raw) >= 0) return head(raw)
  if (k.length < 2) return -1
  if (head(k) >= 0) return head(k)
  // 「天通苑西三区」「望京花园」：话里带着站名。两个字的站名只认开头，免得误中
  const inside = stations
    .map((s, j) => ({ j, n: bareText(s.n) }))
    .filter((x) => (x.n.length >= 3 ? k.includes(x.n) : false))
    .sort((a, b) => b.n.length - a.n.length)
  if (inside.length) return inside[0].j
  // 「朝阳望京」「石景山八角」：去掉区名再认一遍；只说「昌平区」的，按那个区的叫法认
  const cut = new RegExp(`^(${AREAS})(?:区?(?![东南西北]站)([\\u4e00-\\u9fa5A-Za-z0-9]{2,})|区)$`).exec(k)
  return cut ? byName(cut[2] ?? cut[1], stations) : -1
}

const CHANGE = /[东南西北]?(?:旁边|附近|边上|一带|周边|那边|对面|旁)$/
/** 说的是哪个场馆：核对过的五个、清单里常办活动的地方、写明的坐标、地铁站旁边。名字越长越先认，「工人体育馆」不会认成工体。
 *  认不出是 null；附近没有地铁站的也是 null */
export function hallOf(packs: Packs, q: string): Venue | null {
  // 单说「大剧院」是国家大剧院；「保利大剧院」不是，所以不能写进别名
  const k = q.replace(/\s/g, '').replace(/^大剧院$/, '国家大剧院'),
    st = packs.networks.weekend.stations,
    known = venueIn(packs, q) ?? venueIn(packs, k)
  if (known) return known
  const at = coordsOf(q)
  if (at) return venueIn(packs, spotId(...at)) ?? null
  const near = k.replace(CHANGE, ''),
    stop = near.replace(/(地铁)?站$/, ''),
    by = (n: string) => st.findIndex((x) => bareText(x.n) === n)
  const best = [...packs.venues.filter((v) => !v.auto), ...(packs.places ?? [])]
    .flatMap((v) => [v.name, v.full, ...(v.alias ?? [])].map((n) => ({ id: v.id, n })))
    .filter((x) => k.includes(x.n))
    .sort((a, b) => b.n.length - a.n.length)[0]
  // 写明是站的（「奥体中心站旁边」），就是站
  if (best && !(near !== stop && by(stop) >= 0)) return venueIn(packs, best.id) ?? null
  const full = k.length >= 3 && packs.venues.find((v) => !v.auto && v.full.includes(k))
  if (full) return full
  let i = by(stop)
  if (i < 0 && namesOf(st).all.includes(stop) && !NO_METRO.includes(stop)) i = byName(stop, st)
  const x = st[i]
  return x?.x == null ? null : (venueIn(packs, spotId(x.x, x.y!, `${placeText(x.n).replace(/站$/, '')}站附近`)) ?? null)
}
/** 「116.158, 39.913 首钢园」：高德坐标，后面可以跟名字 */
export function coordsOf(q: string): [number, number, string] | null {
  const m = /(1[01]\d\.\d{2,})\s*[,，、\s]\s*(\d{2}\.\d{2,})[\s,，、]*([\u4e00-\u9fa5A-Za-z0-9·]*)/.exec(q)
  return m && inBeijing(+m[1], +m[2]) ? [+m[1], +m[2], m[3]] : null
}

/** 只差一个字的站名。两个字的站名差一个字多半是另一个地方，是常见的错字才认。「回笼观」先照原话比，别把「回」当成「回去」 */
export function nearName(q: string, stations: PackStation[]): number[] {
  const all = [...new Set([q.trim(), tidy(q)].map((x) => x.replace(/(地铁)?站$/, '')))].map((k) => closeTo(k, stations))
  return all.find((x) => x.length) ?? []
}
/** 常见的错字和同音字。差的那个字在这里面，才敢说是写错了；别的多半真有其地，例如马驹桥、西三旗 */
const SLIPS = [
  '宛苑院园菀圆元源原',
  '笼龙隆',
  '颗棵课',
  '桔橘',
  '同通',
  '观关馆',
  '坛谭',
  '侨桥乔',
  '屯囤',
  '营莹',
  '陶淘',
  '蒲埔',
  '磁瓷慈',
  '京经晶',
  '旗期其',
  '河和何',
  '里理李',
  '贸茂',
  '井景',
  '平坪苹',
  '庄装',
  '口扣',
  '店点',
  '城成',
  '家加',
  '新辛',
  '丰风',
  '宋送',
  '芍勺',
  '颐怡',
  '莲连裢',
  '垡伐',
]
const slip = (a: string, b: string) => SLIPS.some((x) => x.includes(a) && x.includes(b))
export function typo(q: string, stations: PackStation[]): number[] {
  const said = [q.trim(), tidy(q)].map((x) => x.replace(/(地铁)?站$/, ''))
  return nearName(q, stations).filter((i) => {
    const n = bareText(stations[i].n)
    return said.some((k) => {
      if (k.length !== n.length) return false
      const at = [...k].findIndex((c, j) => c !== n[j])
      return at >= 0 && slip(k[at], n[at])
    })
  })
}
function closeTo(k: string, stations: PackStation[]): number[] {
  if (k.length < 3)
    return stations.flatMap(({ n }, i) => {
      const b = bareText(n),
        at = [...k].flatMap((c, j) => (c === b[j] ? [] : [j]))
      return k.length === 2 && b.length === 2 && at.length === 1 && slip(k[at[0]], b[at[0]]) ? [i] : []
    })
  const off = (a: string, b: string) => {
    if (a.length === b.length) return [...a].filter((c, i) => c !== b[i]).length
    const [s, l] = a.length < b.length ? [a, b] : [b, a]
    if (l.length - s.length > 1 || s.length < 3) return 9
    for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === s) return 1
    return 9
  }
  return stations
    .map((s, i) => [i, off(k, bareText(s.n))] as const)
    .filter(([, d]) => d <= 1)
    .map(([i]) => i)
}

export function nearest(at: LngLat, stations: PackStation[]): { station: number; km: number } {
  let station = -1,
    km = Infinity
  stations.forEach((s, i) => {
    if (s.x == null) return
    const d = distKm(at[0], at[1], s.x, s.y!)
    if (d < km) {
      km = d
      station = i
    }
  })
  return { station, km }
}

/** 没认出来：带上几个最像的名字。问答里不当成出错，界面可以把它们做成能点的 */
export class Unknown extends Error {
  picks: string[]
  /** 没认出来的是场馆，不是要去的地方 */
  hall: boolean
  constructor(message: string, picks: string[], hall = false) {
    super(message)
    this.picks = picks
    this.hall = hall
  }
}
/** 两个名字连着一样的最多几个字 */
function shared(a: string, b: string): number {
  let best = 0
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      let n = 0
      while (i + n < a.length && a[i + n] === b[j + n]) n++
      if (n > best) best = n
    }
  return best
}
/** 哪儿都有的尾巴。「梨元大街」像的是梨园，不是鼓楼大街 */
const PLAIN = /[东南西北中]?(?:[大小]?街|路|小区|社区|花园|家园|公园|医院|大学|学院|大厦|广场)$/
/** 最像的三个站名：连着有两个字以上一样的；说了哪个区的，再拿这个区里周边住的人最多的站补上 */
export function likely(q: string, packs: Pick<Packs, 'population' | 'district'>, stations: PackStation[]): string[] {
  const k = tidy(q),
    area = new RegExp(AREAS).exec(k)?.[0],
    rest = area ? k.replace(new RegExp(`${area}区?`), '') : k,
    core = rest.replace(PLAIN, ''),
    people = (n: string) => packs.population[n] ?? 0,
    here = (n: string) => !!area && packs.district?.[n] === `${area}区`
  const all = [...new Map(stations.map((s) => [bareText(s.n), s.n])).values()]
  const alike = all
    .map((n) => ({ n, k: shared(core, bareText(n)), all: shared(rest, bareText(n)), here: here(n) }))
    .filter((x) => x.all >= 2)
    .sort(
      (a, b) =>
        Number(b.here) - Number(a.here) ||
        b.k - a.k ||
        b.all - a.all ||
        a.n.length - b.n.length ||
        people(b.n) - people(a.n),
    )
    .map((x) => x.n)
  // 挑住的人多的，彼此隔开 4 公里：挨着的几个站末班差不多，给出来没有用
  const xy = (n: string) => stations.find((s) => s.n === n)!,
    home: string[] = []
  for (const n of all.filter(here).sort((a, b) => people(b) - people(a)))
    if (home.every((m) => distKm(xy(m).x!, xy(m).y!, xy(n).x!, xy(n).y!) >= 4)) home.push(n)
  const slips = typo(core, stations).map((i) => stations[i].n)
  return [...new Set([...slips, ...alike.filter((n) => !area || here(n)), ...home, ...alike])]
    .slice(0, 3)
    .map(placeText)
}

/** 没认出来的场馆，可能想说的几个：名单里的，和名字像的站 */
export function likelyHalls(q: string, packs: Packs): string[] {
  const k = q.replace(new RegExp(`\\s|${HALL}|${AREAS}|北京市?|国际|中心|公园|大学|学院|广场|大厦|附近|旁边`, 'g'), ''),
    halls = [...packs.venues.filter((v) => !v.auto), ...(packs.places ?? [])]
      .map((v) => ({ n: v.name, k: Math.max(...[v.name, v.full, ...(v.alias ?? [])].map((n) => shared(k, n))) }))
      .filter((x) => x.k >= 2)
      .sort((a, b) => b.k - a.k)
      .map((x) => x.n),
    stops = namesOf(packs.networks.weekend.stations)
      .bare.filter((n) => shared(k, n) >= 2)
      .sort((a, b) => a.length - b.length)
      .map((n) => `${n.replace(/站$/, '')}站附近`)
  return [...halls, ...stops].slice(0, 3)
}

type Log = (who: string, what: string, args: unknown) => void
/** 地址解析到「北京市」「通州区」这一级，等于没认出来；只认到一条大街也一样，长的有十几公里 */
const vague = (name: string, level: string) =>
  /^(国家|省|市|区县|开发区)$/.test(level) ||
  /^北京市?([\u4e00-\u9fa5]{2,3}[区县])?$/.test(name) ||
  (level === '道路' && !/(胡同|巷|里|条)$/.test(name))
/** 地理编码遇到不认得的名字，会拿一个像的来顶：问「郎园Station」，给的是石景山的郎园。名字对不上一半的，不要 */
const askew = (q: string, name: string) =>
  alike(q, name.replace(/^北京市?/, '').replace(new RegExp(`^(${AREAS})区`), '')) < 0.5 && alike(q, name) < 0.5

export interface Net {
  mcp?: McpClient | null
  rest?: AmapRest | null
}
/** 请高德找到的一处 */
export interface Spotted extends Cand {
  via: 'mcp' | 'rest'
}
/** 按地址认：门牌、路口最准。官方 MCP 通就用它，不通换 Web 服务 */
async function decode(address: string, net: Net, log?: Log): Promise<Spotted | null> {
  const out = (at: LngLat, name: string, via: 'mcp' | 'rest'): Spotted => ({
    at,
    name,
    via,
    area: '',
    address: '',
    alike: false,
  })
  if (net.mcp) {
    try {
      log?.('高德 MCP', 'maps_geo', { address, city: '北京' })
      const r = await net.mcp.call('maps_geo', { address, city: '北京' })
      const g = (r?.results ?? r?.return ?? r?.geocodes ?? [])[0] ?? r
      const [x, y] = String(g?.location ?? '')
        .split(',')
        .map(Number)
      if (Number.isFinite(x) && Number.isFinite(y) && !(typeof g.level === 'string' && vague(address, g.level)))
        return out([x, y], address, 'mcp')
    } catch {
      /* MCP 不通就换 Web 服务 */
    }
  }
  if (net.rest) {
    log?.('高德 Web 服务', 'geocode/geo', { address, city: '北京' })
    const g = await net.rest.geocode(address)
    if (g && !vague(g.name, g.level ?? '')) {
      // 不在北京的照样交出去，由用的人说清楚
      if (!isDoor(address) && inBeijing(...g.at) && askew(address, g.name)) return null
      return out(g.at, g.name, 'rest')
    }
  }
  return null
}
/** 请高德找一个地方，像的在前。
 *  门牌、路口先按地址认，认不出再按名字搜；场馆、小区、酒店这些名字反过来：先搜，搜不到再按地址认。
 *  alike 的只是名字像，要有人看着地址点，不能替人定 */
export async function seekPlaces(q: string, net: Net, log?: Log, max?: number): Promise<Spotted[]> {
  const byName = async (): Promise<Spotted[]> => {
      if (!net.rest) return []
      log?.('高德 Web 服务', 'place/text', { keywords: q, region: '北京' })
      return (await findPoi(q, net.rest, max)).map((x) => ({ ...x, via: 'rest' }))
    },
    byAddress = async () => {
      const g = await decode(q, net, log)
      return g ? [g] : []
    },
    ways = isDoor(q) ? [byAddress, byName] : [byName, byAddress]
  const first = await ways[0]()
  return first.length ? first : ways[1]()
}
/** 只要一处：名字对得上的第一处。twins 是同名的别处 */
export async function geocode(address: string, net: Net, log?: Log): Promise<(Spotted & { twins: string[] }) | null> {
  const xs = await seekPlaces(address, net, log),
    // 只是像的不能替人定，再按地址认一次
    x = xs[0]?.alike ? await decode(address, net, log) : xs[0]
  if (!x) return null
  const same = (y: Spotted) => bare(y.name) === bare(x.name)
  return {
    ...x,
    twins: xs
      .slice(1)
      .filter((y) => !y.alike && same(y))
      .map((y) => y.name),
  }
}

export async function findPlace(
  q: string,
  packs: Packs,
  stations: PackStation[],
  net: Net & { hint?: string } = {},
  log?: Log,
): Promise<Spot> {
  const at = (i: number, note?: string): Spot => ({
    station: i,
    name: placeText(stations[i].n),
    km: 0,
    place: placeText(stations[i].n),
    at: null,
    via: 'name',
    ...(note ? { note } : {}),
  })
  const direct = byName(q, stations),
    address = tidy(q)
  if (direct >= 0) {
    const n = bareText(stations[direct].n),
      said = /[东南西北]站$/.test(address) ? address : address.replace(/(地铁)?站$/, '')
    return at(
      direct,
      said === n || said.includes(n) || q.includes(n) ? undefined : `「${said}」按${/站$/.test(n) ? n : `${n}站`}算。`,
    )
  }
  if (WIDE.test(address))
    throw new Unknown(
      `${address.replace(/区$/, '')}区很大，各处的末班差得远。说离家最近的站，例如${likely(address, packs, stations).join('、')}。`,
      likely(address, packs, stations),
    )
  const hall = hallOf(packs, address)
  if (hall) {
    const [x] = stationsNear(packs.networks.weekend, hall.lng, hall.lat)
    return {
      station: x.i,
      name: placeText(x.name),
      km: x.km,
      place: hall.name,
      at: [hall.lng, hall.lat],
      via: 'name',
    }
  }
  // 「北京大学第三医院」：开头的「北京」是名字的一部分
  const label = /^北京(?!市)(?:(?!的)[\u4e00-\u9fa5]){0,6}(?:大学|学院|医院|饭店)/.test(q.trim())
      ? q.trim().replace(TAIL, '')
      : address,
    map = `\n在高德地图里看${label}：${searchUri(label)}`,
    town = new RegExp(`^(?:${CITY}|河北)${LOCAL}`).exec(address)
  // 回外地的，能帮上的是「几点走才赶得上到火车站的地铁」
  if (town)
    throw new Unknown(
      `${town[0]}不在北京地铁能到的范围里。要坐火车、飞机回去的，先看到站的地铁：说「去北京南站最晚几点走」就能算。`,
      ['北京南站', '北京西站', '首都机场'],
    )
  if (noMetro(address))
    throw new Unknown(`${address}不通地铁，这里只推算地铁能到的地方。散场后要靠打车或自己开车，请提前约好。${map}`, [])
  const near = nearName(q, stations),
    slip = typo(q, stations),
    connected = !!(net.mcp || net.rest)
  let failed = ''
  const g = connected
    ? await geocode(label, net, log).catch((e) => {
        failed = (e as Error).message.replace(/[。.]$/, '')
        return null
      })
    : null
  // 差的是常见错字，或者高德查到的位置也对得上，就当是打错了字
  const pick = near.length === 1 ? near[0] : slip.length === 1 ? slip[0] : -1
  if (pick >= 0) {
    const s = stations[pick]
    if ((!g && slip.length) || (g && s.x != null && distKm(g.at[0], g.at[1], s.x, s.y!) < 3))
      return at(pick, `你是说${placeText(s.n)}吗？按${placeText(s.n)}答。`)
  }
  if (failed)
    throw new Unknown(
      `高德这次没查成：${failed}。先说离「${label}」最近的地铁站，就能算。`,
      likely(address, packs, stations),
    )
  if (!g) {
    if (near.length) {
      const xs = near.slice(0, 4).map((i) => placeText(stations[i].n))
      throw new Unknown(
        `站名里没有「${near.some((i) => bareText(stations[i].n)[0] === q.trim()[0]) ? q.trim() : label}」。是不是想说${xs.join('，还是')}？不是的话，请说附近的地铁站。`,
        xs,
      )
    }
    // 名字不像、只是在同一个区里的，不说「最像」
    const xs = likely(address, packs, stations),
      own = address.replace(new RegExp(`^(${AREAS})区?`), ''),
      alike = xs.length
        ? `${own === address || xs.some((n) => shared(own, n) >= 2) ? '最像的是' : '那一片常说的站有'}${xs.join('、')}，说${xs.length > 1 ? '其中一个' : `「${xs[0]}」`}就能算。`
        : '说离得最近的地铁站就能算。'
    throw new Unknown(
      connected
        ? `高德没找到「${label}」，换个更具体的小区名，或者说附近的地铁站。${xs.length ? alike : ''}`
        : `站名里没有「${label}」。${alike}不确定离哪站近，先在高德地图里看一眼。${map}`,
      xs,
    )
  }
  const n = nearest(g.at, stations)
  if (n.km > 15)
    throw new Unknown(`「${label}」离最近的地铁站有 ${n.km.toFixed(0)} 公里，这里只推算地铁能到的地方。${map}`, [])
  return { station: n.station, name: placeText(stations[n.station].n), km: n.km, place: g.name, at: g.at, via: g.via }
}

/** 场馆周边能当上客点的停车场，由近到远；酒店、小区自己的多半借不到，排到后面 */
export async function parkings(
  rest: AmapRest,
  at: LngLat,
  pace: number,
  max = 6,
): Promise<(Nearby & { walk: number })[]> {
  const own = /酒店|宾馆|饭店|公寓|大厦|写字楼|餐|菜|火锅|小区|家园/,
    seen = new Set<string>()
  // 类型码：公共停车场、换乘停车场、专用停车场
  return (await rest.around(at, '150903|150904|150905', 1500))
    .filter(
      (p) =>
        p.name && !/出入口|入口|出口|地下|充电|非机动|自行车/.test(p.name) && !seen.has(p.name) && seen.add(p.name),
    )
    .sort((a, b) => Number(own.test(a.name)) - Number(own.test(b.name)))
    .slice(0, max)
    .map((p) => ({ ...p, walk: Math.max(3, Math.round((p.meters * 1.3) / pace)) }))
}
