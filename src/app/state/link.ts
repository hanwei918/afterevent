/** 把当前设定写进网址的 # 后面，刷新、收藏、转发都还是这一场。只写和默认值不同的几项。
 *  不写的：Key，以及高德量回来的路程、行车时间和上客点。
 *  分两段：前一段是哪一场，toHash 写、fromHash 读；后一段是现在看哪，seenHash 写、seenFrom 读。
 *  散场后回填的数跟在后面，realHash 写、realFrom 读；它不算「哪一场」 */
import { canExtend, CITY, EARLIEST, LATEST, LATEST_LATE, PAGES, SIZES, type City, type Page } from './page.ts'
import { CASES, caseScenario, isCase } from '../analysis/cases.ts'
import { serviceOf } from './event.ts'
import {
  DEFAULTS,
  planned,
  sooner,
  typical,
  withLine,
  type Notice,
  type Packs,
  type Scenario,
  type Venue,
} from './scenario.ts'
import { clockOf, isClock, stationOf, type Real } from '../sheet/review.ts'
import { venueIn } from './spot.ts'
import type { Tab } from './store.ts'
import { MAX_BUSES } from './worker.ts'

const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** 数字型的几项：网址里的短名、下限、上限、要不要取整 */
const NUMS: [string, keyof Scenario, number, number, boolean][] = [
  ['n', 'attendance', 1, 200000, true],
  ['metro', 'metroShare', 0.05, 0.95, false],
  ['away', 'visitorShare', 0, 1, false],
  ['clear', 'clearMin', 5, 120, true],
  ['early', 'earlyShare', 0, 0.6, false],
  ['load', 'baseLoad', 0, 0.9, false],
  ['gate', 'gateFactor', 0.2, 4, false],
  ['gate2', 'gateRest', 0.2, 5, false],
  ['pace', 'pace', 30, 100, true],
  ['usual', 'usual', 0, 20, true],
  ['dense', 'rushMin', 0, 120, true],
  ['longer', 'rushMore', 0, 60, true],
  ['fare', 'busYuan', 1, 99999, true],
  ['wage', 'crewYuan', 1, 9999, true],
  ['cabs', 'cabBays', 1, 500, true],
  ['cabmin', 'cabMin', 1, 15, true],
  ['blind', 'blind', 0, 1, false],
  ['mile', 'lastMile', 1, 5, true],
  ['near', 'near', 0, 60, true],
  ['empty', 'specials', 0, 8, true],
  ['bus', 'buses', 0, MAX_BUSES, true],
  ['stops', 'busStops', 1, 8, true],
  ['lane', 'lane', 0, 1, false],
]
export const showAt = (v: Venue): Scenario =>
  ({ ...DEFAULTS, venue: v.id, ...typical(v), oneWay: undefined, notice: undefined, noStop: undefined }) as Scenario
/** 网址空着时看的那一场 */
export const firstShow = (packs: Packs): Scenario => showAt(packs.venues[0])
/** 场馆在网址里怎么写：高德找到的点只写「~名字」，坐标是高德的，不存；别的都写编号 */
const atOf = (id: string) => (id[0] === '~' ? `~${id.split(',').slice(2).join(',')}` : id)
const venueAt = (packs: Packs, at: string): Venue | undefined =>
  at[0] === '~' ? packs.venues.find((v) => v.id[0] === '~' && atOf(v.id) === at) : venueIn(packs, at)

/** 每条线都延的缩成「全线-30」，不一样的几条跟在后面，「8号线-0」是这一条不延。短不了就照旧一条一条写 */
const ALL = '全线'
function lateText(s: Scenario, lines: string[]): string {
  // 只延一头的，后面多写一个方向号：「8号线-30-0」；两头都延的和以前的网址一样
  const way = (l: string) => s.oneWay?.[l],
    one = (l: string) => [l, s.extend[l] || 0, way(l) ?? []].flat().join('-'),
    late = Object.keys(s.extend).filter((l) => s.extend[l] > 0),
    each = late.map(one).join(','),
    both = late.filter((l) => way(l) == null).map((l) => s.extend[l]),
    most = both.reduce((a, b) => (both.filter((x) => x === b).length > both.filter((x) => x === a).length ? b : a), 0),
    odd = [...new Set([...lines, ...late])].filter((l) => s.extend[l] !== most || way(l) != null),
    all = [`${ALL}-${most}`, ...odd.map(one)].join(',')
  return lines.length && most && all.length < each.length ? all : each
}

