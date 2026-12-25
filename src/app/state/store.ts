import { batch, computed, effect, signal } from '@preact/signals'
import { clock as fmt } from '../../engine/network.ts'
import {
  bareOf,
  DEFAULTS,
  hasMoves,
  Model,
  planned,
  typical,
  type Late,
  type LineGain,
  type Packs,
  type Scenario,
} from './scenario.ts'
import type { View } from './view.ts'
import type { Advice, Limits } from '../analysis/recommend.ts'
import { bestOf, type Tier, type Tiers, type Trial } from '../analysis/tiers.ts'
import { ownPatch, TIMES, type Moves } from '../analysis/moves.ts'
import type { Draw, Steady } from './worker.ts'
import type { Cutoff } from '../analysis/cutoff.ts'
import type { Dense } from '../analysis/dense.ts'
import { CARS_FIRST, type Cars } from '../analysis/cars.ts'
import { firstShow } from './link.ts'
import { bandOf } from '../analysis/doubt.ts'
import { ask } from './client.ts'
import { CURVE, steepestOf, valueAt, type CurvePoint } from '../analysis/curve.ts'
import { ownAt, readyOf, writtenAt } from './ready.ts'
import { gap } from '../text/text.ts'
import type { Flow } from '../analysis/flow.ts'
import { clock, overview } from './playback.ts'

export { clock, overview, play, playing } from './playback.ts'
export { CURVE, valueAt, type CurvePoint } from '../analysis/curve.ts'

export type Tab = 'who' | 'how' | 'sheet' | 'basis'

export const packs = signal<Packs | null>(null)
export let model: Model
export const scenario = signal<Scenario>({ ...DEFAULTS, venue: 'birdnest', attendance: 60000 })
/** 有公告延时的场次：要是不延，会有多少人赶不上 */
export const unnoticed = signal<{ of: string; stranded: number } | null>(null)
/** 没有任何对策时的结果，以及加上对策后的结果 */
export const base = signal<View | null>(null)
export const after = signal<View | null>(null)
export const curveBase = signal<CurvePoint[]>([])
export const curveAfter = signal<CurvePoint[]>([])
/** 逐线比较的结果、配出来的方案，都记着是在哪一场上算的；换了场次就不再显示 */
export const ranks = signal<{ of: string; rows: LineGain[] } | null>(null)
export const ranking = signal(false)
/** 换 48 组假设，先延第一名稳不稳 */
export const steady = signal<{ of: string; r: Steady } | null>(null)
export const advice = signal<{ of: string; a: Advice } | null>(null)
export const advising = signal(false)
export const adviceNote = signal<string | null>(null)
/** 配方案途中已经定下的几步 */
export const adviceSteps = signal<Advice['steps']>([])
/** 配方案途中试过几种 */
export const adviceTried = signal(0)
/** 三档方案并排：边算边填，t.doing 是正在配哪一档；每档的 trial 最后才有 */
export const tiers = signal<{ of: string; t: Tiers } | null>(null)
export const tiering = signal(false)
/** 先比三招：哪一招最管用，还值不值得去求地铁。边算边填 */
export const moving = signal<{ of: string; s: Scenario; m: Moves } | null>(null)
/** 没人引导时，这些接驳车能送走多少 */
export const unguided = signal<{ of: Scenario; riders: number } | null>(null)
export const busy = signal(false)
/** 几项假设同时变动时的结果，按赶不上的人数从小到大 */
export const spread = signal<{ of: Scenario; xs: Draw[] } | null>(null)
export const sense = signal<{ of: Scenario; rows: { key: string; low: number; high: number }[] } | null>(null)
export const failure = signal<string | null>(null)
export const tab = signal<Tab>('who')
export const hover = signal(-1)
export const selected = signal(-1)
export const driveSource = signal<'estimate' | 'amap'>('estimate')

