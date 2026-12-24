/** 「换个地方办」的搜索：五个核对过的场馆、常办活动的地方、地铁站，都在本地找。找不到的再请高德认，点了才查 */
import { awayOf, byName, namesOf, seekPlaces, type Net, type Spotted } from '../../agent/places.ts'
import { bare } from '../../amap/poi.ts'
import { AmapDown, fixOf, troubleOf, type AmapRest } from '../../amap/rest.ts'
import { distKm } from '../../engine/plans.ts'
import type { Packs } from './scenario.ts'
import { inBeijing, nearName, REACH, spotId, spotName, stationsNear } from './spot.ts'
import { bareText, lineText, placeText } from '../text/text.ts'

export interface Hit {
  kind: 'hall' | 'place' | 'station'
  name: string
  /** 名字旁边的小字：核对过没有，在哪条线上 */
  note: string
  /** 交给 moveTo 就能在那里办 */
  id: string
  /** 地铁站在路网包里的下标 */
  station?: number
  /** 高德找到的才有：在哪个区、哪条路几号。同名的靠它分清 */ where?: string
  /** 离地铁站太远，看得见、选不了 */ off?: boolean
  /** 名字没对上，只是像 */ alike?: boolean
}
interface Entry {
  hit: Hit
  /** 说哪个名字能找到它：[压平的写法, 原来的写法] */
  keys: [string, string][]
  /** 只从头认的写法。「大钟寺13号线」里带着线名，光搜「13 号线」不该只出来这一个站 */
  head: string[]
}

/** 大小写、全角半角、空格和括号都不计较 */
const flat = (x: string): string =>
  x
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s()「」·、,。]/g, '')
const ORDER = { hall: 0, place: 1, station: 2 }

const made = new WeakMap<Packs, Entry[]>()
function entries(packs: Packs): Entry[] {
  const old = made.get(packs)
  if (old) return old
  const net = packs.networks.weekend,
    { short } = namesOf(net.stations)
  const venue = (v: { id: string; name: string; full: string; alias?: string[] }, kind: 'hall' | 'place'): Entry => ({
    hit: { kind, name: v.name, note: kind === 'hall' ? '逐站核对过' : '常办活动', id: v.id },
    keys: [...new Set([v.name, v.full, ...(v.alias ?? [])])].map((n) => [flat(n), n]),
    head: [],
  })
  const list = [
    ...packs.venues.filter((v) => !v.auto).map((v) => venue(v, 'hall')),
    ...(packs.places ?? []).map((p) => venue(p, 'place')),
    ...net.stations.flatMap((x, i): Entry[] => {
      if (x.x == null) return []
      const bare = bareText(x.n),
        cut = bare.replace(/站$/, ''),
        names = bare === cut ? [bare, `${bare}站`] : short.includes(cut) ? [bare, cut] : [bare]
      return [
        {
          hit: {
            kind: 'station',
            // 同名的两个站，名字里已经写着是哪条线
            name: /(站|楼|\))$/.test(x.n) ? placeText(x.n) : `${x.n}站`,
            note:
              bare !== x.n
                ? '地铁站'
                : net.lines
                    .filter((l) => l.seq.includes(i))
                    .map((l) => lineText(l.n))
                    .join('、'),
            // 和问答里「望京站附近」拼出来的是同一个编号，见 places.ts 的 hallOf
            id: spotId(x.x, x.y!, `${placeText(x.n).replace(/站$/, '')}站附近`),
            station: i,
          },
          keys: names.map((n) => [flat(n), n]),
          head: bare === x.n ? [] : [flat(x.n)],
        },
      ]
    }),
  ]
  made.set(packs, list)
  return list
}

/** 还没输入时先给的几个：五个场馆，再几个方向不同的大场地；只要地铁站时给大站 */
const FIRST = ['shougang', 'universal', 'tennis', 'fengti']
const HUBS = ['国贸', '望京', '西直门', '东直门', '宋家庄', '北京西站', '北京南站', '工人体育场']