/** nets 用来认出「每条线都延」；不给就一条一条写，读回来是同一场 */
export function toHash(s: Scenario, venues: Venue[], nets?: Packs['networks']): string {
  const v = venues.find((x) => x.id === s.venue)!,
    k = CASES.find((c) => isCase(c, s))
  const from = k ? ({ ...caseScenario(k) } as Scenario) : showAt(v),
    out: string[] = k ? [k.id] : []
  const put = (name: string, x: string) => out.push(`${name}=${encodeURIComponent(x)}`)
  if (!k && v.id !== venues[0].id) put('at', atOf(v.id))
  if (!k && s.date) put('day', s.date)
  if (s.service !== (k ? from.service : s.date ? serviceOf(s.date) : from.service)) put('table', s.service)
  if (s.end !== from.end) put('end', clock(s.end))
  if (sooner(s) > 0) put('was', clock(planned(s)))
  for (const [name, key] of NUMS) if (s[key] !== from[key]) put(name, String(+(s[key] as number).toFixed(4)))
  const late = lateText(s, nets?.[s.service].lines.map((l) => l.n) ?? [])
  if (late) put('extend', late)
  const wide = Object.entries(s.gateTo ?? {}).filter(([, x]) => x > 0)
  if (wide.length) put('gates', wide.map(([a, x]) => `${a}-${x}`).join(','))
  if (s.gateAs)
    put(
      'rate',
      Object.entries(s.gateAs)
        .map(([a, x]) => `${a}-${x}`)
        .join(','),
    )
  if (!same(s.notice, from.notice))
    put(
      'notice',
      (s.notice ?? []).map((n) => [n.line, n.station, clock(n.until), n.to ?? ''].join('-')).join(',') || 'none',
    )
  if (s.closed?.length) put('closed', s.closed.join(','))
  if (s.noStop) put('avenue', '1')
  if (s.skip?.length) put('skip', s.skip.join(','))
  if (!same(s.tickets, from.tickets))
    put(
      'from',
      Object.entries(s.tickets ?? {})
        .map(([d, x]) => `${d}-${+x.toFixed(4)}`)
        .join(',') || 'none',
    )
  if (s.name) put('name', s.name)
  return out.join('&')
}
/** 场次名字最多这么长：再长，单子页眉就要折行 */
export const NAME_MAX = 20
export const nameOf = (x: string): string | undefined =>
  [...x.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, NAME_MAX).join('') || undefined

