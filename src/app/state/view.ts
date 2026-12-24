/** 后台线程算完后交给界面的结果，只含可直接复制的数据 */
import type { Model, Scenario, Solved } from './scenario.ts'
import type { ShuttleStopPlan } from '../../engine/levers.ts'
import { NEVER, makeWorkspace, scanFrom } from '../../engine/scan.ts'
import { clock as hm } from '../../engine/network.ts'

export interface Departure {
  station: number
  line: number
  dir: number
  dep: number
  load: number
  cap: number
  extra: boolean
  terminus: number
}
export interface BusRun {
  stop: number
  dep: number
  arr: number
  riders: number
  onward: number
  bus: number
  byDest: [number, number][]
}
/** 一个场馆站这一晚：进了多少人，队伍最长多少人、在几点 */
export interface GateLoad {
  station: number
  people: number
  peak: number
  peakAt: number
}

export interface View {
  scenario: Scenario
  totals: Solved['crowd']['totals'] & { byBus: number; strandedAll: number }
  demand: Float64Array
  stranded: Float64Array
  tooLate: Float64Array
  bus: Float64Array
  cliffExit: Int32Array
  failFrom: Int32Array
  sureUntil: Int32Array
  t0: number
  /** 逐分钟累计：走出场馆、赶不上；逐分钟存量：在排队或候车 */
  exitCum: Float64Array
  /** 片区 × 分钟：这一分钟走出场馆的人里有几成赶不上 */
  lateBy: Float32Array
  strandedCum: Float64Array
  waiting: Float64Array
  arrivedCum: Float64Array
  /** 目的站 × 5 分钟一格 的累计赶不上人数 */
  strandedGrid: Float32Array
  gridStep: number
  /** 目的站 × 场馆站：各有多少人去那里进站，按 gates 的顺序排开 */
  sent: Float64Array
  gates: GateLoad[]
  departures: Departure[]
  tripLoad: [number, number][]
  shuttle: { stops: ShuttleStopPlan[]; runs: BusRun[]; riders: number } | null
  /** 赶不上的人，当晚离家最近能到多远：先坐一段能到 5 公里内；本来就住在场馆 5 公里内、坐不到更近处；15 公里内；更远 */
  gap: { near: number; here: number; mid: number; far: number }
  /** 每个片区赶不上的人里，九成还能坐到的、离家最近的站；8 公里内没有是 -1 */
  hub: Int32Array
  /** 每个片区从第几分钟起，之后走出场馆的人大半（四分之三）要坐接驳车；没有是 -1 */
  busFrom: Int32Array
}

/** 赶不上的人不是全都困在场馆：多数能先坐一段。看他们走到站台时（算上排队，且本站的末班已过），离家最近还能坐到哪里。
 *  hub 是每个片区九成人还坐得到的、离家最近的站，8 公里内没有就是 -1 */
function gapOf(
  model: Model,
  s: Scenario,
  c: Solved['crowd'],
  cliff: Int32Array,
): { gap: View['gap']; hub: Int32Array } {
  const net = model.network(s),
    n = net.nStations,
    acc = model.access(s),
    km = model.stationKm(s.service),
    ws = makeWorkspace(net)
  const gap = { near: 0, here: 0, mid: 0, far: 0 },
    own = new Set(acc.map((a) => a.station)),
    at = new Map<number, [number, number][]>()
  for (const [x, m] of c.strandedByExit) {
    const pick = c.choice.get(x),
      wait = acc.map(
        (a, i) => c.queueLen[i][Math.min(c.exit.length - 1, Math.max(0, x + a.walk - c.t0))] / a.gatePerMin,
      )
    for (let d = 0; d < n; d++)
      if (m[d] > 1e-6) {
        const i = pick?.[d] ?? -1,
          t = Math.max(Math.round(x + (i >= 0 ? wait[i] : 0)), cliff[d] + 1)
        if (!at.has(t)) at.set(t, [])
        at.get(t)!.push([d, m[d]])
      }
  }
  // 每个片区赶不上的人里，还坐得到 e 站的有多少
  const total = new Float64Array(n),
    can = new Float64Array(n * n),
    seen = new Uint8Array(n)
  for (const [t, xs] of at) {
    seen.fill(0)
    for (const a of acc) {
      const r = scanFrom(net, [{ station: a.station, at: t + a.walk }], ws)
      for (let e = 0; e < n; e++) if (r.arrive[e] < NEVER) seen[e] = 1
    }
    for (const [d, m] of xs) {
      // ride：坐一段地铁最近能到离家几公里；stay：不坐，离场馆周边的站几公里
      let ride = Infinity,
        stay = Infinity
      for (let e = 0; e < n; e++)
        if (e !== d && seen[e]) {
          const k = km[d * n + e]
          if (own.has(e)) {
            if (k < stay) stay = k
          } else {
            can[d * n + e] += m
            if (k < ride) ride = k
          }
        }
      const best = Math.min(ride, stay)
      if (best > 15) gap.far += m
      else if (best > 5) gap.mid += m
      else if (ride < stay) gap.near += m
      else gap.here += m
      total[d] += m
    }
  }
  const hub = new Int32Array(n).fill(-1)
  for (let d = 0; d < n; d++)
    if (total[d] > 0) {
      let best = HUB_KM
      for (let e = 0; e < n; e++)
        if (can[d * n + e] >= 0.9 * total[d] && km[d * n + e] < best) {
          best = km[d * n + e]
          hub[d] = e
        }
    }
  return { gap, hub }
}
/** 先坐一段再打车，离家超过这么远就不如直接约车 */
const HUB_KM = 8

