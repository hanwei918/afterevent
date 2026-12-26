import './old.ts'
import { cutoff } from '../analysis/cutoff.ts'
import { cars } from '../analysis/cars.ts'
import { dense } from '../analysis/dense.ts'
import {
  bareOf,
  driveKey,
  hasMoves,
  LATER,
  Model,
  withLine,
  type Late,
  type LineGain,
  type Packs,
  type Scenario,
} from './scenario.ts'
import { makeView } from './view.ts'
import { recommend, type Advice, type Limits } from '../analysis/recommend.ts'
import { tiers, trials, type Got } from '../analysis/tiers.ts'
import { sure } from '../analysis/sure.ts'
import { risks, type Risks } from '../sheet/brief.ts'
import { moves, type Moves } from '../analysis/moves.ts'
import { easy } from '../analysis/easy.ts'
import { doubtsOf, draws } from '../analysis/doubt.ts'
import { makeFlow } from '../analysis/flow.ts'
import { fit, type Try } from '../sheet/review.ts'
import { atop } from '../analysis/atop.ts'
import { shorter, type Cuts } from '../analysis/shorter.ts'
import { ribbon, type Rung } from '../analysis/ribbon.ts'
import { SHUTTLE_DEFAULT } from '../../engine/levers.ts'
import { walkTable, type TableRun, type Walked } from '../../engine/walk.ts'
import { SLOW } from '../../amap/recheck.ts'
import { apart } from '../analysis/apart.ts'

export type Job =
  | { kind: 'init'; packs: Packs }
  | { kind: 'drive'; venue: string; minutes: [number, number][] }
  | { kind: 'solve'; scenario: Scenario }
  | {
      kind: 'curve'
      scenario: Scenario
      from: number
      to: number
      step: number
      /** 先算这几个时刻 */ first?: number[]
    }
  | { kind: 'rank'; scenario: Scenario; minutes: number }
  | { kind: 'spread'; scenario: Scenario; n: number }
  | { kind: 'sense'; scenario: Scenario }
  | { kind: 'recommend'; scenario: Scenario; target: number; limits?: Limits }
  /** 三档方案并排：不另求地铁、只求地铁一件事、达标 */
  | {
      kind: 'tiers'
      scenario: Scenario
      target: number
      limits?: Limits
      /** 别的线程正帮着算哪几套（早散几分钟）；算完用 lend 交过来 */ ahead?: number[]
    }
  /** 交给正在比三档的那一次：早散 early 分钟的那一套算好了；没算成是 null，由它自己算 */
  | { kind: 'lend'; to: string; early: number; advice: Advice | null }
  /** 这个 channel 上正在算的不用算了 */
  | { kind: 'stop' }
  /** 先比三招：早散 10 分钟、派 20 辆车、最管用的那条线晚收半小时；再换 n 组假设看结论变不变 */
  | { kind: 'moves'; scenario: Scenario; n: number }
  /** 开口就行的两样：加密多撑 10 分钟、放开最慢的站口。mine 是三招里自己能定、值得做的 */
  | { kind: 'easy'; scenario: Scenario; mine: Moves['mine']; n: number }
  /** 几套方案各换 n 组假设，几组能达标 */
  | { kind: 'trials'; scenarios: Scenario[]; target: number; n: number }
  /** 要稳，拿什么换：早散几分钟、配几辆车，换 n 组假设才有八成压得到目标 */
  | { kind: 'sure'; scenario: Scenario; target: number; n: number }
  /** 换 n 组假设，看先延第一条线稳不稳 */
  | { kind: 'steady'; scenario: Scenario; lines: string[]; minutes: number; n: number }
  /** 没人引导、只接走出场馆时已经没车的人，这些车能送走多少 */
  | { kind: 'unguided'; scenario: Scenario }
  /** 晚散对照表：去处照这张单不变，晚 0、10、20、30 分钟各剩多少人 */
  | { kind: 'late'; scenario: Scenario; at?: number[] }
  /** 底线：散到几点，换哪组假设都有一成以上的人赶不上 */
  | { kind: 'cutoff'; scenario: Scenario; n: number }
  /** 地铁散场加密这个前提：一列不加、多撑 10 分钟、晚散而它不跟着挪，各剩多少人 */
  | { kind: 'dense'; scenario: Scenario }
  /** 站口不照高德千舆定，会不会派错车 */
  | { kind: 'cars'; scenario: Scenario; target: number }
  /** 协调会单上「不批会怎样」的几个数：延时没批、加密早收、站口没放开、最近的站封了，各剩多少人。算出一个给一个 */
  | { kind: 'risks'; scenario: Scenario }
  /** 人流：每趟车每一段多少人、站口每分钟多少人、各片区坐哪几条线回家。回 Flow；等主要结果出来再发 */
  | { kind: 'flow'; scenario: Scenario }
  /** 复核：runs 这张发车表照旧，路上换成 minutes 里的单程时间，再乘 slow 里的倍数，各走一遍。不重新仿真 */
  | { kind: 'walk'; scenario: Scenario; runs: TableRun[]; minutes: [number, number][]; slow: number[] }
  /** 换成 minutes 里的单程时间，重排一遍会去哪几站、剩多少人，路上再慢一半又剩多少。只是试，不改别的结果用的时间 */
  | { kind: 'try'; scenario: Scenario; minutes: [number, number][] }
  /** 散场后回填：改哪个假设、改成多少，站外队伍才和实际的一样长 */
  | { kind: 'fit'; scenario: Scenario; tries: Try }
  /** 照现在这套安排，再延一条线还能少几人。lines 是点名问的几条，worst 是问哪条最没用 */
  | { kind: 'atop'; scenario: Scenario; minutes: number; lines?: string[]; worst?: boolean }
  /** 几条线提前收车，照这一场再算一遍 */
  | { kind: 'shorter'; scenario: Scenario; cuts: Cuts }
  /** 「几点散场」那条带：每一档换 n 组假设。had 是上回算好的几档，接着算；scenario 是 null 就把正在算的停下 */
  | { kind: 'ribbon'; scenario: Scenario | null; n: number; had?: Rung[] }
  /** 没放进 48 组的四条，单独算：站内走路、换乘、听不听引导、路上堵。算出一条给一条 */
  | { kind: 'apart'; scenario: Scenario }