/** 0 一字不差，1 从头对上，2 名字里带着，9 不沾边 */
interface Found {
  hit: Hit
  rank: number
  len: number
}
function search(k: string, list: Entry[]): Found[] {
  const out: Found[] = []
  for (const e of list) {
    let best: { rank: number; key: [string, string] } | null = null
    for (const key of e.keys) {
      const rank = key[0] === k ? 0 : key[0].startsWith(k) ? 1 : key[0].includes(k) ? 2 : 9
      if (rank < 9 && (!best || rank < best.rank || (rank === best.rank && key[0].length < best.key[0].length)))
        best = { rank, key }
    }
    if (!best && e.head.some((h) => h.startsWith(k))) best = { rank: 1, key: e.keys[0] }
    if (!best) continue
    // 按别名找到的，把那个名字写出来，不然看不出为什么给这一个
    const said = best.key[1],
      show = e.hit.kind !== 'station' && !e.hit.name.includes(said) && !said.includes(e.hit.name)
    out.push({
      hit: show ? { ...e.hit, note: `${said}，${e.hit.note}` } : e.hit,
      rank: best.rank,
      len: best.key[0].length,
    })
  }
  return out.sort((a, b) => a.rank - b.rank || a.len - b.len || ORDER[a.hit.kind] - ORDER[b.hit.kind])
}
/** 「望京站旁边」「奥体中心地铁站」：说法里多出来的字去掉再找 */
const asked = (q: string): string =>
  flat(q)
    .replace(/(附近|旁边|边上|周边|一带|那边)$/, '')
    .replace(/地铁站$/, '站')

function all(q: string, packs: Packs, only?: 'station'): Found[] {
  const list = entries(packs).filter((e) => !only || e.hit.kind === only),
    k = asked(q)
  if (!k) return []
  const hit = search(k, list)
  if (hit.length || !/站$/.test(k)) return hit
  return search(k.replace(/站$/, ''), list)
}
export function findPlaces(q: string, packs: Packs, limit = 9, only?: 'station'): Hit[] {
  if (!asked(q)) {
    const by = entries(packs).map((e) => e.hit)
    return (
      only
        ? HUBS.flatMap(
            (n) => by.find((h) => h.kind === 'station' && h.name.replace(/站$/, '') === n.replace(/站$/, '')) ?? [],
          )
        : [...by.filter((h) => h.kind === 'hall'), ...FIRST.flatMap((id) => by.find((h) => h.id === id) ?? [])]
    ).slice(0, limit)
  }
  const hits = all(q, packs, only)
  if (hits.length) return hits.slice(0, limit).map((x) => x.hit)
  // 「三里屯」「天通苑西三区」：不是站名，但认得该看哪一站
  const S = packs.networks.weekend.stations,
    near = byName(q, S),
    e = near < 0 ? undefined : entries(packs).find((x) => x.hit.station === near)
  if (!e) return []
  // 「T3」「CBD」这种缩写，还是写站名看得明白
  if (only || !/[\u4e00-\u9fa5]{2}/.test(q)) return [{ ...e.hit, note: `「${q.trim().slice(0, 12)}」按这一站算` }]
  // 选了以后，标题、地图和单子上写的还是他要找的那个名字，后面注明是按哪个站的位置算的
  const said = spotName(q.replace(/\s/g, '').replace(/(附近|旁边|边上|周边|一带|那边)$/, '')).slice(0, 8)
  return [
    {
      ...e.hit,
      name: said,
      note: `按${e.hit.name}的位置算`,
      id: spotId(S[near].x!, S[near].y!, nearName(said, e.hit.name)),
    },
  ]
}
/** 本地已经认准了：名字对上，或者从头对上。这时不劝人去问高德 */
export const sureOf = (q: string, packs: Packs, only?: 'station'): boolean => (all(q, packs, only)[0]?.rank ?? 9) < 2

/** 本地能搜哪些，数字从数据里取 */
export function coverage(packs: Packs): { halls: number; places: number; stations: number } {
  const n = (kind: Hit['kind']) => entries(packs).filter((e) => e.hit.kind === kind).length
  return { halls: n('hall'), places: n('place'), stations: n('station') }
}

