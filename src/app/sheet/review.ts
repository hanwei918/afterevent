/** 散场后回填：预估从协调会单里取，和人填的实际数比，说先改哪一项假设、改成多少。
 *  只管算和措辞：界面在 ui/Refill.tsx，数存在哪看 refill.ts，写进网址看 link.ts。
 *
 *  规则，从上往下看，一次只改一项：
 *  1. 几点散对不上：先改散场时刻，后面每个数都跟着它走。
 *  2. 地铁停止加密的钟点对不上：改 rushMin。
 *  3. 只有主要站口的队伍对不上，改 gateFactor；只有别的站对不上，改 gateRest；几个站往同一头偏，改 metroShare。
 *     有的长有的短，改哪一项都对不齐，照实说。
 *  4. 接驳车的班数、人数：假设里没有「多少人肯去坐车」这一项，没有可改的。
 *  5. 还剩多少人：是结果，不是假设 */
import { clock as hm } from '../../engine/network.ts'
import { brief } from './brief.ts'
import { CURVE } from '../analysis/curve.ts'
import { DOUBTS } from '../analysis/doubt.ts'
import { KNOBS } from '../state/knobs.ts'
import type { Runsheet } from './runsheet.ts'
import type { Model, Scenario } from '../state/scenario.ts'
import { enlarge, fits, squeeze, type Block, type Sheet } from './sheet.ts'
import { AUTO_NOTE } from '../state/spot.ts'
import { about, at, gap, placeText, tidy } from '../text/text.ts'

/** 人填的实际数，没填的格子就没有这一项。键是格子的短名：时刻以 @ 结尾，记分钟；站外队伍用站名 */
export type Real = Record<string, number>
export interface Cell {
  key: string
  what: string
  est: number
  /** 时刻没有单位 */
  unit?: '人' | '班'
  /** 不到这么多人就当没有 */
  least?: number
}
/** 要问同一个人的几格，排在一起 */
export interface Line {
  /** 谁最清楚这个数 */
  who: string
  cells: Cell[]
}

/** 差多少算对不上：人数差几成、时刻差几分钟 */
export const PART = 0.2,
  MINUTES = 10
/** 最多填几个站；站外不到 50 人就当不排队，和单子上的写法一样 */
const GATES = 4,
  QUEUE = 50
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const list = (xs: string[]) => xs.join('、')
export const isClock = (key: string): boolean => key.endsWith('@')
/** 「22:20」「00:30」「24:30」都认，中午以前的算次日。认不出是空的 */
export function clockOf(x: string): number | null {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(x.trim())
  return m && +m[1] < 30 ? (+m[1] < 12 ? +m[1] + 24 : +m[1]) * 60 + +m[2] : null
}

/** 要填的几行。单子上没有这个安排，就没有这一行 */
export function linesOf(r: Runsheet): Line[] {
  const c = r.core,
    runs = sum(r.stops.map((x) => x.runs)),
    out: Line[] = [{ who: '场馆', cells: [{ key: 'end@', what: '几点散场', est: c.end }] }]
  for (const g of r.gates.filter((x) => x.people >= 20).slice(0, GATES))
    out.push({
      who: '地铁',
      cells: [
        { key: g.station, what: `${g.station}站外队伍最长`, est: g.peak, unit: '人', least: QUEUE },
        // 估的是不排队，就没有「最长在几点」可比
        ...(g.peak >= QUEUE ? [{ key: `${g.station}@`, what: '那时几点', est: g.peakAt }] : []),
      ],
    })
  if (c.dense?.until != null)
    out.push({
      who: '地铁',
      cells: [{ key: 'dense@', what: '地铁几点停止加密', est: c.dense.until }],
    })
  if (runs)
    out.push({
      who: '车队',
      cells: [
        { key: 'runs', what: '接驳车发了几班', est: runs, unit: '班' },
        { key: 'riders', what: '一共送了几人', est: sum(r.stops.map((x) => x.riders)), unit: '人', least: 20 },
      ],
    })
  if (c.quit != null)
    out.push({
      who: '网约车平台',
      cells: [{ key: 'left', what: `${at(c.quit)} 以后，还剩多少人要另叫车`, est: c.plan, unit: '人', least: 20 }],
    })
  return out
}

