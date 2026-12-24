/** 高德关键词搜索回来的一串地方，怎么挑、怎么排、怎么叫。
 *  只按名字、区、地址和分类挑；坐标跟着走，不写进网址，也不存 */
import { distKm } from '../engine/plans.ts'
import type { AmapRest, LngLat, Poi } from './rest.ts'

export interface Cand {
  /** 给人看、也写进网址的名字。同名有几处的，后面带着分店名、区或路名 */
  name: string
  at: LngLat
  /** 哪个区，例如「朝阳区」 */ area: string
  /** 区后面的地址，括号里的步行提示去掉 */ address: string
  /** 名字没对上，只是像 */ alike: boolean
}

/** 北京 16 个区的行政区划代码。网址里写着区名的，搜的时候只在那个区里找 */
const AREA: Record<string, string> = {
  东城: '110101',
  西城: '110102',
  朝阳: '110105',
  丰台: '110106',
  石景山: '110107',
  海淀: '110108',
  门头沟: '110109',
  房山: '110111',
  通州: '110112',
  顺义: '110113',
  昌平: '110114',
  大兴: '110115',
  怀柔: '110116',
  平谷: '110117',
  密云: '110118',
  延庆: '110119',
}
const AREAS = Object.keys(AREA).join('|')

/** 大小写、全角半角、空格和标点都不计较 */
const flat = (x: string): string =>
  x
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s()「」·•・、,。.\-_/|&]/g, '')
/** 去掉末尾括号里的分店名、步行提示 */
export const bare = (x: string): string => x.replace(/(\s*[（(][^（()）]*[)）])+\s*$/, '')
const branch = (x: string): string => /[（(]([^（()）]*)[)）]\s*$/.exec(x)?.[1] ?? ''
/** 开头的「北京」可有可无：环球影城和北京环球影城是一处。剩下不到三个字的不能省：北京大学、北京饭店 */
const short = (x: string): string => (/^北京市?.{3,}/.test(x) ? x.replace(/^北京市?/, '') : x)
const same = (a: string, b: string): boolean => a === b || short(a) === b || a === short(b)

/** 哪一类：0 场馆、演艺、展览、公园；1 商场、园区、楼、小区、酒店、学校、医院、地名；2 店铺、公司、售票处；9 不要 */
function kindOf(type: string): number {
  const one = (t: string): number => {
    // 车站、停车场、收费站、路、路口、桥、厕所，还有车和加油站：不是能办活动的地方
    if (/^(0[1-4]|15|18|2003|1903|9[79])/.test(t)) return 9
    if (/^(08|11)/.test(t) || /^14(0|10|11)/.test(t)) return 0
    if (/^(0601|0610|09|10|12|19)/.test(t) || /^14(12|13)/.test(t)) return 1
    return 2
  }
  return Math.min(...(type || '1').split('|').map(one))
}
/** 两串字按先后顺序对得上的最多几个字 */
function shared(a: string, b: string): number {
  let row: number[] = Array(b.length + 1).fill(0)
  for (const c of a) {
    const next = [0]
    for (let j = 0; j < b.length; j++) next.push(c === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]))
    row = next
  }
  return row[b.length]
}
/** 名字有多像：0 一样，1 末尾一段一样（首创·郎园Station），2 从头对上，3 带着，5 只是像，9 不沾边 */
function near(k: string, p: Poi): number {
  const name = flat(bare(p.name)),
    all = [flat(p.name), name, ...p.alias.flatMap((x) => [flat(x), flat(bare(x))])]
  if (all.some((x) => same(x, k))) return 0
  const parts = bare(p.name).split(/[·•・|\-—]/)
  if (parts.length > 1 && flat(parts[parts.length - 1]) === k) return 1
  if (name.startsWith(k) || short(name).startsWith(k)) return 2
  if (all.slice(1).some((x) => x.includes(k))) return 3
  return k.length >= 4 && alike(k, name) >= 0.5 ? 5 : 9
}
/** 说的字里有几成按顺序出现在名字里 */
export const alike = (q: string, name: string): number => shared(flat(q), flat(name)) / (flat(q).length || 1)

interface Said {
  /** 拿去搜的字 */ words: string
  /** 网址里写着、或者人说了的区 */ area: string
  /** 网址里写着的路名 */ road: string
}
/** 「凤凰中心（昌平区）」拆成名字和区 */
export function saidOf(q: string): Said {
  const x = q.trim(),
    tail = new RegExp(`^(.+)[（(](${AREAS})区([^（()）]*)[)）]$`).exec(x)
  if (tail) return { words: tail[1], area: tail[2], road: tail[3] }
  return { words: x.replace(/(附近|旁边|边上|周边|一带|那边)$/, ''), area: '', road: '' }
}
const regionOf = (s: Said): string => AREA[s.area] ?? '110000'

/** 地址里的路名，用来分清同一个区里同名的两处 */
const roadOf = (x: string): string => /([\u4e00-\u9fa5]{1,8}?(?:大街|街|路|胡同|大道|巷))/.exec(x)?.[1] ?? ''
const tidy = (p: Poi): string =>
  p.address
    .replace(/[（(][^（()）]*(?:步行|旁)[^（()）]*[)）]/g, '')
    .replace(/^北京市/, '')
    .replace(new RegExp(`^(${AREAS})区`), '')