/** 对策只算自己选的；官方公告的延时是既成事实，两边都算上 */
export const hasLevers = hasMoves
/** 去掉自己加的对策。最多开往几个地方、哪些站不停、在哪上客，都只管接驳车，也一并去掉：改它们不该让「这一场」变成另一场 */
export const plain = (s: Scenario): Scenario => ({
  ...bareOf(s),
  busStops: DEFAULTS.busStops,
  noStop: undefined,
  skip: undefined,
  pickup: undefined,
  rev: undefined,
  name: undefined,
  busYuan: undefined,
  crewYuan: undefined,
  cabBays: undefined,
  cabMin: undefined,
})
/** 这一场（不含对策）的记号 */
export const eventKey = (s: Scenario): string => JSON.stringify(plain(s))
/** 正按着「看不做安排」：地图、时间轴和标题都先换回没有对策的那一份 */
export const bare = signal(false)
/** 眼前说的是哪一场：平时就是当前设定，按着的时候是原来那一场 */
export const facing = computed(() => (bare.value ? plain(scenario.value) : scenario.value))
export const shown = computed(() => (hasLevers(scenario.value) && !bare.value ? after.value : base.value) ?? base.value)
/** 这一场的人流流水：谁坐哪趟车，站口每分钟站着多少人。主要结果出来以后才算，晚一两秒到；没到时是 null */
const flow = signal<Flow | null>(null)
export const flowNow = computed(() => (same(flow.value?.scenario, shown.value?.scenario) ? flow.value : null))
/** 八成情形落在哪两个数之间。还没算好时先用提前算好的那份，那份里也没有就是 null */
export const band = computed(() => {
  const x = spread.value,
    s = scenario.value
  if (x && same(x.of, s) && x.xs.length >= 10) return bandOf(x.xs)
  const r = readyOf(plain(s))
  if (!hasLevers(s)) return r?.band ?? null
  // 只做了自己能定的那几样：这一份也提前算好了
  return r?.own && r.moves && same(s, patched(plain(s), ownPatch(plain(s), r.moves))) ? r.own : null
})
/** 地铁散场加密这个前提：撑到几点，一列不加会怎样，晚散时它不跟着挪会怎样。还没算好、或者这一场没有加密，是 null */
const denser = signal<{ of: Scenario; d: Dense | null } | null>(null)
export const denseNow = computed(() => {
  const s = scenario.value,
    x = denser.value
  if (x && same(x.of, s)) return x.d
  return hasLevers(s) ? null : (readyOf(plain(s))?.dense ?? null)
})
/** 站口不照高德千舆定，会不会派错车。打开网页的那一场先算好了；别的场次翻到「依据」页才算。答案一样时是 null */
const carsAt = signal<{ of: Scenario; c: Cars | null } | null>(null)
export const carsNow = computed<Cars | null>(() => {
  const s = plain(scenario.value),
    x = carsAt.value
  if (x && same(x.of, s)) return x.c
  return packs.value && same(s, plain(firstShow(packs.value))) ? CARS_FIRST : null
})
export function askCars() {
  const s = plain(scenario.peek())
  if (carsNow.peek() || same(carsAt.peek()?.of, s)) return
  ask<Cars | null>({ kind: 'cars', scenario: s, target: s.attendance * s.metroShare * 0.05 }, 'cars').then((c) => {
    if (same(s, plain(scenario.peek()))) carsAt.value = { of: s, c }
  }, fail)
}
/** 整条曲线跟散场时刻无关，比对是不是同一场时把它抹平 */
const anyEnd = (x: Scenario | null) => x && { ...x, end: 0, orig: undefined }
/** 底线：散到几点，换哪组假设都有一成以上的人赶不上。跟原定几点散、做不做对策都没有关系；没算好是 null */
const bottom = signal<{ of: Scenario | null; x: Cutoff } | null>(null)
export const cutoffNow = computed<Cutoff | null>(() => {
  const s = plain(scenario.value),
    x = bottom.value
  return x && same(x.of, anyEnd(s)) ? x.x : (readyOf(s)?.cutoff ?? null)
})
/** 只是早散、别的什么都没做：人数还在原来那条曲线上，只是往左挪了一点 */
const onlyEarly = (s: Scenario) => hasLevers(s) && !hasLevers({ ...s, orig: undefined })
/** 照现在这套安排，几点散剩多少人 */
export const curveNow = computed(() => {
  const s = scenario.value
  return hasLevers(s) && !onlyEarly(s) ? curveAfter.value : curveBase.value
})
/** curveBase 是哪一场的 */
const curveOf = signal<Scenario | null>(null)
/** 首屏那句话用的两个数：不做对策剩多少人，做了剩多少人 */
export interface Told {
  before: number
  now: number
  demand: number
  lev: boolean
  s: Scenario
}
/** 当前这一场的人数。算好了用算好的；拖散场时刻时等不及细算，先照整条曲线取值，两种算法是同一个数。
 *  都还没有就是 null，这时不能拿上一场的人数顶着 */