function split(hash: string) {
  const parts = hash.replace(/^#/, '').split('&').filter(Boolean),
    k = CASES.find((c) => c.id === parts[0]),
    q = new Map<string, string>()
  for (const p of k ? parts.slice(1) : parts) {
    const i = p.indexOf('=')
    if (i > 0)
      try {
        q.set(p.slice(0, i), decodeURIComponent(p.slice(i + 1)))
      } catch {
        /* 网址被截断了，这一项不要 */
      }
  }
  return { parts, k, q }
}
/** 网址里的场馆是高德找到的地方，只有名字：返回这个名字，请高德再找一次。这次打开以来找过的不用再找 */
export function lostPlace(hash: string, packs: Packs): string | undefined {
  const { k, q } = split(hash),
    at = q.get('at') ?? ''
  return !k && at[0] === '~' && at.length > 1 && !venueAt(packs, at) ? at.slice(1) : undefined
}

/** 读回来：逐项校验，看不懂的那一项就用默认值 */
export function fromHash(hash: string, packs: Packs): Partial<Scenario> | undefined {
  const { parts, k, q } = split(hash)
  if (!parts.length) return undefined
  const v = venueAt(packs, k ? k.set.venue! : (q.get('at') ?? packs.venues[0].id))
  if (!v || (!k && !q.size)) return undefined
  const s = (k ? { ...caseScenario(k) } : showAt(v)) as Scenario
  // 零点以后的，写 00:30 或 24:30 都认：手写网址的人多半写前一种
  const time = (x: string | undefined, lo: number, hi: number) => {
    const m = /^(\d{2}):([0-5]\d)$/.exec(x ?? ''),
      t = m ? (+m[1] < 12 ? +m[1] + 24 : +m[1]) * 60 + +m[2] : NaN
    return t >= lo && t <= hi ? t : null
  }
  const list = (name: string) => (q.get(name) ?? '').split(',').filter(Boolean)

  const day = q.get('day')
  if (
    !k &&
    day &&
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    !Number.isNaN(Date.parse(day)) &&
    new Date(day).toISOString().startsWith(day)
  ) {
    s.date = day
    s.service = serviceOf(day)
  }
  s.name = nameOf(q.get('name') ?? '')
  const table = q.get('table')
  if (table === 'weekday' || table === 'weekend') s.service = table
  s.end = time(q.get('end'), 20 * 60 + 30, 24 * 60 + 40) ?? s.end
  // 请主办方提前散场的：原定几点。只认比现在晚、两小时以内的
  const was = time(q.get('was'), s.end + 1, Math.min(24 * 60 + 40, s.end + 120))
  if (was != null) s.orig = was
  for (const [name, key, lo, hi, whole] of NUMS) {
    const x = q.has(name) ? Number(q.get(name)) : NaN
    if (x >= lo && x <= hi) (s as any)[key] = whole ? Math.round(x) : x
  }
  const net = packs.networks[s.service],
    line = (n: string) => net.lines.some((l) => l.n === n),
    stop = (n: string) => net.stations.some((x) => x.n === n)
  for (const x of list('extend')) {
    const m = /^(.+?)-(\d+)(?:-(\d))?$/.exec(x),
      l = net.lines.find((y) => y.n === m?.[1])
    if (!m || +m[2] > 180) continue
    if (m[1] === ALL) for (const { n } of net.lines) Object.assign(s, withLine(s, n, +m[2]))
    if (!l) continue
    // 方向号写错了，就当两头都延
    Object.assign(s, withLine(s, l.n, +m[2], m[3] && +m[3] < l.dirs.length ? +m[3] : undefined))
  }
  const wide = list('gates')
    .map((x) => /^(.+)-(\d+)$/.exec(x))
    .filter((m) => m && v.access.some((a) => a.station === m[1]) && +m[2] > 0 && +m[2] <= 1000)
  if (wide.length) s.gateTo = Object.fromEntries(wide.map((m) => [m![1], +m![2]]))
  const rate = list('rate')
    .map((x) => /^(.+)-(\d+)$/.exec(x))
    .filter((m) => m && v.access.some((a) => a.station === m[1]) && +m[2] >= 20 && +m[2] <= 600)
  if (rate.length) s.gateAs = Object.fromEntries(rate.map((m) => [m![1], +m![2]]))
  if (q.has('notice')) {
    const ns = list('notice')
      .map((x) => x.split('-'))
      .flatMap(([l, st, t, to]): Notice[] => {
        const until = time(t, 20 * 60, 26 * 60)
        return line(l) && stop(st) && until != null && (!to || stop(to))
          ? [{ line: l, station: st, until, ...(to && { to }) }]
          : []
      })
    s.notice = ns.length ? ns : undefined
  }
  const shut = list('closed').filter((x) => v.access.some((a) => a.station === x))
  if (shut.length && shut.length < v.access.length) s.closed = shut
  if (q.get('avenue') === '1') s.noStop = []
  const skip = list('skip').filter((x) => packs.networks[s.service].stations.some((y) => y.n === x))
  if (skip.length) s.skip = skip
  if (q.has('from')) {
    const zones = new Set(Object.values(packs.district ?? {})),
      t = list('from')
        .map((x) => /^(.+)-([\d.]+)$/.exec(x))
        .filter((m) => m && zones.has(m[1]) && +m[2] > 0 && +m[2] <= 1)
        .map((m) => [m![1], +m![2]] as const)
    s.tickets = t.length ? Object.fromEntries(t) : undefined
  }
  return s
}

/** 现在看哪：和这一场怎么算没有关系，只管屏幕停在什么地方 */
export interface Seen {
  page: Page
  /** 单子翻到哪一页；null 是没在看：电脑上单子合着，手机上停在头一页 */
  tab: Tab | null
  /** 地图上选中的片区，写站名 */
  area: string | null
  /** 地图落到场馆边上看站口，网址里写 look=gate */
  gate: boolean
  /** 全城图怎么看。不在那一页时不写进网址，读回来是默认的 */
  city: City
}
const TABS: Tab[] = ['who', 'how', 'sheet', 'basis']
export const SEEN = ['tab', 'area', 'look', 'page', 'c-table', 'c-n', 'c-late', 'c-end', 'c-at', 'real']

export function seenHash({ page, tab, area, gate, city: c }: Seen): string {
  const out: [string, string][] = []
  if (tab) out.push(['tab', tab])
  if (area) out.push(['area', area])
  if (gate) out.push(['look', 'gate'])
  if (page !== 'show') out.push(['page', page])
  if (page === 'city') {
    if (c.service !== CITY.service) out.push(['c-table', c.service])
    if (c.people !== CITY.people) out.push(['c-n', String(c.people)])
    if (c.extended && canExtend(c)) out.push(['c-late', '30'])
    if (c.at != null) out.push(['c-end', clock(c.at)])
    if (c.stations.length) out.push(['c-at', c.stations.slice(0, 2).join(',')])
  }
  return out.map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&')
}

export function seenFrom(hash: string, packs: Packs): Seen {
  const { q } = split(hash),
    stop = (n: string) => packs.networks.weekend.stations.some((x) => x.n === n),
    tab = TABS.find((x) => x === q.get('tab')),
    area = q.get('area') ?? '',
    c: City = { ...CITY }
  const table = q.get('c-table'),
    n = Number(q.get('c-n')),
    m = /^(\d{2}):([0-5]\d)$/.exec(q.get('c-end') ?? ''),
    t = m ? +m[1] * 60 + +m[2] : NaN
  if (table === 'weekday' || table === 'weekend') c.service = table
  if (SIZES.includes(n)) c.people = n
  c.extended = q.get('c-late') === '30' && canExtend(c)
  if (t >= EARLIEST && t <= (c.extended ? LATEST_LATE : LATEST) && t % 5 === 0) c.at = t
  c.stations = [...new Set((q.get('c-at') ?? '').split(','))].filter(stop).slice(0, 2)
  return {
    page: PAGES.find((x) => x === q.get('page')) ?? 'show',
    tab: tab ?? null,
    area: stop(area) ? area : null,
    gate: q.get('look') === 'gate',
    city: c,
  }
}
/** 回填的数写成一串：「end@22:20,奥体中心-1900,奥体中心@22:40」，时刻用 @，人数、班数用 -。本机存的也是这一串 */
export const realText = (x: Real): string =>
  Object.entries(x)
    .map(([k, n]) => (isClock(k) ? `${k}${clock(n)}` : `${k}-${n}`))
    .join(',')
/** 单子上除了站名，还有这几格 */
const CELLS = ['end@', 'dense@', 'runs', 'riders', 'left']
/** 读回来：看不懂的那一格不要。known 认站名 */
export function readReal(text: string, known: (station: string) => boolean): Real {
  const out: Real = {}
  for (const x of text.split(',')) {
    const m = /^(.+?)(?:@(.+)|-(\d{1,6}))$/.exec(x),
      key = m && (m[2] ? `${m[1]}@` : m[1]),
      n = m && (m[2] ? clockOf(m[2]) : +m[3])
    if (key && n != null && (CELLS.includes(key) || known(m![1]))) out[key] = n
  }
  return out
}
/** 认得哪些站：单子上怎么写就怎么认 */
export const stationIn = (packs: Packs): ((n: string) => boolean) => {
  const all = new Set(packs.networks.weekend.stations.map((x) => stationOf(x.n)))
  return (n) => all.has(n)
}
export const realHash = (x: Real): string => (Object.keys(x).length ? `real=${encodeURIComponent(realText(x))}` : '')
/** 网址里没写、或者一格都看不懂，是 null */
export function realFrom(hash: string, packs: Packs): Real | null {
  const x = readReal(split(hash).q.get('real') ?? '', stationIn(packs))
  return Object.keys(x).length ? x : null
}

/** 网址里说场次的那一段，原样取出来。带 Key 的那一项就算还在，也不跟着走 */
export const sceneOf = (hash: string): string =>
  hash
    .replace(/^#/, '')
    .split('&')
    .filter((p) => p && ![...SEEN, 'live'].includes(p.split('=')[0]))
    .join('&')