/** 比的时候人数两头都照单子上的写法取整，读的人自己减一遍对得上 */
const flat = (c: Cell, n: number): number => (c.unit !== '人' ? n : n < (c.least ?? 0) ? 0 : gap(0, n))
export const diffOf = (c: Cell, real: number): number => flat(c, real) - flat(c, c.est)
export const isOff = (c: Cell, real: number): boolean => {
  const d = Math.abs(diffOf(c, real))
  return c.unit ? d > 0 && d >= flat(c, c.est) * PART : d >= MINUTES
}
export const estText = (c: Cell): string =>
  !c.unit
    ? at(c.est)
    : c.unit === '班'
      ? `${c.est} 班`
      : flat(c, c.est)
        ? `约 ${about(c.est)} 人`
        : c.least === QUEUE
          ? '不排队'
          : '没有'
const realText = (c: Cell, x: number): string => (c.unit ? `${x.toLocaleString('zh-CN')} ${c.unit}` : at(x))
/** 「多约 1,050 人」「早 20 分钟」 */
export function diffText(c: Cell, real: number): string {
  const d = diffOf(c, real),
    n = Math.abs(d).toLocaleString('zh-CN')
  if (!d) return '一样'
  if (!c.unit) return `${d < 0 ? '早' : '晚'} ${n} 分钟`
  return `${d < 0 ? '少' : '多'}${c.unit === '班' ? '' : '约'} ${n} ${c.unit}`
}

export type FitKey = 'gateFactor' | 'gateRest' | 'metroShare'
/** 交给引擎去试的：试哪一项，填了的各站实际最长多少人 */
export interface Try {
  key: FitKey
  real: Real
}
export interface Fit {
  key: FitKey
  /** 改成多少；只改这一项对不上，是 null */
  value: number | null
  /** 看的是哪几个站，实际一共多少人 */
  stations: string[]
  want: number
  /** 照 value 重算有多少人；对不上时是最接近的那个数 */
  got: number
  /** 实际的队伍比估的长 */
  long: boolean
  /** 对不上的是哪一种：这几个站凑得上，可填了的别的站反而差得更多 */
  clash?: true
}
/** 现成的一项改动 */
export interface Change {
  /** 「散场时刻」「坐地铁走的比例」，和「依据」页上的叫法一样 */
  name: string
  from: string
  to: string
  patch: Partial<Scenario>
}
export interface Advice {
  filled: number
  off: number
  /** 先改哪一项。change 是现成的，tries 要引擎试过才知道；两样都没有就是没有可改的 */
  first: { why: string; change?: Change; tries?: Try } | null
  /** 没有按钮的几句；都对得上时，也在这里说一句 */
  more: string[]
}

/** 单子上这个站叫什么 */
export const stationOf = (n: string): string => tidy(placeText(n))
/** 主要站口在单子上的名字 */
export const mainOf = (model: Model, s: Scenario): string => stationOf(model.mainGate(s).station)
const knobOf = (key: keyof Scenario) => KNOBS.find((k) => k.key === key)!
const nameOf = (key: keyof Scenario, s: Scenario, model: Model): string => {
  const { name } = knobOf(key)
  return typeof name === 'string' ? name : name(s, model)
}
/** 改一项假设，写成「依据」页上的那个叫法 */
export function changeOf(model: Model, s: Scenario, key: FitKey | 'rushMin', value: number): Change {
  const show = (x: number) => knobOf(key).show(x, s, model)
  return { name: nameOf(key, s, model), from: show(s[key]), to: show(value), patch: { [key]: value } }
}

export function adviceOf(model: Model, s: Scenario, r: Runsheet, real: Real): Advice {
  const cells = linesOf(r).flatMap((x) => x.cells),
    has = cells.filter((c) => real[c.key] != null),
    off = has.filter((c) => isOff(c, real[c.key])),
    bad = (key: string) => off.find((c) => c.key === key),
    more: string[] = []
  let first: Advice['first'] = null

  const end = bad('end@'),
    dense = bad('dense@')
  if (end) first = endFirst(s, end, real['end@'])
  else if (dense) {
    const min = Math.round((real['dense@'] - s.end - (s.rushMore ?? 0)) / 10) * 10
    first = {
      why: `地铁比估的${diffText(dense, real['dense@'])}停止加密。${s.rushMore ? `另外请它多撑的 ${s.rushMore} 分钟照旧算在里面。` : ''}`,
      // 只撑到散场后 10 分钟，等于一列都没加
      change: changeOf(model, s, 'rushMin', min <= 10 ? 0 : Math.min(120, min)),
    }
  } else first = gatesFirst(model, s, r, real)

  if (!first && off.some((c) => c.what === '那时几点'))
    more.push('队伍的人数对得上，只是钟点对不上：去「依据」页调「走空场馆要多久」，再回来比。')
  if (bad('runs') || bad('riders')) more.push(busSay(cells, real))
  if (bad('left'))
    more.push(
      first
        ? '还剩多少人，是算出来的结果，不是假设。先改上面这一项，再看它。'
        : '还剩多少人，是算出来的结果，不是假设。别的几格都填上再看；要是只有它对不上，就先记下来，下一场再比。',
    )
  if (has.length && !off.length)
    more.push(
      // 只有钟点对上，说明不了什么
      has.filter((c) => c.unit).length > 1
        ? '填了的都对得上，这一套假设下一场可以接着用。对上一场，不等于场场都准，下一场散了接着填。'
        : '填了的都对得上。再填几格，最要紧的是各站的队伍和还剩多少人，填了才看得出假设准不准。',
    )
  return { filled: has.length, off: off.length, first, more }
}