export const told = computed<Told | null>(() => {
  const s = scenario.value,
    lev = hasLevers(s),
    b = base.value,
    v = lev ? after.value : b
  if (bare.value && b && same(b.scenario, plain(s))) {
    const n = b.totals.strandedAll
    return { before: n, now: n, demand: b.totals.demand, lev: false, s: b.scenario }
  }
  if (b && v && same(b.scenario, plain(s)) && same(v.scenario, lev ? s : plain(s)))
    return { before: b.totals.strandedAll, now: v.totals.strandedAll, demand: b.totals.demand, lev, s }
  // 刚采用的那一套，卡片上早就写着剩多少人：先用它，不退回「正在算」
  const known = lev && !bare.value ? leftOf(s) : null
  if (known) return { ...known, demand: s.attendance * s.metroShare, lev, s }
  const wrote = lev ? null : writtenAt(s)
  if (wrote != null) return { before: wrote, now: wrote, demand: s.attendance * s.metroShare, lev, s }
  const before = valueAt(curveBase.value, planned(s)),
    now = lev ? valueAt(curveNow.value, s.end) : before
  return before == null || now == null || !same(anyEnd(plain(s)), curveOf.value)
    ? null
    : { before, now, demand: s.attendance * s.metroShare, lev, s }
})
/** 比三招、配方案时已经算过的那几套：做之前、做之后各剩多少人 */
function leftOf(s: Scenario): { before: number; now: number } | null {
  const it = { ...s, rev: undefined },
    m = moving.value,
    t = tiers.value
  if (m && m.of === eventKey(s) && same({ ...patched(m.s, ownPatch(m.s, m.m)), rev: undefined }, it))
    return { before: m.m.base, now: m.m.own }
  const x = t && t.of === eventKey(s) && t.t.tiers.find((y) => same({ ...y.scenario, rev: undefined }, it))
  if (x) return { before: t!.t.base, now: x.left }
  // 从链接直接打开头一套安排的，数也提前算好了
  const now = ownAt(s),
    before = now == null ? null : valueAt(readyOf(plain(s))?.curve ?? [], planned(s))
  return now == null || before == null ? null : { before, now }
}
/** 换 48 组假设，几组能把赶不上的人压到 target 以内 */
export const passes = (target: number): { ok: number; n: number } | null => {
  const x = spread.value
  return x && same(x.of, scenario.value) && x.xs.length
    ? { ok: x.xs.filter((d) => d.stranded <= target).length, n: x.xs.length }
    : null
}
/** 晚散对照要用的几个时刻先算 */
const SOON = (s: Scenario) => [0, 10, 20, 30].map((k) => s.end + k)
/** 配了对策以后临时晚散十分钟：照同一套安排执行，多多少人。和协调会单的晚散对照表是同一个数 */
export const laterTen = signal<{ of: Scenario; add: number } | null>(null)
/** 再晚十分钟，多多少人；还没算到是 null。散得太晚、超出曲线范围时不说这句，是 undefined */
export const nextTen = computed(() => {
  const s = scenario.value
  if (s.end + 10 > CURVE.to) return undefined
  if (hasLevers(s)) return same(laterTen.value?.of, s) ? laterTen.value!.add : null
  const c = curveBase.value,
    a = valueAt(c, s.end),
    b = valueAt(c, s.end + 10)
  return a == null || b == null ? null : gap(a, b)
})
/** 再晚二十分钟多多少人。做了安排的不说 */
export const nextTwenty = computed(() => {
  const s = scenario.value,
    c = curveBase.value
  if (hasLevers(s) || s.end + 20 > CURVE.to) return null
  const a = valueAt(c, s.end),
    b = valueAt(c, s.end + 20)
  return a == null || b == null ? null : gap(a, b)
})
/** 曲线上涨得最快的一段；整条算完才给，免得数字跳来跳去 */
export const steepest = computed(() =>
  curveBase.value.length && !curveBase.value.some((p) => p.rough) ? steepestOf(curveBase.value) : null,
)