const cum = (a: Float64Array): Float64Array => {
  let s = 0
  return a.map((x) => (s += x))
}

/** 每个片区最晚几点走出场馆还有车，不看排队。
 *  行程表从散场前半小时算起。末班在那前后的片区，近的站已经断在表外、只剩远的站，会算早几分钟：和往前补的一段取更晚的 */
export function lastExit(model: Model, s: Scenario, c?: Solved['crowd']): Int32Array {
  const { t0, stations } = model.planTable(s),
    gates = model.access(s),
    out = c?.cliffExit ?? stations[0].cliff.map((_, d) => latest(stations.map((p, a) => [p.cliff[d], gates[a].walk])))
  if (!out.some((x) => x < t0)) return out
  const early = model.earlyLast(s)
  return out.map((x, d) => (x < t0 ? Math.max(x, early[d]) : x))
}
/** 各站最晚几点到站台，减去走过去的几分钟，取最晚的；都到不了是 -1 */
const latest = (xs: [cliff: number, walk: number][]): number =>
  Math.max(-1, ...xs.filter(([x]) => x >= 0).map(([x, walk]) => x - walk))

/** 每个片区每一分钟走出场馆的人里，有几成赶不上。末班要是比我们算的早几分钟，拿它往前挪着算会多几个人 */
function lateBy(c: Solved['crowd']): Float32Array {
  const T = c.exit.length,
    all = c.totals.demand || 1,
    r = new Float32Array(c.demand.length * T)
  for (const [t, m] of c.strandedByExit) {
    const i = t - c.t0,
      out = c.exit[i] / all
    if (out > 0) for (let d = 0; d < m.length; d++) if (m[d] > 0) r[d * T + i] = Math.min(1, m[d] / (out * c.demand[d]))
  }
  return r
}
/** 这个片区的末班早 early 分钟，会再多几个人赶不上：晚走 early 分钟的人有几成赶不上，现在就有几成 */
export function moreIf(v: View, d: number, early: number): number {
  const T = v.exitCum.length,
    all = v.exitCum[T - 1] || 1
  let n = 0,
    top = 0
  // 没人走出来的那几分钟，按上一个有人的分钟算
  const f = new Float64Array(T)
  for (let i = 0; i < T; i++) f[i] = v.lateBy[d * T + i]
  for (let i = 0; i < T; i++) {
    const out = v.exitCum[i] - (i ? v.exitCum[i - 1] : 0)
    if (out > 0) top = f[i]
    else f[i] = top
  }
  for (let i = 0; i < T; i++) {
    const out = v.exitCum[i] - (i ? v.exitCum[i - 1] : 0)
    n += out * Math.max(0, f[Math.min(T - 1, i + early)] - f[i])
  }
  return (n / all) * v.demand[d]
}