interface Row {
  p: Poi
  i: number
  kind: number
  how: number
  like: number
}
const score = (x: Row): number => (x.how < 2 ? 0 : x.how < 5 ? 1 : 2) + [0, 0.5, 3][x.kind]
/** b 是不是 a 里面的一座楼、一个厅，或者就在跟前。连锁的两家店挨得近，也各算一处 */
function within(a: Row, b: Row): boolean {
  const km = distKm(a.p.at[0], a.p.at[1], b.p.at[0], b.p.at[1])
  if (flat(bare(a.p.name)) === flat(bare(b.p.name)) && branch(a.p.name) && branch(b.p.name)) return false
  return km < 0.6 || (km < 2 && a.how < 2 && flat(b.p.name).startsWith(flat(bare(a.p.name))))
}
/** 从一页结果里挑：像的在前，场馆在前。同一处的子楼、子厅并成一处；停车场、车站、名字不沾边的不要 */
function order(q: string, list: Poi[]): Row[] {
  const said = saidOf(q),
    k = flat(said.words),
    // 「昌平凤凰中心」：高德登记的名字里没有区名，去掉再比；「朝阳公园」本来就带着，所以两种都比
    head = new RegExp(`^(?:北京市?)?(${AREAS})区?(.{2,})$`).exec(said.words)
  if (!k) return []
  const rows = list.flatMap((p, i): Row[] => {
    if (said.area && p.area !== `${said.area}区`) return []
    const kind = kindOf(p.type),
      whole = near(k, p),
      how = whole > 4 && head && p.area === `${head[1]}区` ? Math.min(whole, near(flat(head[2]), p)) : whole
    return kind > 2 || how > 5 ? [] : [{ p, i, kind, how, like: alike(k, bare(p.name)) }]
  })
  // 有正经地方时，店铺和公司就不列了；有对上名字的，只是像的也不列
  const hit = rows.filter((x) => x.how < 5),
    good = hit.filter((x) => x.kind < 2),
    use = good.length ? good : hit.length ? hit : rows.filter((x) => !x.kind)
  use.sort(
    (a, b) =>
      Number(tidy(b.p).includes(said.road)) - Number(tidy(a.p).includes(said.road)) ||
      score(a) - score(b) ||
      (a.how > 4 ? b.like - a.like : 0) ||
      a.i - b.i,
  )
  // 名字一字不差的已经有了，光是名字里带着它的酒店、小区就不列了；场馆照列
  const sure = use.some((x) => x.how === 0),
    kept: Row[] = []
  for (const x of use) if (!(sure && x.kind && x.how > 1) && !kept.some((y) => within(y, x))) kept.push(x)
  return kept
}

/** 名字连括号最多这么长，和 spotName 一样：再长，写进网址会被截断 */
const LONG = 20
const label = (name: string, mark: string): string =>
  mark ? `${name.slice(0, LONG - mark.length - 2)}（${mark}）` : name.slice(0, LONG)
/** 挑出前几处，各起一个名字。名字写进网址，重新打开时只凭它再搜一次，所以当场先核一遍：
 *  光写名字认得回这一处就只写名字，认不回的带上分店名、区，再不行带上路名，还认不回就不列。
 *  按别名找到的，和这一页放满了的，看不全有没有同名的，也带上区 */
export function choose(q: string, list: Poi[], max = 5): Cand[] {
  const k = flat(saidOf(q).words),
    full = list.length >= 25,
    rows = order(q, list),
    out: Cand[] = []
  for (const { p, i, how } of rows) {
    if (out.length >= max) break
    const name = bare(p.name),
      own = branch(p.name),
      twins = rows.filter((x) => x.i !== i && flat(bare(x.p.name)) === flat(name)),
      road = p.area + roadOf(tidy(p)),
      // 名字够长的，再带上区就要被截断；这么长的名字重不了
      unsure =
        twins.length > 0 ||
        (name.length + p.area.length + 2 <= LONG && flat(name) !== k && (full || !flat(name).includes(k))),
      marks = [
        ...(unsure ? [] : ['']),
        ...(own && own.length <= 10 ? [own] : []),
        // 同一个区里就有同名的，光写区分不清
        ...(twins.some((x) => x.p.area === p.area) ? [road, p.area] : [p.area, road]),
      ],
      mark = marks.find((m) => order(label(name, m), list)[0]?.i === i)
    if (mark != null) out.push({ name: label(name, mark), at: p.at, area: p.area, address: tidy(p), alike: how > 4 })
  }
  return out
}

/** 像门牌、路口这样写得清楚的地址：先问地理编码。「3号航站楼」「1号线」不是门牌 */
export const isDoor = (q: string): boolean =>
  /[\u4e00-\u9fa5](?:甲|乙|丙)?\d+(?:号(?!线|航站楼|门|馆|厅|口)|弄|号楼|栋)/.test(q) ||
  /(路口|交叉口|交汇处|交界处)$/.test(q.trim())

/** 按名字找：网址里写着区的，只在那个区里找 */
export async function findPoi(q: string, rest: AmapRest, max?: number, signal?: AbortSignal): Promise<Cand[]> {
  const said = saidOf(q)
  return choose(q, await rest.search(said.words, signal, regionOf(said)), max)
}