function endFirst(s: Scenario, c: Cell, real: number): NonNullable<Advice['first']> {
  const why = `散得比估的${diffText(c, real)}，后面每个数都跟着它走。先改成实际的，再比别的。`,
    to = CURVE.to - 10
  if (real < CURVE.from || real > to)
    return { why: `${why.split('。')[0]}。这里只算得了 ${hm(CURVE.from)} 到${at(to)} 散的场次，改不了。` }
  return {
    why,
    change: {
      name: '散场时刻',
      from: at(s.end),
      to: at(real),
      // 请主办方提前散的那一场：实际仍比原定早，就还记着原定几点
      patch: { end: real, orig: s.orig && s.orig > real ? s.orig : undefined },
    },
  }
}

function gatesFirst(model: Model, s: Scenario, r: Runsheet, real: Real): Advice['first'] {
  const main = mainOf(model, s),
    all = linesOf(r).flatMap((x) => x.cells.filter((c) => c.least === QUEUE)),
    has = all.filter((c) => real[c.key] != null),
    off = has.filter((c) => isOff(c, real[c.key])),
    long = off.filter((c) => diffOf(c, real[c.key]) > 0).length,
    mine = off.some((c) => c.key === main),
    rest = off.filter((c) => c.key !== main)
  if (!off.length) return null
  const way = long ? '长' : '短',
    tries = (key: FitKey): Try => ({ key, real: Object.fromEntries(has.map((c) => [c.key, real[c.key]])) })
  if (long && long < off.length)
    return {
      why: '有的站队伍比估的长，有的站短，改哪一项都对不齐。先问清当晚哪个口没开、人往哪边引，记下来。',
    }
  if (has.length === 1)
    return {
      why: `${off[0].key}站的队伍比估的${way}，先看站口。${all.length > 1 ? `只填了这一个站；再填一个，才分得清是不是整场坐地铁的人${long ? '多' : '少'}了。` : ''}`,
      tries: tries(mine ? 'gateFactor' : 'gateRest'),
    }
  if (mine && rest.length)
    return {
      why: `${list(off.map((c) => c.key))}站的队伍都比估的${way}，先看坐地铁的人是不是${long ? '多' : '少'}了。`,
      tries: tries('metroShare'),
    }
  return mine
    ? {
        why: `填了的 ${has.length} 个站里，只有${main}站的队伍比估的${way}，先看这个站口。`,
        tries: tries('gateFactor'),
      }
    : {
        why: `对不上的是${list(rest.map((c) => c.key))}站，队伍比估的${way}，先看${rest.length > 1 ? '这几个' : '这个'}站口。`,
        tries: tries('gateRest'),
      }
}

/** 接驳车没有可改的假设，只提醒下一场按实际的上座率估 */
function busSay(cells: Cell[], real: Real): string {
  if (real.runs === 0 || real.riders === 0) return '接驳车当晚没有送人。先问清车队和引导是哪里断了，不用改假设。'
  const est = (k: string) => cells.find((c) => c.key === k)!.est,
    each = real.runs > 0 && real.riders != null ? Math.round(real.riders / real.runs) : null
  return `接驳车对不上，没有可改的：我们的假设里没有「多少人肯去坐车」这一项。${
    each != null
      ? `实际平均每班坐了 ${each} 人，单子上是每班 ${Math.round(est('riders') / est('runs'))} 人。下一场要几辆，按每班 ${each} 人算。`
      : '把班数和人数都填上，算得出平均每班坐了几人，下一场要几辆就按它算。'
  }`
}