/** 单价只管钱：只改了单价，还是同一套，人数不用重算 */
const FEES = ['name', 'busYuan', 'crewYuan', 'cabBays', 'cabMin'],
  noFee = (k: string, x: unknown) => (FEES.includes(k) ? undefined : x)
export const same = (a: unknown, b: unknown) => JSON.stringify(a, noFee) === JSON.stringify(b, noFee)
const fail = (e: unknown) => {
  failure.value = e instanceof Error ? e.message : String(e)
}

export async function senseNow() {
  const of = scenario.peek()
  const rows = await ask<{ key: string; low: number; high: number }[] | null>({ kind: 'sense', scenario: of }, 'sense')
  if (rows) sense.value = { of, rows }
}

export async function boot(p: Packs, initial?: Partial<Scenario>) {
  model = new Model(p)
  const v = p.venues[0]
  scenario.value = { ...DEFAULTS, venue: v.id, ...typical(v), ...initial }
  curveOf.value = anyEnd(plain(scenario.value))
  curveBase.value = readyOf(plain(scenario.value))?.curve ?? []
  packs.value = p
  clock.value = scenario.value.end
  await ask({ kind: 'init', packs: p })
  effect(() => {
    const of = shown.value?.scenario
    if (of)
      void ask<Flow | null>({ kind: 'flow', scenario: of }, 'flow').then((f) => {
        if (f) flow.value = f
      }, fail)
  })
  let lastBase: Scenario | null = null,
    lastAll: Scenario | null = null,
    lastFrom = '',
    turn = 0,
    idle: ReturnType<typeof setTimeout> | undefined
  effect(() => {
    const s = scenario.value
    const from = driveSource.value,
      b = plain(s)
    // 只改了单价：人数一个都不变
    if (lastAll && same(s, lastAll) && from === lastFrom) return
    lastFrom = from
    const newBase = !same(b, lastBase),
      newAll = !same(s, lastAll)
    // 对策里的「拖动散场时刻」不改变曲线，只改变曲线上的位置
    const newBaseCurve = !same(anyEnd(b), anyEnd(lastBase)),
      newAllCurve = !same(anyEnd(s), anyEnd(lastAll))
    lastBase = b
    lastAll = s
    busy.value = true
    failure.value = null
    const mine = ++turn
    const jobs: Promise<unknown>[] = []
    if (newBase)
      jobs.push(
        ask<View>({ kind: 'solve', scenario: b }, 'solve-base').then((r) => {
          if (r && same(plain(scenario.peek()), r.scenario)) base.value = r
        }),
      )
    if (newBase && b.notice?.length)
      void ask<View | null>({ kind: 'solve', scenario: { ...b, notice: undefined } }, 'solve-none').then((r) => {
        if (r) unnoticed.value = { of: eventKey(b), stranded: r.totals.strandedAll }
      }, fail)
    if (hasLevers(s))
      jobs.push(
        ask<View>({ kind: 'solve', scenario: s }, 'solve-all').then((r) => {
          if (r && same(scenario.peek(), r.scenario)) after.value = r
        }),
      )
    else
      batch(() => {
        after.value = null
        curveAfter.value = []
      })
    if (hasLevers(s))
      void ask<Late[] | null>({ kind: 'late', scenario: s, at: [0, 10] }, 'late-ten').then((r) => {
        if (r) laterTen.value = { of: s, add: gap(r[0].plan, r[1].plan) }
      }, fail)
    if (newAll && (hasLevers(s) || !readyOf(b)?.dense))
      void ask<Dense | null>({ kind: 'dense', scenario: s }, 'dense').then((d) => {
        denser.value = { of: s, d }
      }, fail)
    // 连着改几次时，被顶掉的那几轮不算算完
    Promise.all(jobs).then(() => {
      if (mine === turn) busy.value = false
    }, fail)
    // 停手一会儿再算「假设变了会怎样」，不挡着主要结果
    clearTimeout(idle)
    const doubt = () => {
      if (same(s, scenario.peek()))
        idle = setTimeout(() => {
          ask<Draw[] | null>({ kind: 'spread', scenario: s, n: 48 }, 'spread')
            .then((xs) => {
              if (xs) spread.value = { of: s, xs }
              // 底线最后算：没有提前算好的场次，才在后台慢慢找
              if (xs && !cutoffNow.peek() && same(s, scenario.peek()))
                return ask<Cutoff | null>({ kind: 'cutoff', scenario: b, n: 48 }, 'cutoff').then((x) => {
                  if (x) bottom.value = { of: anyEnd(b), x }
                })
            })
            .catch(fail)
        }, 300)
    }
    const curves: Promise<unknown>[] = []
    if (newBaseCurve) {
      // 有提前算好的先用着，等后台整条算完再换；没有的边算边画
      const r = readyOf(b)
      batch(() => {
        curveOf.value = anyEnd(b)
        curveBase.value = r?.curve ?? []
      })
      curves.push(
        ask<CurvePoint[]>({ kind: 'curve', scenario: b, ...CURVE, first: SOON(b) }, 'curve-base', (x) => {
          if (!r) curveBase.value = x
        }).then((x) => {
          if (x) curveBase.value = x
        }, fail),
      )
    }
    if (newAllCurve && hasLevers(s) && !onlyEarly(s)) {
      // 旧场次的曲线先撤掉，免得新人数配着旧差值
      curveAfter.value = []
      curves.push(
        ask<CurvePoint[]>({ kind: 'curve', scenario: s, ...CURVE, first: SOON(s) }, 'curve-all', (x) => {
          curveAfter.value = x
        }).then((x) => {
          if (x) curveAfter.value = x
        }, fail),
      )
    }
    if (newAll) void Promise.all(curves).then(doubt)
  })
}

