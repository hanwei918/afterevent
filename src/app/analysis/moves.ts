/** 先比三招：同一场，早 10 分钟散、派 20 辆车、最管用的那条线晚收半小时，各做一样还剩多少人。
 *  再把自己能定的两件（早散、派车）都做了，看还值不值得去求地铁。换 n 组假设各算一遍，数结论变不变 */
import { bandOf, draws } from './doubt.ts'
import { extMax } from './recommend.ts'
import { withoutDense } from './dense.ts'
import {
  bareOf,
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
import { about, gap, lessOf } from '../text/text.ts'

export const EARLY = 10,
  BUSES = 20
const fleets = new WeakMap<Model, Map<string, number>>()
/** 这一场配几辆：先按 BUSES 辆排班，排不上班的不订。小场子四五辆就够，不让人为空车签字、付钱 */
export function fleetOf(model: Model, s0: Scenario): number {
  const s = bareOf(s0),
    key = JSON.stringify({ ...s, rev: undefined }),
    known = fleets.get(model) ?? new Map<string, number>()
  fleets.set(model, known)
  const had = known.get(key)
  if (had != null) return had
  const same = [s, ...(s.end - EARLY >= SOONEST ? [{ ...s, ...endEarly(s, EARLY) }] : [])].map((x) => {
      const y = { ...x, buses: BUSES }
      return { x, used: new Set(model.solve(y).shuttle?.runs.map((r) => r.bus)).size, left: model.left(y) }
    }),
    most = Math.max(...same.map((y) => y.used))
  let n = most > 0 ? most : BUSES
  // 车少了换一种排法会多剩人的，加到不多剩为止
  while (n < BUSES && same.some((y) => model.left({ ...y.x, buses: n }) - y.left >= 10)) n++
  if (known.size > 40) known.clear()
  known.set(key, n)
  return n
}
export const fleet = (c: { model: Model; event: Scenario }): number => fleetOf(c.model, c.event)
/** 比出来的这一套派几辆 */
export const busesOf = (m: Pick<Moves, 'buses'> | null | undefined): number => m?.buses ?? BUSES
/** 剩下的人不到坐地铁人数的这么多，这一套才算够用。和「定个目标」一开始的那个一样 */
export const ENOUGH = 0.05
/** 再求地铁能多送这么多人，才算值得开口 */
export const WORTH = 500
/** 换几组假设 */
export const TIMES = 48
/** 算到这么多组就先说个大概，不让人干等 */
export const SOON = 12
/** 散得再早也不早过晚上九点 */
export const SOONEST = 21 * 60
/** 不做安排也只有这么几个人赶不上的场次，不用比，也不用派车、求地铁：现场问出来，帮他们约车就行 */
export const FEW = 100
/** 单做一样，少不到这么多人的，不当一招列出来：花了钱、求了人，多走的还坐不满一辆车 */
export const LEAST = 50

export interface Move {
  id: 'early' | 'bus' | 'line'
  /** 套上去改哪几项 */
  set: Partial<Scenario>
  /** 只做这一样，还剩多少人赶不上 */
  left: number
  /** 换了几组假设里，这一样排第一 */
  first: number
  /** 换了假设，这一样能少几人：八成情形落在 low 到 high，中间是 mid */
  cut?: { low: number; mid: number; high: number }
}
/** 求地铁延的一条线 */
export interface Line {
  /** 数据里的原名 */
  name: string
  minutes: number
  /** 多开几列 */
  trains: number
  /** 套上去改哪几项，带方向 */
  set: Partial<Scenario>
}
export interface Moves {
  base: number
  /** 按还剩的人从少到多。单做一样少不到 LEAST 人的不在里面 */
  rows: Move[]
  /** 只求地铁一件事时，最管用的那条线；每条都没用就没有 */
  line: Line | null
  /** 自己能定的里头，值得做的是哪几样。做了一样以后，再加一样多少不了人的，不算在里面 */
  mine: ('early' | 'bus')[]
  /** 上面这几样都做了还剩几人 */
  own: number
  /** 派车那一样派几辆；没写就是 BUSES 辆 */
  buses?: number
  /** 同样这么做，地铁散场时要是一列都不加密，剩几人；本来就没有加密的场次没有这个数 */
  bare?: number
  /** 那以后再求地铁，求哪条，又少几人。照默认假设重新挑一条，和上面那条一起换假设算，哪条有用的组数多就说哪条 */
  ask: Line | null
  more: number
  /** 已经换了几组假设；其中几组再求地铁能多送 WORTH 人以上 */
  n: number
  worth: number
  /** 自己能定的先算好了，哪条线最管用还在试 */
  wait?: true
}

/** 自己能定的几样都做了：早散、派车照 mine 套上，求别人的都不做 */
export const ownPatch = (s: Scenario, m: Pick<Moves, 'mine'>): Partial<Scenario> => ({
  ...endEarly(s, m.mine.includes('early') ? EARLY : 0),
  buses: m.mine.includes('bus') ? BUSES : 0,
  extend: {},
  oneWay: {},
  specials: 0,
})

/** 一张纸上写的几行：做什么，还剩多少人，谁说了算 */
export interface Way {
  what: string
  left: number
  who: string
}
/** 几万元，留一位小数 */
export const wanOf = (yuan: number): number => Number((yuan / 1e4).toFixed(1))
/** 还没定下任何安排的场次，协调会单上写还能怎么办：管用的几样各做一样，再是自己能定的都做。没算出来、用不着大动的场次是空的 */
export function waysOf(model: Model, s: Scenario, m: Moves | null | undefined, fee = busFee(s)): Way[] {
  if (!m || m.wait || m.base < FEW || !m.rows.length) return []
  const early = `早 ${EARLY} 分钟散（${hm(planned(s) - EARLY)}）`,
    bus = `派 ${busesOf(m)} 辆接驳车`,
    yuan = `包车约 ${wanOf(busesOf(m) * fee)} 万元`
  return [
    ...m.rows.map(
      (x): Way => ({
        what:
          x.id === 'early'
            ? early
            : x.id === 'bus'
              ? bus
              : `${model.extendName({ ...bareOf(s), ...x.set }, m.line!.name)}延时 ${m.line!.minutes} 分钟`,
        left: x.left,
        who:
          x.id === 'early'
            ? '主办方自己能定'
            : x.id === 'bus'
              ? `主办方自己能定，${yuan}`
              : `要地铁公司答应，多开 ${m.line!.trains} 列车`,
      }),
    ),
    ...(m.mine.length > 1 ? [{ what: `${early}，再${bus}`, left: m.own, who: `主办方自己能定，${yuan}` }] : []),
  ]
}

/** 延时换回来的不到这么多人，就问一句要不要去掉 */
export const LITTLE = 200
/** 自己能定的都做了，又延了时，别的一概没动；延时只再少这么几个人。够 LITTLE 人的不劝。now 是照现在这样还剩几人 */
export function dropSay(m: Moves, s: Scenario, now: number): string | null {
  if (
    !m.mine.length ||
    !(s.specials > 0 || Object.values(s.extend).some((x) => x > 0)) ||
    sooner(s) !== (m.mine.includes('early') ? EARLY : 0) ||
    s.buses !== (m.mine.includes('bus') ? busesOf(m) : 0) ||
    s.lane > 0 ||
    (s.rushMore ?? 0) > 0 ||
    Object.values(s.gateTo ?? {}).some((x) => x > 0) ||
    m.own - now >= LITTLE
  )
    return null
  const [all, own] = m.mine.length > 1 ? ['三', '前两样'] : ['两', '前一样']
  return `你现在${all}样都用了，${gap(now, m.own) >= 10 ? `只比光做${own}再少约 ${lessOf(m.own, now)} 人` : `和光做${own}比，人数差不多`}。要不要去掉延时？`
}

/** 排第一的次数怎么说。没换完假设时先报进度 */
export function rankSay(m: Moves, name: (id: Move['id']) => string, all = TIMES): string {
  if (m.rows.length < 2) return ''
  if (m.n < Math.min(all, SOON)) return `正在换假设重算，看这个先后变不变，已算 ${m.n} 组。`
  const xs = [...m.rows].filter((x) => x.first).sort((a, b) => b.first - a.first),
    top = xs[0]
  if (m.n < all)
    return `已换 ${m.n} 组假设重算，${top.first === m.n ? '组组都是' : `有 ${top.first} 组是`}${name(top.id)}最管用，还在接着算。`
  if (top.first === m.n) return `换 ${m.n} 组假设重算，组组都是${name(top.id)}最管用。`
  if (top.first >= m.n * 0.8) return `换 ${m.n} 组假设重算，有 ${top.first} 组是${name(top.id)}最管用。`
  return `换 ${m.n} 组假设重算，哪一样最管用说不准：${xs.map((x) => `${name(x.id)}排第一有 ${x.first} 组`).join('，')}。几样一起用更稳。`
}

/** 自己能定的都做了，还值不值得去求地铁。line 是「8 号线往瀛海方向」 */
export function askSay(
  m: Moves,
  line: string,
  all = TIMES,
): { go: 'yes' | 'no' | 'maybe' | null; text: string; why: string } {
  if (!m.ask || m.more < 10)
    return { go: 'no', text: '再求地铁延时，几乎不能再减少人数。', why: '这一场不用去求地铁延末班。' }
  const text = `再请${/^\d/.test(line) ? ' ' : ''}${line}延时 ${m.ask.minutes} 分钟，多开 ${m.ask.trains} 列车，${m.more < WORTH ? '只' : '还能'}再少约 ${about(m.more)} 人。`
  if (m.n < Math.min(all, SOON)) return { go: null, text, why: '正在换假设重算，看值不值得去谈。' }
  if (m.n < all)
    return {
      go: null,
      text,
      why: `已换 ${m.n} 组假设重算，${m.worth === m.n ? '组组都' : m.worth ? `有 ${m.worth} 组` : '没有一组'}能再少 ${WORTH} 人以上，还在接着算。`,
    }
  const said = (n: string) => `换 ${m.n} 组假设，${n}能再少 ${WORTH} 人以上（约 10 辆大巴坐满）。`
  if (m.worth >= m.n * 0.7)
    return {
      go: 'yes',
      text,
      why: `${said(m.worth === m.n ? '组组都' : `有 ${m.worth} 组`)}值得去谈，延时要提前很久协调，越早开口越好。`,
    }
  if (m.worth <= m.n * 0.3)
    return {
      go: 'no',
      text,
      why:
        m.own < WORTH && !m.worth
          ? `换 ${m.n} 组假设，组组都是这样：剩下的人不多，这一场不用去求地铁延末班。`
          : `${said(m.worth ? `只有 ${m.worth} 组` : '没有一组')}这一场可以先不求地铁延末班。`,
    }
  return {
    go: 'maybe',
    text,
    why: `${said(`有 ${m.worth} 组`)}值不值得说不准，去谈之前先问清散场后地铁加密到几点。`,
  }
}

/** tick：每算完一步给一次，返回 true 就停下不算，结果是 null */
export async function moves(
  model: Model,
  s0: Scenario,
  n: number,
  tick: (now: Moves | null) => Promise<boolean>,
): Promise<Moves | null> {
  const s = bareOf(s0),
    base = model.left(s),
    early: Partial<Scenario> | null = s.end - EARLY >= SOONEST ? endEarly(s, EARLY) : null,
    buses = base < FEW ? BUSES : fleetOf(model, s),
    bus: Partial<Scenario> = { buses }
  if (base < FEW) return { base, rows: [], line: null, mine: [], own: base, ask: null, more: 0, n: 0, worth: 0 }
  // 自己能定的两样不用挑，先算出来给人看；二十几条线要一条条试，随后到
  let done = 0
  const alone = { early: early ? model.left({ ...s, ...early }) : Infinity, bus: model.left({ ...s, ...bus }) },
    list = { early: base - alone.early >= LEAST, bus: base - alone.bus >= LEAST, line: false },
    /** 自己能定的都做，和页面上点「两样都采用」是同一场；去处按这一场重新排，不沿用原定时刻的 */
    pair: Scenario = { ...s, ...early, ...bus },
    better: 'early' | 'bus' = alone.early <= alone.bus ? 'early' : 'bus',
    /** 没用的那样不做；做了最管用的一样，再加另一样少不到 LEAST 人的，也不做：白花钱 */
    mine: Moves['mine'] =
      list.early && list.bus
        ? alone[better] - model.left(pair) >= LEAST
          ? ['early', 'bus']
          : [better]
        : (['early', 'bus'] as const).filter((k) => list[k]),
    both: Scenario = { ...s, ...(mine.includes('early') && early), ...(mine.includes('bus') && bus) },
    first = { early: 0, bus: 0, line: 0 },
    /** 每换一组假设，各少几人 */
    saved: Record<Move['id'], { stranded: number }[]> = { early: [], bus: [], line: [] },
    spreadOf = (id: Move['id']) => bandOf(saved[id]),
    thin = withoutDense(model, both),
    bare = thin == null ? {} : { bare: thin },
    /** 管用的几样，按各剩几人排 */
    rowsOf = (left: Record<Move['id'], number>, line: Line | null): Move[] =>
      (
        [
          { id: 'early', set: early },
          { id: 'bus', set: bus },
          { id: 'line', set: line && line.set },
        ] as Pick<Move, 'id' | 'set'>[]
      )
        .filter((r) => list[r.id])
        .map((r) => ({ ...r, left: left[r.id], first: first[r.id], ...(done > 0 && { cut: spreadOf(r.id) }) }))
        .sort((a, b) => a.left - b.left),
    soon: Moves = {
      base,
      rows: rowsOf({ ...alone, line: Infinity }, null),
      line: null,
      mine,
      own: model.left(both),
      ...(buses < BUSES && { buses }),
      ...bare,
      ask: null,
      more: 0,
      n: 0,
      worth: 0,
      wait: true,
    }
  if (await tick(soon)) return null

  const most = extMax(s),
    minutes = most > 60 ? most : 30
  /** 在 on 这套安排上再延一条线，哪条最管用。和自动配方案同一个挑法：从最有希望的试起，剩下的追不上就停。
   *  有接驳车时，先不算车挑出前三条，再带着车比。中途停下是 undefined */
  const bestLine = async (on: Scenario): Promise<Line | null | undefined> => {
    const bare = { ...on, buses: 0 },
      was = model.left(bare),
      bar = lineBar(was),
      got: { l: string; v: number }[] = []
    const tries = model.packs.networks[s.service].lines
      .map(({ n: l }) => ({ l, most: model.atMost(bare, { ...bare, ...withLine(bare, l, minutes) }) }))
      .sort((a, b) => b.most - a.most)
    let low = Infinity
    for (const x of tries) {
      if (x.most < 1 || x.most + bar < was - low) break
      const v = model.left({ ...bare, ...withLine(bare, x.l, minutes) })
      got.push({ l: x.l, v })
      low = Math.min(low, v)
      if (await tick(null)) return undefined
    }
    got.sort((a, b) => a.v - b.v)
    if (on.buses)
      for (const x of ((got.length = Math.min(3, got.length)), got)) {
        x.v = model.left({ ...on, ...withLine(on, x.l, minutes) })
        if (await tick(null)) return undefined
      }
    const best = got.sort((a, b) => a.v - b.v)[0]
    return best && model.left(on) - best.v >= 1 ? toward(on, best.l, best.v, bar) : null
  }
  /** 在 on 上延这条线。只延一头就够的，不求两头 */
  const toward = (on: Scenario, l: string, both: number, bar: number): Line => {
    const set =
      [0, 1]
        .map((dir) => withLine(on, l, minutes, dir))
        .find((one) => model.left({ ...on, ...one }) - both < Math.max(1, bar)) ?? withLine(on, l, minutes)
    return { name: l, minutes, trains: model.extras({ ...on, ...set }) - model.extras(on), set }
  }
  const line = await bestLine(s)
  if (line === undefined) return null
  list.line = !!line && base - model.left({ ...s, ...line.set }) >= LEAST
  const ask = await bestLine(both)
  if (ask === undefined) return null
  // 照默认假设挑出来的那条，换一组假设常常就不管用了：一上来就最管用的那条也陪着算
  const spare =
    ask && line && line.name !== ask.name
      ? toward(
          both,
          line.name,
          model.left({ ...both, ...withLine(both, line.name, minutes) }),
          lineBar(model.left({ ...both, buses: 0 })),
        )
      : null
  // 换假设重算时，各套安排的接驳去处照默认假设排出来的不变：单子已经发出去了
  const byBus = model.locked({ ...s, ...bus }),
    own = model.locked(both),
    asked = ask && model.locked({ ...both, ...ask.set }),
    spared = spare && model.locked({ ...both, ...spare.set })
  /** 一组假设下的几个数：各做一样，自己的都做，再加上那条线、另一条线 */
  const run = (p: Partial<Scenario>) => {
    const left = (x: Scenario) => model.left({ ...x, ...p }),
      mine = left(own)
    return {
      plain: left(s),
      early: list.early ? left({ ...s, ...early }) : Infinity,
      bus: list.bus ? left(byBus) : Infinity,
      line: list.line ? left({ ...s, ...line!.set }) : Infinity,
      own: mine,
      more: asked ? mine - left(asked) : 0,
      also: spared ? mine - left(spared) : 0,
    }
  }
  const now = run({})
  let worth = 0,
    also = 0,
    swap = false
  const give = (): Moves => {
    // 换不换另一条，只在算到 12 组和全算完时各定一次，免得一会儿一个说法
    if (done === SOON || done === n) swap = also > worth
    return {
      base,
      rows: rowsOf(now, line),
      line,
      mine,
      own: now.own,
      ...(buses < BUSES && { buses }),
      ...bare,
      ask: swap ? spare : ask,
      more: swap ? now.also : now.more,
      n: done,
      worth: swap ? also : worth,
    }
  }
  // 哪一样都少不到几十人：没有可比的，也没有值得去求的
  if (!list.early && !list.bus && !list.line) return give()
  if (await tick(give())) return null
  for (const p of draws(s, n)) {
    const x = run(p),
      low = Math.min(x.early, x.bus, x.line)
    // 一组只记给一样，几个次数加起来正好是组数；一样多时，记给主办方自己能定的
    first[(['early', 'bus', 'line'] as const).find((k) => x[k] <= low + 0.5)!]++
    for (const k of ['early', 'bus', 'line'] as const) if (list[k]) saved[k].push({ stranded: x.plain - x[k] })
    if (x.more >= WORTH) worth++
    if (x.also >= WORTH) also++
    done++
    if (await tick(give())) return null
  }
  return give()
}