/** 引擎试完怎么说。change 是空的，就是只改这一项对不上 */
export function fitSay(model: Model, s: Scenario, f: Fit): { change?: Change; say: string } {
  const who = f.stations.length > 1 ? `这 ${f.stations.length} 个站的队伍最长时加起来` : `${f.stations[0]}站的队伍最长`,
    got = f.got < QUEUE ? '几乎不排队' : `约 ${about(f.got)} 人`
  if (f.value != null)
    return {
      change: changeOf(model, s, f.key, f.value),
      say: `照这个数重算，${who}${got}，实际是 ${about(f.want)} 人。别的数也会跟着变，套用后再看一遍。`,
    }
  // 说定了放多快的站，站口那一项调慢了也不管用
  const said = model.gates(s).filter((a) => f.stations.includes(stationOf(a.station)) && s.gateTo?.[a.station]),
    slow = f.key !== 'metroShare' && f.long && !f.clash
  return {
    say: `只改「${nameOf(f.key, s, model)}」对不上：${
      f.clash
        ? `${list(f.stations)}站对得上了，别的站又差得更多。`
        : slow
          ? `站口放得再慢，人会绕去别的站，这里最多约 ${about(f.got)} 人，到不了 ${about(f.want)} 人。`
          : `能调的范围里，${who}最接近也是${got}，实际是 ${about(f.want)} 人。`
    }可能是别的原因：${
      said.length
        ? `先问${list(said.map((a) => `${stationOf(a.station)}站口当晚有没有放到每分钟 ${s.gateTo![a.station]} 人`))}。`
        : slow
          ? '当晚有没有人把观众往别的站引，别的站口有没有关，先问清、记下来。'
          : '当晚的封路、限流和引导，先问清、记下来。'
    }`,
  }
}

/** 一小格多大：站口按 5%，坐地铁的比例按 1%，写出来都好读 */
const STEP: Record<FitKey, number> = { gateFactor: 0.05, gateRest: 0.05, metroShare: 0.01 }
/** 先隔几小格试一次 */
const WIDE = 4
/** 在哪个范围里试：误差推演用的上下限，两头各再放宽一半；站口最慢到四成，和「依据」页的滑块一样 */
export function reachOf(key: FitKey, s: Scenario): [number, number] {
  const [lo, hi] = DOUBTS.find((d) => d.key === key)!.range(s),
    more = (hi - lo) / 2
  return [Math.max(key === 'metroShare' ? 0.05 : 0.4, lo - more), Math.min(key === 'metroShare' ? 0.95 : 4, hi + more)]
}
/** 各站外面队伍最长多少人，和单子上是同一个数 */
export const peaksOf = (model: Model, s: Scenario): Real => {
  const { queueLen } = model.solve(s).crowd
  return Object.fromEntries(
    model.gates(s).map((a, i) => [stationOf(a.station), queueLen[i].reduce((x, y) => Math.max(x, y), 0)]),
  )
}
/** 用引擎真的算：改哪个数，队伍最长的人数最接近实际。tick 每算一场让出一次，返回 true 就停，结果是 undefined。
 *  不用二分：站口放慢了，人会绕去别的站，队伍不是一路变长的。先隔着试，再在最近的那一处细试。
 *  只往说得通的一头试：队伍比估的长，是站口慢了、或者坐地铁的人多了；反过来的数就算凑得上，也不能劝人照着改 */