export function rankNow(minutes = 30) {
  const s = { ...scenario.peek(), buses: 0 },
    of = eventKey(s)
  ranking.value = true
  steady.value = null
  ranks.value = { of, rows: [] }
  ask<LineGain[] | null>({ kind: 'rank', scenario: s, minutes }, 'rank', (x) => {
    ranks.value = { of, rows: x }
  })
    .then((x) => {
      if (!x) return
      ranks.value = { of, rows: x }
      ranking.value = false
      const top = x
        .slice(0, 5)
        .filter((r) => r.saved >= Math.max(20, x[0].saved * 0.15))
        .map((r) => r.line)
      if (top.length < 2) return
      const put = (r: Steady | null) => {
        if (r) steady.value = { of, r }
      }
      return ask<Steady | null>({ kind: 'steady', scenario: s, lines: top, minutes, n: 48 }, 'steady', put).then(put)
    })
    .catch((e) => {
      ranking.value = false
      fail(e)
    })
}

/** 目标人数：坐地铁的人的几成。直接从设定算，改完人数马上点也对得上 */
export const targetOf = (s: Scenario, share: number): number => Math.round(s.attendance * s.metroShare * share)

/** 配之前先查好行车时间。live.ts 引用这个文件，所以由界面传进来；查不成照样配，返回一句说明 */
type First = (s: Scenario) => Promise<unknown>
const drives = async (s: Scenario, first?: First): Promise<string | null> => {
  try {
    await first?.({ ...s, buses: 0 })
    return null
  } catch (e) {
    return `${(e as Error).message}，单程时间先用距离估算。`
  }
}
const MOVED = '算的时候场次改了，方案没有套用。请再配一次。'
/** 把一套方案套到当前场次上 */
export const adopt = (s: Scenario) =>
  set({
    end: s.end,
    orig: s.orig,
    extend: s.extend,
    oneWay: s.oneWay,
    specials: s.specials,
    buses: s.buses,
    lane: s.lane,
    gateTo: s.gateTo,
    rushMore: s.rushMore,
  })
/** 对策都不要了，散场时刻也回到原定的 */
export const unadopt = () => {
  const { end, orig, ...x } = bareOf(scenario.peek())
  set({ ...x, end, orig })
}

