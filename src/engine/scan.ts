/**
 * 逐班扫描（Connection Scan）：从若干站台出发，某一时刻起能最早几点到达每个站。
 * 顺带记下第一班坐的是哪趟车，供排队仿真决定「挤不挤得上」。
 */
import type { Network } from './network.ts'

export const NEVER = 0x3fffffff

export interface Scan {
  /** 每站最早到达时刻；到不了是 NEVER */
  arrive: Int32Array
  /** 每站最优行程的第一趟车；出发站自己是 -1 */
  firstTrip: Int32Array
  /** 给了 watch 才有：途中在被盯住的站台换上的第一趟车，没有是 -1 */
  viaTrip?: Int32Array
}

export interface Trace extends Scan {
  /** 每站最优行程的最后一个区间，用来回溯路线 */
  lastConn: Int32Array
  /** 每趟车当前算作在哪个区间上车 */
  boardConn: Int32Array
  /** 扫过每个区间时，这趟车是在哪个区间上的 */
  boardOf: Int32Array
  /** 每个站台就绪时刻由哪个区间换乘而来，-1 表示从站外进来 */
  readyConn: Int32Array
}

export interface Workspace {
  ready: Int32Array
  readyFirst: Int32Array
  /** 到这个站台为止已经坐了几段车，用来在同时到达时挑换乘少的 */
  readyLegs: Int32Array
  tripFirst: Int32Array
  tripLegs: Int32Array
  legs: Int32Array
  readyVia: Int32Array
  tripVia: Int32Array
}
export const makeWorkspace = (net: Network): Workspace => ({
  ready: new Int32Array(net.nPlatforms),
  readyFirst: new Int32Array(net.nPlatforms),
  readyLegs: new Int32Array(net.nPlatforms),
  tripFirst: new Int32Array(net.trips.length),
  tripLegs: new Int32Array(net.trips.length),
  legs: new Int32Array(net.nStations),
  readyVia: new Int32Array(net.nPlatforms),
  tripVia: new Int32Array(net.trips.length),
})

const NOT_BOARDED = -2

/** access：可直接进入的站，以及到达其站台的时刻 */
export function scanFrom(
  net: Network,
  access: { station: number; at: number }[],
  ws = makeWorkspace(net),
  trace?: Trace,
  watch?: Uint8Array,
): Scan {
  const { ready, readyFirst, readyLegs, tripFirst, tripLegs, legs, readyVia, tripVia } = ws
  ready.fill(NEVER)
  readyFirst.fill(-1)
  readyLegs.fill(0)
  tripFirst.fill(NOT_BOARDED)
  legs.fill(0)
  const arrive = trace?.arrive ?? new Int32Array(net.nStations)
  const firstTrip = trace?.firstTrip ?? new Int32Array(net.nStations)
  arrive.fill(NEVER)
  firstTrip.fill(-1)
  const viaTrip = watch && new Int32Array(net.nStations).fill(-1)
  if (watch) readyVia.fill(-1)
  if (trace) {
    trace.lastConn.fill(-1)
    trace.boardConn.fill(-1)
    trace.readyConn.fill(-1)
  }
  let start = NEVER
  for (const { station, at } of access) {
    if (at < arrive[station]) arrive[station] = at
    for (const p of net.platformsAt[station]) if (at < ready[p]) ready[p] = at
    if (at < start) start = at
  }
  if (start > net.tMax) return { arrive, firstTrip, viaTrip }
  const { cDep, cArr, cTrip, cTo, cFromP, cToP, cBar, xferTo, xferMin } = net
  const n = cDep.length
  for (let i = net.firstAt[Math.max(0, start)]; i < n; i++) {
    const trip = cTrip[i],
      p = cFromP[i]
    let first = tripFirst[trip]
    // 还没上这趟车，或者在本站上车能少坐一段（避免先坐反方向再折回来）
    if (first === NOT_BOARDED || readyLegs[p] + 1 < tripLegs[trip]) {
      if (ready[p] <= cDep[i] && !(cBar[i] & 1)) {
        first = readyFirst[p] === -1 ? trip : readyFirst[p]
        tripFirst[trip] = first
        tripLegs[trip] = readyLegs[p] + 1
        if (watch) tripVia[trip] = readyVia[p] >= 0 ? readyVia[p] : readyFirst[p] >= 0 && watch[p] ? trip : -1
        if (trace) trace.boardConn[trip] = i
      } else if (first === NOT_BOARDED) continue
    }
    const a = cArr[i],
      s = cTo[i],
      k = tripLegs[trip]
    if (trace) trace.boardOf[i] = trace.boardConn[trip]
    if (cBar[i] & 2) continue
    if (a < arrive[s] || (a === arrive[s] && k < legs[s])) {
      arrive[s] = a
      firstTrip[s] = first
      legs[s] = k
      if (viaTrip) viaTrip[s] = tripVia[trip]
      if (trace) trace.lastConn[s] = i
    }
    const q = cToP[i]
    if (a < ready[q] || (a === ready[q] && k < readyLegs[q])) {
      ready[q] = a
      readyFirst[q] = first
      readyLegs[q] = k
      if (watch) readyVia[q] = tripVia[trip]
      if (trace) trace.readyConn[q] = i
    }
    const xs = xferTo[q],
      ms = xferMin[q]
    for (let j = 0; j < xs.length; j++) {
      const r = a + ms[j],
        z = xs[j]
      if (r < ready[z] || (r === ready[z] && k < readyLegs[z])) {
        ready[z] = r
        readyFirst[z] = first
        readyLegs[z] = k
        if (watch) readyVia[z] = tripVia[trip]
        if (trace) trace.readyConn[z] = i
        // 站外换乘：走过去也算到达那一站
        const zs = net.platformStation[z]
        if (zs !== s && r < arrive[zs]) {
          arrive[zs] = r
          firstTrip[zs] = first
          legs[zs] = k
          if (viaTrip) viaTrip[zs] = tripVia[trip]
          if (trace) trace.lastConn[zs] = i
        }
      }
    }
  }
  return { arrive, firstTrip, viaTrip }
}

export interface Leg {
  line: number
  dir: number
  trip: number
  from: number
  to: number
  dep: number
  arr: number
}

/** 回溯一条具体路线 */
export function routeTo(
  net: Network,
  access: { station: number; at: number }[],
  dest: number,
): { arrive: number; legs: Leg[] } | null {
  const trace: Trace = {
    arrive: new Int32Array(net.nStations),
    firstTrip: new Int32Array(net.nStations),
    lastConn: new Int32Array(net.nStations),
    boardConn: new Int32Array(net.trips.length),
    boardOf: new Int32Array(net.cDep.length),
    readyConn: new Int32Array(net.nPlatforms),
  }
  scanFrom(net, access, makeWorkspace(net), trace)
  if (trace.arrive[dest] >= NEVER) return null
  const legs: Leg[] = []
  let c = trace.lastConn[dest]
  for (let guard = 0; c >= 0 && guard < 20; guard++) {
    const trip = net.cTrip[c]
    const b = trace.boardOf[c]
    const t = net.trips[trip]
    legs.push({
      line: t.line,
      dir: t.dir,
      trip,
      from: net.cFrom[b],
      to: net.cTo[c],
      dep: net.cDep[b],
      arr: net.cArr[c],
    })
    c = trace.readyConn[net.cFromP[b]]
  }
  legs.reverse()
  return { arrive: trace.arrive[dest], legs }
}