/** 没连上、问得太快：再查一次也许就好 */
export const FAILED = '高德这次没查成'
/** 没查成时说哪种、怎么办。额度用完、Key 不对，再点也一样，不劝人再试 */
function failed(e: unknown, net: Net): string {
  const why = (e as Error).message.replace(/[。.]$/, ''),
    fix = e instanceof AmapDown ? '' : fixOf(e, net.rest?.via),
    say = `${why}${fix && `，${fix}`}。可以先搜附近的地铁站。`
  return ['quota', 'key'].includes(troubleOf(e) ?? '') ? say : `${FAILED}：${say}`
}
/** 请高德找一个地方：回来几处，写清名字、地址、离地铁站多远，让人点。一处都用不了，就返回一句原因 */
export async function askAmap(q: string, packs: Packs, net: Net): Promise<Hit[] | string> {
  const name = spotName(q)
  if (awayOf(q.trim())) return `「${name}」不在北京，这里只算北京。`
  let xs: Spotted[]
  try {
    xs = await seekPlaces(q.trim(), net)
  } catch (e) {
    return failed(e, net)
  }
  if (!xs.length) return `高德没找到「${name}」，换个写法再试，或者搜附近的地铁站。`
  const here = xs.filter((x) => inBeijing(...x.at))
  if (!here.length) return `高德找到的「${name}」不在北京，这里只算北京。`
  const hits = here.map((x) => hitOf(x, packs, name))
  if (hits.every((h) => h.off)) {
    const { station, km } = stopBy(packs, here[0].at)
    return `「${hits[0].name}」离最近的${station}也有 ${km.toFixed(1)} 公里，散场靠不上地铁，算不了。`
  }
  return hits.filter((h, i) => hits.findIndex((y) => y.id === h.id) === i)
}
/** 最近的一站，名字后面带「站」字 */
function stopBy(packs: Packs, [lng, lat]: Spotted['at']): { station: string; km: number } {
  const [x] = stationsNear(packs.networks.weekend, lng, lat)
  return { station: placeText(x.name).replace(/([^站楼）])$/, '$1站'), km: x.km }
}
function hitOf(x: Spotted, packs: Packs, asked: string): Hit {
  const [lng, lat] = x.at,
    known = all(bare(x.name), packs)[0],
    own = known?.rank === 0 && [...packs.venues, ...(packs.places ?? [])].find((v) => v.id === known.hit.id),
    { station, km } = stopBy(packs, x.at),
    off = km > REACH,
    far = off
      ? `离${station} ${km.toFixed(1)} 公里，算不了`
      : `离${station}约 ${km < 1 ? `${Math.max(1, Math.round(km * 10)) * 100} 米` : `${km.toFixed(1)} 公里`}`,
    // 「昌平区中关村生命科学园38号」：汉字和数字之间空一格
    where = x.area
      ? `${x.area}${x.address}`.replace(/([\u4e00-\u9fa5])(?=\d)/g, '$1 ').replace(/(\d)(?=[\u4e00-\u9fa5])/g, '$1 ')
      : undefined
  // 高德叫它「国家体育场」，我们早就逐站核对过鸟巢：同一处，用我们自己的
  if (own && distKm(own.lng, own.lat, lng, lat) < 1) return { ...known.hit, where }
  // 按地址认出来的，照人写的那几个字叫
  const name = spotName(x.area ? x.name : asked)
  return { kind: 'place', name, note: far, id: spotId(lng, lat, name, true), where, off, alike: x.alike }
}

/** 能卖票办演出、办比赛的场地：体育场馆、音乐厅、剧场、展览馆、会展中心 */
const HALL_TYPES = '080101|080602|080603|140200|140300',
  HALL = /体育(馆|场|中心)|剧(场|院)|音乐厅|歌剧|礼堂|文化宫|会展中心|展览(馆|中心)|国际会议中心|演艺/,
  NOT_HALL =
    /健身|瑜伽|游泳|培训|推理|剧本|密室|宴会|酒店|饭店|大厦|公司|小学|中学|学校|幼儿|儿童|训练|羽毛球|网球|排球|乒乓|匹克|篮|足球|[号东西南北]门|俱乐部|文工团|排练|医院|AI|\(|（/
/** 请高德列一个站 1.5 公里内像样的场地，最多 5 处。只看名字和类别，能坐多少人、租不租要问场地方 */
export async function hallsNear(at: [number, number], packs: Packs, rest: AmapRest, max = 5): Promise<Hit[] | string> {
  try {
    const xs = (await rest.around(at, HALL_TYPES, 1500)).filter((x) => HALL.test(x.name) && !NOT_HALL.test(x.name)),
      hits = xs.map((x) => ({
        ...hitOf({ name: x.name, at: x.at, via: 'rest', area: '', address: '', alike: false }, packs, x.name),
        note: `离这一站约 ${Math.max(1, Math.round(x.meters / 100)) * 100} 米`,
      }))
    // 核对过的场馆最前，坐得下几千人的体育馆、会展中心其次，剧场最后；同一档由近到远
    const rank = (h: Hit) => (h.kind === 'hall' ? 0 : /体育|会展|展览|会议/.test(h.name) ? 1 : 2)
    return hits
      .filter((h, i) => !h.off && hits.findIndex((y) => y.id === h.id || y.name === h.name) === i)
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, max)
  } catch (e) {
    if (e instanceof AmapDown) return `${FAILED}：${e.message}`
    return `${FAILED}：${(e as Error).message.replace(/[。.]$/, '')}`
  }
}