export async function adviseNow(share: number, limits?: Limits, first?: First): Promise<void> {
  const s = scenario.peek(),
    of = eventKey(s)
  advising.value = true
  adviceNote.value = null
  adviceSteps.value = []
  adviceTried.value = 0
  try {
    const missed = await drives(s, first)
    const a = await ask<Advice | null>(
      { kind: 'recommend', scenario: s, target: targetOf(s, share), limits },
      'recommend',
      (x) => {
        adviceSteps.value = x.steps
        adviceTried.value++
      },
    )
    if (!a) return
    // 算的时候场次改了，这套方案就不是给它配的，不套上去
    if (eventKey(scenario.peek()) !== of) {
      adviceNote.value = MOVED
      return
    }
    advice.value = { of, a }
    adviceNote.value = missed
    adopt(a.scenario)
  } catch (e) {
    fail(e)
  } finally {
    advising.value = false
  }
}
/** 三档方案并排，算完套上能达标、求人最少的那一档；再给每一档换 48 组假设，看几组能达标 */
export async function tiersNow(share: number, limits?: Limits, first?: First): Promise<void> {
  const s = scenario.peek(),
    of = eventKey(s),
    target = targetOf(s, share)
  let mine: Tiers | null = null,
    used = false
  const put = (t: Tiers) => {
    tiers.value = { of, t: (mine = t) }
  }
  /** 一配出够的就先采用，别的接着比 */
  const early = (t: Tiers) => {
    put(t)
    const x = t.tiers.find((y) => y.reached)
    if (used || !x || eventKey(scenario.peek()) !== of) return
    used = true
    adopt(x.scenario)
  }
  tiering.value = true
  adviceNote.value = null
  tiers.value = null
  try {
    const missed = await drives(s, first)
    const t = await ask<Tiers | null>({ kind: 'tiers', scenario: s, target, limits }, 'tiers', early)
    if (!t) return
    put(t)
    if (eventKey(scenario.peek()) !== of) {
      adviceNote.value = MOVED
      return
    }
    adviceNote.value = missed
    const best = bestOf(t.tiers)
    if (best && !used) adopt(best.scenario)
    // 这时又点了一次「配方案」的话，屏幕上已经是新的一轮，旧的不往上写
    const fill = (xs: Trial[] | null) => {
      if (xs && tiers.peek()?.t === mine) put({ ...t, tiers: t.tiers.map((x, i): Tier => ({ ...x, trial: xs[i] })) })
    }
    void ask<Trial[] | null>(
      { kind: 'trials', scenarios: t.tiers.map((x) => x.scenario), target, n: 48 },
      'trials',
      fill,
    ).then(fill, fail)
  } catch (e) {
    fail(e)
  } finally {
    tiering.value = false
  }
}
/** 比三招。只看场次，不看已经配上的对策；提前算好的、算过的都不重算 */
let comparing = ''
export async function movesNow() {
  const s = scenario.peek(),
    of = eventKey(s),
    put = (m: Moves | null) => {
      if (m && eventKey(scenario.peek()) === of) moving.value = { of, s: plain(s), m }
    }
  if (moving.peek()?.of === of && moving.peek()!.m.n >= TIMES) return
  const ready = readyOf(plain(s))?.moves
  if (ready) return put(ready)
  // 首屏和「怎么办」都会来问，正在算的就等它
  if (comparing === of) return
  comparing = of
  try {
    put(await ask<Moves | null>({ kind: 'moves', scenario: s, n: TIMES }, 'moves', put))
  } catch (e) {
    fail(e)
  } finally {
    if (comparing === of) comparing = ''
  }
}
/** 现在看的还是不是比三招的那一场。采用了早散也还是：原定的时刻没变 */
export const movesOf = computed(() => (moving.value?.of === eventKey(scenario.value) ? moving.value : null))
export async function unguidedNow() {
  const of = scenario.peek()
  if (of.buses <= 0 || (unguided.peek() && same(unguided.peek()!.of, of))) return
  const riders = await ask<number | null>({ kind: 'unguided', scenario: of }, 'unguided')
  if (riders != null) unguided.value = { of, riders }
}

/** 只改散场时刻，是换了一场；请主办方提前散，要把原定几点也写上 */
export const patched = (was: Scenario, patch: Partial<Scenario>): Scenario => {
  const s = { ...was, ...('end' in patch && { orig: undefined }), ...patch },
    way = Object.entries(s.oneWay ?? {}).filter(([l]) => s.extend[l] > 0)
  // 不延了的线，「只延一头」也一起去掉
  return { ...s, oneWay: way.length ? Object.fromEntries(way) : undefined }
}
export const set = (patch: Partial<Scenario>) => {
  scenario.value = patched(scenario.peek(), patch)
}

/** 散场时刻能拖到多晚 */
export const END_MAX = CURVE.to - 10

export const hm = fmt
export const num = (n: number) => Math.round(n).toLocaleString('zh-CN')
export { about, lessOf } from '../text/text.ts'