export async function fit(
  model: Model,
  s: Scenario,
  { key, real }: Try,
  tick: () => Promise<boolean>,
): Promise<Fit | undefined> {
  const main = mainOf(model, s),
    all = Object.keys(real),
    stations = key === 'gateFactor' ? [main] : key === 'gateRest' ? all.filter((n) => n !== main) : all,
    want = sum(stations.map((n) => real[n])),
    look = (p: Real) => ({
      got: sum(stations.map((n) => p[n] ?? 0)),
      // 填了的每个站各差多少，加起来：不能按下这个站、翘起那个站
      miss: sum(all.map((n) => Math.abs((p[n] ?? 0) - real[n]))),
    }),
    now = look(peaksOf(model, s)),
    long = want > now.got,
    up = long === (key === 'metroShare'),
    [lo, hi] = reachOf(key, s),
    n = Math.floor((up ? hi - s[key] : s[key] - lo) / STEP[key] + 1e-6),
    seen = new Map<number, { value: number; got: number; miss: number }>()
  const far = (x: { got: number }) => Math.abs(x.got - want)
  for (const round of [0, 1]) {
    const best = [...seen].sort((a, b) => far(a[1]) - far(b[1]))[0]?.[0] ?? 0,
      ks = round
        ? Array.from({ length: 2 * WIDE - 1 }, (_, i) => best - WIDE + 1 + i)
        : [...Array.from({ length: Math.floor(n / WIDE) }, (_, i) => (i + 1) * WIDE), n]
    for (const k of ks) {
      if (k < 1 || k > n || seen.has(k)) continue
      if (await tick()) return undefined
      const value = +(Math.round((s[key] + (up ? k : -k) * STEP[key]) / STEP[key]) * STEP[key]).toFixed(2)
      seen.set(k, { value, ...look(peaksOf(model, { ...s, [key]: value })) })
    }
  }
  const xs = [...seen.values()],
    // 差不到一成才算对得上，比标红的门槛严一倍
    ok = xs.filter((x) => far(x) <= Math.max(want * (PART / 2), QUEUE)).sort((a, b) => a.miss - b.miss)[0],
    near = [now, ...xs].sort((a, b) => far(a) - far(b))[0]
  // 各站都算在内的那一项，看的就是合计
  if (ok && (key === 'metroShare' || ok.miss < now.miss))
    return { key, value: ok.value, stations, want, got: ok.got, long }
  return { key, value: null, stations, want, got: near.got, long, ...(ok && { clash: true }) }
}

/** 印在单子最后的一页。预估印好，实际空着等人手写；网页上填过的就印出来。main 是主要站口，见 mainOf */
export function reviewPage(r: Runsheet, real: Real, main: string): Sheet {
  const b = brief(r),
    lines = linesOf(r),
    has = (key: string) => lines.some((x) => x.cells.some((c) => c.key === key)),
    gates = lines.flatMap((x) => x.cells.filter((c) => c.least === QUEUE)),
    blank = (c: Cell) => (c.unit ? `\u3000\u3000\u3000\u3000${c.unit}` : '\u3000\u3000点\u3000\u3000分')
  const table: Block = {
    title: '当晚实际',
    head: ['要填什么', '单子上估的', '实际', '谁最清楚'],
    cols: [63, 43, 52, 28],
    rows: lines.flatMap((x) =>
      x.cells.map((c, i) => [
        c.what,
        estText(c),
        real[c.key] == null ? blank(c) : realText(c, real[c.key]),
        i ? '' : x.who,
      ]),
    ),
    grid: true,
    note: '「还剩多少人」把先前已经叫到车走的也算上，和单子上的算法一样。',
  }
  const rules: Block = {
    title: '对不上，先改哪一项。从上往下看，一次只改一项',
    cols: [62, 124],
    rows: [
      ['几点散场', '先把散场时刻改成实际的，后面每个数都跟着它走'],
      ...(has('dense@') ? [['停止加密的钟点', '改「活动运行图撑到几点」']] : []),
      ...(gates.length > 1 && has(main)
        ? [
            [`只有${main}站的队伍`, `改「${main}站口每分钟进多少人」`],
            ['只有别的站的队伍', '改「其余站口每分钟进多少人」'],
          ]
        : []),
      ...(gates.length ? [['几个站都长，或者都短', '改「坐地铁走的比例」']] : []),
      ...(has('runs') ? [['接驳车的班数、人数', '没有可改的。记下平均每班坐了几人，下一场按它算要几辆']] : []),
      ...(has('left') ? [['还剩多少人', '这是算出来的结果，先改上面几项再看']] : []),
    ],
    note: `人数差两成以上、钟点差 ${MINUTES} 分钟以上，算对不上。`,
  }
  const page: Sheet = tidy({
    title: `${r.core.venue}散场：散场后回填`,
    post: '散场后回填',
    end: b.end,
    facts: b.facts,
    lead: '单子上的数是估的，还没拿当晚的实际对过。今晚把这一张填好，下一场照着改。',
    small: '填完在网页的协调会单页里敲进去，会告诉你该改哪一项。问不到的空着，不要估。',
    blocks: [
      table,
      { title: '当晚临时变了什么：封路、限流、下雨、换了站口，写在这里', cols: [186], rows: [['\n\n\n']] },
      rules,
      { title: '联系', cols: [18, 44, 14, 46, 22, 42], rows: [['填表人', '', '电话', '', '几点填完', '']] },
    ],
    foot: `${r.core.auto ? `${AUTO_NOTE}。` : ''}单子上的数都是仿真估算。敲进网页的数只存在那台浏览器和网址里，不上传。`,
  })
  return fits(page) ? enlarge(page) : squeeze(page)
}