/** 某一组假设下，赶不上的人和坐地铁的人各多少；plain 是同一组假设下不做安排会剩多少 */
export interface Draw {
  stranded: number
  demand: number
  plain: number
}
/** 换 n 组假设重算：lines[0] 有几次最该延；一律先延它，比每次都挑对，平均少送几个人、最多少送几个人 */
export interface Steady {
  n: number
  first: [string, number][]
  lose: number
  most: number
}
/** 最多派多少辆车 */
export const MAX_BUSES = 120

let model: Model
/** 同类任务只认最新一次：旧任务每算一步让出一次，发现过期就停 */
const latest = new Map<string, number>()
/** 别的线程交过来的方案，按 channel 和早散几分钟放着 */
const lent = new Map<string, Advice | null>()
const pause = () => new Promise<void>((r) => setTimeout(r, 0))

export async function handle(
  id: number,
  job: Job,
  channel: string,
  emit: (partial: unknown) => void,
): Promise<unknown> {
  latest.set(channel, id)
  const stale = () => latest.get(channel) !== id
  /** 边算边给，给完让出一次；过期了就停 */
  const step = async (now: unknown) => {
    emit(now)
    await pause()
    return stale()
  }
  switch (job.kind) {
    case 'init':
      model = new Model(job.packs)
      return true
    case 'drive':
      model.liveDrive.set(job.venue, new Map(job.minutes))
      return true
    case 'solve': {
      await pause()
      return stale() ? null : makeView(model, job.scenario)
    }
    case 'curve': {
      // 先隔着算出大致形状，再把中间补齐；没算到的点先用两边连线顶着
      const n = Math.floor((job.to - job.from) / job.step) + 1,
        v = new Array<number | null>(n).fill(null)
      const now = () =>
        v.map((x, i) => {
          if (x != null) return { end: job.from + i * job.step, stranded: x }
          let a = i,
            b = i
          while (a > 0 && v[a] == null) a--
          while (b < n - 1 && v[b] == null) b++
          const p = v[a] ?? v[b] ?? 0,
            q = v[b] ?? p
          return {
            end: job.from + i * job.step,
            stranded: a === b ? p : p + ((q - p) * (i - a)) / (b - a),
            rough: true,
          }
        })
      const at = async (i: number) => {
        await pause()
        if (stale()) return false
        v[i] ??= model.solve({ ...job.scenario, end: job.from + i * job.step }).stranded
        return true
      }
      for (const end of job.first ?? []) {
        const i = Math.round((end - job.from) / job.step)
        if (i >= 0 && i < n && !(await at(i))) return null
      }
      const passes = n > 12 ? [4, 2, 1] : [1]
      for (const gap of passes) {
        for (let i = 0; i < n; i += gap) {
          if (v[i] == null && !(await at(i))) return null
        }
        if (!(await at(n - 1))) return null
        emit(now())
      }
      return now()
    }
    case 'rank': {
      let out: LineGain[] = []
      for (const x of model.ranking(job.scenario, job.minutes)) if (await step((out = x))) return null
      return out
    }
    case 'spread': {
      // 去处锁成这张单上的几个：换假设是看同一套方案经不经得住，不是每次另排一套
      const out: Draw[] = [],
        s = model.locked(job.scenario),
        bare = bareOf(job.scenario),
        has = hasMoves(s)
      for (const p of draws(job.scenario, job.n)) {
        await pause()
        if (stale()) return null
        const r = model.solve({ ...s, ...p })
        out.push({
          stranded: r.stranded,
          demand: r.crowd.totals.demand,
          plain: has ? model.crowd({ ...bare, ...p }).totals.stranded : r.stranded,
        })
      }
      return out.sort((a, b) => a.stranded - b.stranded)
    }
    case 'steady': {
      const first = new Map(job.lines.map((l) => [l, 0])),
        s = { ...job.scenario, buses: 0 },
        gone: number[] = []
      const now = (): Steady => ({
        n: gone.length,
        first: [...first],
        lose: gone.reduce((a, x) => a + x, 0) / Math.max(1, gone.length),
        most: Math.max(0, ...gone),
      })
      for (const p of draws(s, job.n)) {
        let best = '',
          low = Infinity,
          mine = 0
        for (const l of job.lines) {
          await pause()
          if (stale()) return null
          const v = model.left({ ...s, ...p, ...withLine(s, l, Math.max(job.minutes, s.extend[l] ?? 0)) })
          if (l === job.lines[0]) mine = v
          if (v < low) {
            low = v
            best = l
          }
        }
        first.set(best, first.get(best)! + 1)
        gone.push(mine - low)
        if (gone.length % 6 === 0) emit(now())
      }
      return now()
    }
    case 'unguided': {
      await pause()
      return stale() ? null : model.unguided(job.scenario)
    }
    case 'late': {
      const out: Late[] = [],
        s = model.locked(job.scenario)
      for (const k of job.at ?? LATER) {
        await pause()
        if (stale()) return null
        out.push(model.late(s, k))
        emit([...out])
      }
      return out
    }
    case 'cutoff': {
      const tick = async () => {
        await pause()
        return stale()
      }
      return (await tick()) ? null : ((await cutoff(model, job.scenario, job.n, tick)) ?? null)
    }
    case 'dense': {
      const tick = async () => {
        await pause()
        return stale()
      }
      return (await tick()) ? null : dense(model, job.scenario, tick)
    }
    case 'cars':
      return cars(model, job.scenario, job.target, () => step(null))
    case 'risks': {
      let out: Risks = {}
      await pause()
      if (stale()) return null
      for (const x of risks(model, job.scenario)) if (await step((out = x))) return null
      return out
    }
    case 'flow': {
      const stop = async () => {
        await pause()
        return stale()
      }
      return (await stop()) ? null : makeFlow(model, job.scenario, stop)
    }
    case 'walk': {
      await pause()
      if (stale()) return null
      const s = job.scenario,
        got = new Map(job.minutes),
        out: Walked[] = []
      for (const k of job.slow) {
        await pause()
        if (stale()) return null
        out.push(
          walkTable({
            net: model.network(s),
            foot: model.footOf(s.service, s.lastMile),
            runs: job.runs,
            minutes: (x) => got.get(x)! * k,
            lastMileKm: s.lastMile,
            turnaround: SHUTTLE_DEFAULT.turnaround,
          }),
        )
      }
      return out
    }
    case 'try': {
      await pause()
      if (stale()) return null
      const from = driveKey(job.scenario),
        was = model.liveDrive.get(from)
      model.liveDrive.set(from, new Map(job.minutes))
      try {
        const v = makeView(model, job.scenario)
        const out = v.shuttle,
          left = v.totals.strandedAll
        if (!out) return { stops: [], left, slow: left }
        const min = new Map(out.stops.map((x) => [x.stop, x.driveMin])),
          far = walkTable({
            net: model.network(job.scenario),
            foot: model.footOf(job.scenario.service, job.scenario.lastMile),
            runs: out.runs,
            minutes: (x) => min.get(x)! * SLOW,
            lastMileKm: job.scenario.lastMile,
            turnaround: SHUTTLE_DEFAULT.turnaround,
          })
        return {
          stops: out.stops.map((x) => x.stop),
          left,
          slow: left + far.lost,
          plan: out.stops.map((x) => ({ stop: x.stop, runs: x.runs, first: x.first, last: x.last })),
        }
      } finally {
        if (was) model.liveDrive.set(from, was)
        else model.liveDrive.delete(from)
      }
    }
    case 'fit':
      return fit(model, job.scenario, job.tries, async () => (await pause(), stale())).then((x) => x ?? null)
    case 'sense': {
      const out: { key: string; low: number; high: number }[] = [],
        s = model.locked(job.scenario)
      for (const d of doubtsOf(job.scenario)) {
        await pause()
        if (stale()) return null
        const [lo, hi] = d.range(job.scenario)
        out.push({
          key: d.key,
          low: model.solve({ ...s, [d.key]: lo }).stranded,
          high: model.solve({ ...s, [d.key]: hi }).stranded,
        })
      }
      return out
    }
    case 'recommend':
      return recommend(model, job.scenario, job.target, step, job.limits)
    case 'tiers': {
      const got: Got = (early) => (job.ahead?.includes(early) ? lent.get(`${channel}/${id}/${early}`) : null)
      try {
        return await tiers(model, job.scenario, job.target, step, job.limits, got)
      } finally {
        for (const early of job.ahead ?? []) lent.delete(`${channel}/${id}/${early}`)
      }
    }
    case 'lend':
      lent.set(`${job.to}/${job.early}`, job.advice)
      return true
    case 'stop':
      return null
    case 'moves':
      return moves(model, job.scenario, job.n, step)
    case 'sure':
      return sure(model, job.scenario, job.target, job.n, step)
    case 'easy':
      return easy(model, job.scenario, job.mine, job.n, step)
    case 'trials':
      return trials(model, job.scenarios, job.target, job.n, step)
    case 'atop':
      return atop(model, job.scenario, job.minutes, job.lines, job.worst, () => step(null))
    case 'shorter':
      return shorter(model, job.scenario, job.cuts, () => step(null))
    case 'ribbon': {
      const tick = async () => {
        await pause()
        return stale()
      }
      return job.scenario && !(await tick()) ? ribbon(model, job.scenario, job.n, tick, emit, job.had) : null
    }
    case 'apart':
      return apart(model, job.scenario, step)
  }
}

declare const self: any
if (typeof self !== 'undefined' && typeof self.document === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = async (e: MessageEvent) => {
    const { id, job, channel } = e.data
    try {
      const value = await handle(id, job, channel, (partial) => self.postMessage({ id, partial }))
      self.postMessage({ id, value })
    } catch (err) {
      self.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
    }
  }
}