export function makeView(model: Model, s: Scenario): View {
  const solved = model.solve(s)
  const c = solved.crowd
  const cliffExit = lastExit(model, s, c)
  const net = model.network(s)
  const nD = net.nStations
  const T = c.exit.length
  const waiting = new Float64Array(T)
  for (const q of [...c.queueLen, ...c.platformWait]) for (let i = 0; i < T; i++) waiting[i] += q[i]
  const bus = new Float64Array(nD)
  if (solved.shuttle) for (const r of solved.shuttle.runs) for (const [d, n] of r.byDest) bus[d] += n

  const step = 5,
    bins = Math.ceil(T / step) + 1
  const grid = new Float32Array(nD * bins)
  for (let k = 0; k < c.strandLog.length; k += 3) {
    const d = c.strandLog[k + 1]
    grid[d * bins + Math.min(bins - 1, Math.ceil((c.strandLog[k] - c.t0) / step))] += c.strandLog[k + 2]
  }
  for (let d = 0; d < nD; d++) for (let b = 1; b < bins; b++) grid[d * bins + b] += grid[d * bins + b - 1]

  // 每个片区的人各去了哪个站
  const acc = model.access(s),
    nA = acc.length,
    sent = new Float64Array(nD * nA),
    all = c.totals.demand || 1
  for (const [t, pick] of c.choice) {
    const out = c.exit[t - c.t0] / all,
      take = solved.shuttle?.divert.get(t)
    for (let d = 0; d < nD; d++)
      if (pick[d] >= 0) sent[d * nA + pick[d]] += Math.max(0, out * c.demand[d] - (take?.[d] ?? 0))
  }
  const busFrom = new Int32Array(nD).fill(-1)
  if (solved.shuttle)
    for (let d = 0; d < nD; d++)
      if (bus[d] >= 1) {
        let out = 0,
          ride = 0
        for (let i = T - 1; i >= 0; i--) {
          out += (c.exit[i] / all) * c.demand[d]
          ride += solved.shuttle.divert.get(c.t0 + i)?.[d] ?? 0
          if (out > 0.5 && ride >= 0.75 * out) busFrom[d] = c.t0 + i
        }
      }
  const gates = acc.map((a, i) => {
    let k = 0
    c.queueLen[i].forEach((x, j) => {
      if (x > c.queueLen[i][k]) k = j
    })
    return { station: a.station, people: c.entered[i], peak: c.queueLen[i][k], peakAt: c.t0 + k }
  })

  const departures: Departure[] = []
  // 一趟车经过几个场馆站时，记在最后一个站上，那时该上的人都上了
  const near = new Set(acc.map((a) => a.station))
  net.trips.forEach((t, i) => {
    for (let k = t.stops.length - 2; k >= 0; k--)
      if (near.has(t.stops[k])) {
        if (t.dep[k] >= c.t0)
          departures.push({
            station: t.stops[k],
            line: t.line,
            dir: t.dir,
            dep: t.dep[k],
            load: c.tripLoad.get(i) ?? 0,
            cap: t.cap,
            // 地铁公司自己加密的不算，绿的只留给我们请它加开的
            extra: !!t.extra && !t.rush,
            terminus: t.stops[t.stops.length - 1],
          })
        break
      }
  })
  departures.sort((a, b) => a.dep - b.dep)

  return {
    ...gapOf(model, s, c, cliffExit),
    busFrom,
    scenario: s,
    totals: { ...c.totals, byBus: solved.byBus, strandedAll: solved.stranded },
    demand: c.demand,
    stranded: c.stranded,
    tooLate: c.tooLate,
    bus,
    cliffExit,
    failFrom: c.failFrom,
    sureUntil: c.sureUntil,
    t0: c.t0,
    lateBy: lateBy(c),
    exitCum: cum(c.exit),
    strandedCum: cum(c.strandedAt),
    waiting,
    arrivedCum: cum(c.arrivedAt.slice(0, T)),
    strandedGrid: grid,
    gridStep: step,
    sent,
    gates,
    departures,
    tripLoad: [...c.tripLoad],
    shuttle: solved.shuttle && {
      stops: solved.shuttle.stops,
      riders: solved.shuttle.riders,
      runs: solved.shuttle.runs.map(({ stop, dep, arr, riders, onward, bus, byDest }) => ({
        stop,
        dep,
        arr,
        riders,
        onward,
        bus,
        byDest,
      })),
    },
  }
}
export { NEVER }

/** 走得慢的人（每分钟 46 米，北京地标里场馆集中退场的速度）比本场步速要多走几分钟：周边各站取最少和最多 */
export const SLOW_PACE = 46
export function slowExtra(model: Model, s: Scenario): [number, number] {
  const a = model.access(s),
    b = model.access({ ...s, pace: SLOW_PACE }),
    xs = a.map((x, i) => Math.max(0, b[i].walk - x.walk))
  return [Math.min(...xs), Math.max(...xs)]
}
