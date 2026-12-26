/** 几档方案：早 10 分钟不够时，先给早散到几点才够；不另求地铁（早散、派车），散场时刻不动、只求地铁一件事，达标的那套。并排看，多求一家、多开几列车，换回多少人。
 *  几档都算进了地铁散场时照惯例的加密，它也要先说定，所以头一档不叫「只靠自己」 */
import { withoutDense } from './dense.ts'
import { bandOf, draws } from './doubt.ts'
import { BUSES, EARLY, SOONEST } from './moves.ts'
import { earlyLabel, recommend, specialLabel, type Advice, type Limits } from './recommend.ts'
import {
  bareOf,
  BUS_LOAD,
  busFee,
  endEarly,
  lineBar,
  planned,
  sooner,
  withLine,
  type Model,
  type Scenario,
} from '../state/scenario.ts'
import { clock as hm } from '../../engine/network.ts'
import { about, afterText, lineText } from '../text/text.ts'

/** 求地铁办的一件事 */
export interface Ask {
  /** 「8 号线往瀛海方向延时 30 分钟」 */
  text: string
  /** 要多开几列 */
  trains: number
  /** 平时半路就收的车，有几趟要接着开到头，不算多开：「3 趟到高楼金不收车，接着开到环球度假区」；没有就不写 */
  on?: string[]
  /** 延的是哪条线，数据里的原名；加开空车就没有 */
  line?: string
  /** 只延第几个方向；两个方向都延就不写 */
  dir?: number
  minutes?: number
}
/** 换 n 组假设，还照这张单子执行：几组达标，八成情形落在哪两个数之间 */
export interface Trial {
  n: number
  ok: number
  low: number
  mid: number
  high: number
}
export interface Tier {
  id: 'sooner' | 'own' | 'one' | 'all'
  /** 「不另求地铁」「求地铁延一条线，再派车」「达标」 */
  name: string
  /** 「早 10 分钟散（21:50），20 辆接驳车」 */
  what: string
  scenario: Scenario
  /** 还剩多少人赶不上，占坐地铁的几成（0.05 就是 5%） */
  left: number
  share: number
  reached: boolean
  asks: Ask[]
  /** 地铁一共多开几列 */
  trains: number
  buses: number
  /** 包车费，元 */
  yuan: number
  /** 要哪几家点头 */
  who: string[]
  /** 比前一档多求了什么、换回多少人；第一档是和不做安排比 */
  than: string
  /** 同样这么做，地铁散场时一列都不加密，剩多少人；本来就没有加密的场次没有 */
  bare?: number
  trial?: Trial
}
/** 只求地铁那一件事，单独派几辆接驳车才抵得上；派满也抵不上，buses 是 null */
export interface Worth {
  text: string
  trains: number
  left: number
  buses: number | null
  yuan: number | null
}
export interface Tiers {
  target: number
  /** 坐地铁的一共多少人；不做安排剩多少 */
  riders: number
  base: number
  tiers: Tier[]
  /** 少了哪一档、为什么；都做了还差多少 */
  notes: string[]
  worth: Worth | null
  /** 只靠提前散场，最晚几点能达标；提前两小时也做不到是 null */
  endOnly: number | null
  /** 正在配哪一档、试到第几种、已经定下哪几步；全配完就没有了 */
  doing?: { id: Tier['id']; tried: number; steps: string[] }
}

/** 早散最多试到几分钟、几分钟一试。再早，这一场就不是原来那一场了 */
const MOST_EARLY = 60,
  STEP = 10
/** 「能做的都做」那一档要试的最多：照原定时刻配一套，早散 10 分钟再配一套。两套互不相干，可以在别的线程先算着 */
export const AHEAD: number[] = [0, EARLY]
/** 别的线程先算着的那一套，拿 early 去取：还没算完是 undefined，没在算是 null */
export type Got = (early: number) => Advice | null | undefined
const nap = () => new Promise<void>((r) => setTimeout(r, 60))
/** tick：每试一种让出一次，返回 true 就停下不算，结果是 null */
export async function tiers(
  model: Model,
  s0: Scenario,
  target: number,
  tick: (now: Tiers) => Promise<boolean>,
  limits: Limits = {},
  got: Got = () => null,
): Promise<Tiers | null> {
  const bare = bareOf(s0),
    out: Tiers = {
      target,
      riders: s0.attendance * s0.metroShare,
      base: model.left(bare),
      tiers: [],
      notes: [],
      worth: null,
      endOnly: null,
    }
  if (out.base <= target)
    return { ...out, endOnly: bare.end, notes: ['不做安排就在目标以内，不用派车，也不用求地铁。'] }
  const bar = (Math.ceil(lineBar(out.base) / 10) * 10).toLocaleString('zh-CN')
  let tried = 0
  const plan = (id: Tier['id'], more: Limits) =>
    recommend(
      model,
      s0,
      target,
      ({ steps }) => tick({ ...out, doing: { id, tried: ++tried, steps: steps.map((x) => x.label) } }),
      { ...limits, ...more },
    )
  /** 「能做的都做」：别的线程算着就等它，没有就自己算。两边是同一段算法，结果一样 */
  const full = async (early: number): Promise<Advice | null> => {
    for (let a = got(early); a !== null; a = got(early)) {
      if (a) return a
      if (await tick({ ...out, doing: { id: 'all', tried, steps: [] } })) return null
      await nap()
    }
    return plan('all', { early })
  }
  const put = (id: Tier['id'], name: string, a: Advice) => {
    out.endOnly = a.endOnly
    const was = out.tiers.filter((x) => x.id !== 'sooner').pop(),
      now = tierOf(model, out, id, name, a.scenario, a.final)
    out.tiers = [...out.tiers, { ...now, than: was ? versus(was, now) : first(out, now) }]
  }

  // 早 10 分钟、派 20 辆不够的：先找出早散到几点才够。不用求地铁，几次就试得出来，先摆上
  if (limits.early == null && limits.buses !== false) {
    const most = Math.min(BUSES, limits.maxBuses ?? BUSES)
    find: for (let n = EARLY; n <= MOST_EARLY && bare.end - n >= SOONEST; n += STEP)
      for (const buses of [0, most]) {
        const s = { ...bare, ...endEarly(bare, n), buses }
        if (await tick({ ...out, doing: { id: 'sooner', tried: ++tried, steps: [] } })) return null
        if (model.left(s) > target) continue
        // 早 10 分钟就够的，下面那一档自己会配出来
        if (n === EARLY) break find
        // 人少的场次排不满这么多车，用上几辆写几辆
        s.buses = buses && new Set(model.solve(s).shuttle?.runs.map((r) => r.bus)).size
        const x = tierOf(model, out, 'sooner', `早 ${n} 分钟散${s.buses ? '，再派车' : ''}`, s, model.left(s))
        out.tiers = [{ ...x, than: first(out, x) }]
        break find
      }
  }

  // 甲：不另求地铁。早散 10 分钟和派车都是主办方自己能定的；散场本来就早、或早散不管用的，只派车
  const early = limits.early ?? (bare.end - EARLY >= SOONEST ? EARLY : 0),
    own = await plan('own', { metro: false, specials: false, early })
  if (!own) return null
  if (own.scenario.buses || own.scenario.orig)
    put('own', out.tiers.length ? `只早 ${EARLY} 分钟散，再派车` : '不另求地铁', own)
  else if (limits.buses !== false) out.notes.push('只派接驳车帮不上忙：赶不上的人太少、太散，凑不满一车。')
  if (limits.metro === false) {
    if (out.tiers.length && !out.tiers.some((x) => x.reached))
      out.notes.push(
        own.scenario.orig
          ? `早散 ${EARLY} 分钟、再派车也到不了目标，还剩约 ${about(own.final)} 人：要么跟地铁谈延时，要么再早一点散。`
          : `只派车到不了目标，还剩约 ${about(own.final)} 人：要么跟地铁谈延时，要么提前散场。`,
      )
    return done(out)
  }

  // 乙：散场时刻不动，只求地铁一件事，再派接驳车
  const one = await plan('one', { maxLines: 1, specials: false, early: 0 })
  if (!one) return null
  const ask = Object.keys(one.scenario.extend).length > 0
  if (ask) {
    put('one', one.scenario.buses ? '求地铁延一条线，再派车' : '只求地铁延一条线', one)
    const metro = { ...one.scenario, buses: 0 },
      n = await equalBuses(model, bare, model.left(metro), () => tick({ ...out }))
    if (n === undefined) return null
    const { asks, trains } = out.tiers[out.tiers.length - 1]
    out.worth = { text: asks[0].text, trains, left: model.left(metro), buses: n, yuan: n && n * busFee(bare) }
  }

  // 丙：达标的那套。求一件事就够的，不再往下求：多协调一家，换回来的只是少包几辆车。
  // 时刻不动、能求的都求了还到不了，就连早散一起上。和前面哪一档一样，就并到那一档
  let all = ask && one.reached ? one : await full(0)
  if (all && !all.reached && early) {
    const more = await full(early)
    if (!more) return null
    if (more.final < all.final) all = more
  }
  if (!all) return null
  if (same(all, one) || same(all, own)) {
    if (!all.reached && ask) out.notes.push(`再多求哪一条线，多送的都不到 ${bar} 人，所以没有第三档。`)
  } else put('all', all.reached ? '达标' : '能做的都做', all)
  if (!ask && !own.reached) out.notes.push(`单独延哪一条线，多送的都不到 ${bar} 人，不值得去求地铁。`)
  // 人少又散的场次：延一圈线，每列车多送的还坐不满一辆大巴，要说清楚
  const top = out.tiers[out.tiers.length - 1],
    each = top?.trains ? (out.base - model.left({ ...top.scenario, buses: 0 })) / top.trains : Infinity
  if (each < BUS_LOAD)
    out.notes.push(
      `「${top.name}」要多开 ${top.trains} 列车，平均每列只多送约 ${about(each)} 人，还不到一辆大巴坐的人。跟地铁谈之前先掂量值不值。`,
    )
  if (!out.tiers.some((x) => x.reached))
    out.notes.push(
      `${out.tiers.length > 1 ? '哪一档都到不了目标，能做的都做了也' : '到不了目标，'}还剩约 ${about(all.final)} 人：要${all.scenario.orig ? '再早一点散' : '提前散场'}，或另外安排他们回家。`,
    )
  return done(out)
}

/** 标题后面跟一句把握有多大：默认假设下达标不算完，换 48 组假设，几组还达标 */
export const titleOf = (t: Tier): string => {
  if (!t.reached) return t.name
  if (!t.trial || t.trial.n < 48) return `${t.name}，按默认假设能达标`
  const k = t.trial.ok / t.trial.n
  return `${t.name}，${k >= 0.8 ? '换了假设也稳' : k >= 0.5 ? '多半能达标' : '默认假设下达标，不稳'}`
}

/** 几档里先推哪一档：能达标的取最前面那档，求人最少；都到不了，取剩得最少的 */
export const bestOf = (ts: Tier[]): Tier | undefined =>
  ts.find((x) => x.reached) ?? [...ts].sort((a, b) => a.left - b.left)[0]

const done = ({ doing: _, ...x }: Tiers): Tiers => x
const same = (a: Advice, b: Advice) => key(a.scenario) === key(b.scenario)
const key = (s: Scenario) =>
  JSON.stringify([s.end, Object.entries(s.extend).sort(), s.oneWay ?? {}, s.specials, s.buses])

/** 一套方案求地铁办哪几件事，各多开几列 */
export function asksOf(model: Model, s: Scenario): Ask[] {
  const all = model.extras(s)
  const lines: Ask[] = Object.entries(s.extend)
    .filter(([, m]) => m > 0)
    .map(([line, minutes]) => {
      const dir = s.oneWay?.[line],
        on = model.goOn(s, line)
      return {
        // 几档并排着看，两头都延的总是写明「双向」
        text: `${dir == null ? `${lineText(line)}双向` : model.extendName(s, line)}延时 ${minutes} 分钟`,
        trains: all - model.extras({ ...s, ...withLine(s, line, 0) }),
        ...(on.length && { on }),
        line,
        ...(dir != null && { dir }),
        minutes,
      }
    })
  if (!s.specials) return lines
  return [...lines, { text: specialLabel(model, s), trains: all - model.extras({ ...s, specials: 0 }) }]
}

function tierOf(model: Model, of: Tiers, id: Tier['id'], name: string, s: Scenario, left: number): Omit<Tier, 'than'> {
  const asks = asksOf(model, s),
    early = sooner(s),
    bare = withoutDense(model, s)
  return {
    ...(bare != null && { bare }),
    id,
    name,
    what: [
      early ? earlyLabel(s, early) : id === 'own' ? '' : `照原定 ${hm(planned(s))} 散`,
      ...asks.map((x) => x.text),
      s.buses ? `${s.buses} 辆接驳车` : '',
    ]
      .filter(Boolean)
      .join('，'),
    scenario: s,
    left,
    share: left / of.riders,
    reached: left <= of.target,
    asks,
    trains: model.extras(s) - model.extras(bareOf(s)),
    buses: s.buses,
    yuan: s.buses * busFee(s),
    who: [...(early ? ['主办方'] : []), ...(asks.length ? ['地铁运营单位'] : []), ...(s.buses ? ['车队', '交管'] : [])],
  }
}

/** 显示用的约数。相减也拿它减，读的人自己减一遍对得上 */
const shown = (n: number) => Number(about(n).replace(/,/g, ''))

const first = (of: Tiers, x: Omit<Tier, 'than'>): string =>
  `从约 ${about(of.base)} 人降到约 ${about(x.left)} 人${x.trains ? `，要多开 ${x.trains} 列车` : ''}。`

/** 「多求一条 7 号线，要多开 3 列车，再少约 250 人」 */
export function versus(a: Omit<Tier, 'than'>, b: Omit<Tier, 'than'>): string {
  const had = new Map(a.asks.map((x) => [x.line, x])),
    lines = b.asks.filter((x) => x.line && !had.has(x.line)),
    kept = b.asks.filter((x) => x.line && had.has(x.line)),
    longer = kept.filter((x) => had.get(x.line)!.dir === x.dir && had.get(x.line)!.minutes! < x.minutes!),
    // 前一档就求过的线，这一档换了一头，或者延得短了
    turned = kept.filter((x) => had.get(x.line)!.dir !== x.dir || had.get(x.line)!.minutes! > x.minutes!)
  const trains = b.trains - a.trains,
    buses = b.buses - a.buses,
    less = shown(a.left) - shown(b.left),
    early = sooner(b.scenario) - sooner(a.scenario)
  return `${[
    early ? (early > 0 ? `早 ${early} 分钟散` : '不早散') : '',
    lines.length === 1
      ? a.asks.length
        ? `多求一条${afterText(lines[0].line!)}`
        : `多求地铁一件事：${lines[0].text}`
      : lines.length
        ? `多求 ${lines.length} 条线（${lines.map((x) => lineText(x.line!)).join('、')}）`
        : '',
    ...longer.map((x) => `${lineText(x.line!)}多延 ${x.minutes! - had.get(x.line)!.minutes!} 分钟`),
    ...turned.map((x) => `${lineText(x.line!)}改成${x.text.replace(lineText(x.line!), '')}`),
    b.asks.some((x) => !x.line) ? '场馆站加开空车' : '',
    trains ? `${trains > 0 ? '要多开' : '少开'} ${Math.abs(trains)} 列车` : '',
    buses ? `${buses > 0 ? '多' : '少'}包 ${Math.abs(buses)} 辆车` : '',
    less > 0 ? `再少约 ${about(less)} 人` : less < 0 ? `多剩约 ${about(-less)} 人` : '人数差不多',
  ]
    .filter(Boolean)
    .join('，')}。`
}

/** 只派接驳车，几辆才抵得上把人数降到 left；10 辆一档试，中间按直线折算。派到 most 辆也抵不上是 null，中途停下是 undefined */
export async function equalBuses(
  model: Model,
  s: Scenario,
  left: number,
  tick: () => Promise<boolean> = async () => false,
  most = 100,
): Promise<number | null | undefined> {
  const bare = bareOf(s)
  let was = model.left(bare)
  if (was <= left) return 0
  for (let n = 10; n <= most; n += 10) {
    if (await tick()) return undefined
    const now = model.left({ ...bare, buses: n })
    if (now <= left) return Math.max(1, Math.round(n - 10 + (10 * (was - left)) / (was - now)))
    // 再多的车也排不上班了
    if (was - now < 1) return null
    was = now
  }
  return null
}

/** 几套方案各换 n 组假设重算，接驳去处和空车时刻都照单子不变，看稳不稳。几套一起往前走，每组算完给一次 */
export async function trials(
  model: Model,
  ss: Scenario[],
  target: number,
  n: number,
  tick: (now: Trial[]) => Promise<boolean>,
): Promise<Trial[] | null> {
  const xs = ss.map(() => [] as { stranded: number }[])
  const now = () => xs.map((x) => ({ n: x.length, ok: x.filter((y) => y.stranded <= target).length, ...bandOf(x) }))
  const sets = ss.map((s) => ({ s: model.locked(s), ds: draws(s, n) }))
  for (let i = 0; i < n; i++) {
    for (const [k, { s, ds }] of sets.entries()) xs[k].push({ stranded: model.left({ ...s, ...ds[i] }) })
    if (await tick(now())) return null
  }
  return now()
}
