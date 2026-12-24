/** 人流：能到家的人各坐了哪趟车、走了哪一段，场馆站口每分钟站着多少人。
 *  只把仿真的上车流水倒推成路线，不另加假设，人数和 totals 对得上。
 *  和仿真一样，换乘以后的车不限座，见 docs/method.md */
import type { Network, NetworkPack } from '../../engine/network.ts'
import { makeWorkspace, NEVER, scanFrom, type Trace } from '../../engine/scan.ts'
import type { Model, Scenario } from '../state/scenario.ts'

/** 坐一程车：哪条线、哪个方向、哪站上、哪站下 */
export type Ride = [line: number, dir: number, from: number, to: number]
/** 去同一个片区的一种坐法，和这么走的人数。没有 legs 的，是从场馆边上的车站直接走路、骑车回去的 */
export interface Way {
  n: number
  legs: Ride[]
}
/** 一个场馆站口的这一晚。数组都是一分钟一格 */
export interface GateFlow {
  station: number
  /** 从场馆走过来几分钟 */
  walk: number
  /** 这一分钟走出场馆、往这里来的人 */
  out: Float32Array
  /** 走在路上的、在进站口排队的、在站台等车的 */
  coming: Float32Array
  queue: Float32Array
  platform: Float32Array
  /** 累计离开站口的（上了车的，和从这里直接走路、骑车回去的）；累计白等一场没车可坐的 */
  gone: Float32Array
  lost: Float32Array
}
export interface Flow {
  scenario: Scenario
  /** 后台算了多少毫秒 */
  ms: number
  /** 逐分钟数组的第 0 格是几点 */
  t0: number
  /** 倒推出路线的人，和 totals.home 是同一个数；其中从站口直接走路、骑车回去，没坐车的 */
  people: number
  onFoot: number
  gates: GateFlow[]
  /** 累计：走出场馆时就已经没车，哪个站也没去的人 */
  noTrain: Float32Array
  /** 这一分钟在车上的、在换乘的、下了最后一趟车正往家走的 */
  riding: Float32Array
  changing: Float32Array
  homeward: Float32Array
  /** 有散场观众的车。trip[k] 是 model.network(scenario).trips 的下标，观众从它停的第 from[k] 站起才有；
   *  往后每一段车上有多少人，依次是 load[at[k]] 到 load[at[k + 1] - 1] */
  trip: Int32Array
  from: Int32Array
  at: Int32Array
  load: Float32Array
  /** 每段轨道整夜走过多少人。顺序同 segments(pack)，一段两个数：顺着站序的、逆着的 */
  seg: Float32Array
  /** 换乘：在哪站下、去哪站上、几点下、几点上、多少人，五个一组，按下车时刻排 */
  change: Float32Array
  /** 每个片区的人各怎么坐的，人多的在前 */
  ways: Way[][]
}

/** 一段轨道：某条线上相邻的两站，a 在站序里靠前 */
export interface Segment {
  line: number
  a: number
  b: number
}
interface Rails {
  list: Segment[]
  of: Map<number, number>
  gaps: Map<number, [number, boolean][]>
}
const rails = new WeakMap<NetworkPack, Rails>()
const key = (line: number, a: number, b: number) => (line * 1024 + a) * 1024 + b
function railsOf(pack: NetworkPack): Rails {
  let r = rails.get(pack)
  if (r) return r
  r = { list: [], of: new Map(), gaps: new Map() }
  for (const [line, l] of pack.lines.entries())
    for (let i = 0; i < l.seq.length - (l.loop ? 0 : 1); i++) {
      const a = l.seq[i],
        b = l.seq[(i + 1) % l.seq.length]
      r.of.set(key(line, a, b), r.list.length)
      r.list.push({ line, a, b })
    }
  rails.set(pack, r)
  return r
}
/** 全网每一段轨道，人流图按这个顺序记人数 */
export const segments = (pack: NetworkPack): Segment[] => railsOf(pack).list
/** 从 a 站开到下一个停的 b 站，经过哪几段；true 是逆着站序。大站车跳过的站也算经过 */
export function passes(pack: NetworkPack, line: number, a: number, b: number): [seg: number, back: boolean][] {
  const r = railsOf(pack),
    k = key(line, a, b)
  let hit = r.gaps.get(k)
  if (hit) return hit
  const one = (x: number, y: number): [number, boolean][] => {
    const go = r.of.get(key(line, x, y))
    if (go != null) return [[go, false]]
    const back = r.of.get(key(line, y, x))
    return back != null ? [[back, true]] : []
  }
  hit = one(a, b)
  if (!hit.length) {
    const seq = pack.lines[line].seq,
      j = seq.indexOf(b)
    for (let i = seq.indexOf(a), d = Math.sign(j - i); i !== j; i += d) hit.push(...one(seq[i], seq[i + d]))
  }
  r.gaps.set(k, hit)
  return hit
}
/** 坐一程车经过哪几段：照着一趟真停这两站的车走，环线绕哪边、机场线先到哪座航站楼就都对 */
function track(pack: NetworkPack, [line, dir, from, to]: Ride): [seg: number, back: boolean][] {
  for (const [l, d, , , stops] of pack.trips) {
    if (l !== line || d !== dir) continue
    const i = stops.indexOf(from),
      j = i < 0 ? -1 : stops.indexOf(to, i + 1)
    if (j > 0) return stops.slice(i, j).flatMap((x, k) => passes(pack, line, x, stops[i + k + 1]))
  }
  return []
}

const sum = (xs: ArrayLike<number>) => {
  let s = 0
  for (let i = 0; i < xs.length; i++) s += xs[i]
  return s
}

/** 重算一遍这场，把上了车的人摊到每一段轨道上。stop 每 0.2 秒问一声，回 true 就不算了；
 *  问得太勤，同一条线程上的别的活每次都插进来，反而拖慢 */
export async function makeFlow(model: Model, s: Scenario, stop?: () => Promise<boolean>): Promise<Flow | null> {
  const begin = performance.now(),
    c = model.solve(s).crowd,
    net = model.network(s),
    acc = model.access(s),
    foot = model.footOf(s.service, s.lastMile),
    nS = net.nStations,
    T = c.exit.length,
    log = c.rideLog
  // 每个区间是它那趟车的第几段
  const nth = new Int32Array(net.cTrip.length),
    seen = new Int32Array(net.trips.length)
  for (let i = 0; i < nth.length; i++) nth[i] = seen[net.cTrip[i]]++

  const ws = makeWorkspace(net),
    trace: Trace = {
      arrive: new Int32Array(nS),
      firstTrip: new Int32Array(nS),
      lastConn: new Int32Array(nS),
      boardConn: new Int32Array(net.trips.length),
      boardOf: new Int32Array(net.cDep.length),
      readyConn: new Int32Array(net.nPlatforms),
    },
    home = new Int32Array(nS),
    off = new Int32Array(nS)
  const loads = new Map<number, Float64Array>(),
    moves = new Map<number, number>(),
    routes = Array.from({ length: nS }, () => new Map<string, Way>()),
    boarded = acc.map(() => new Float64Array(T)),
    /** 每一分钟多几个、少几个，最后累加 */
    riding = new Float64Array(T + 1),
    changing = new Float64Array(T + 1),
    homeward = new Float64Array(T + 1)
  const put = (a: Float64Array, t: number, n: number) => (a[Math.min(T, Math.max(0, t - c.t0))] += n)
  let onFoot = 0,
    asked = performance.now()
  // 流水按时刻、车站排好了：同一分钟从同一个站上车的人，坐法出自同一次扫描
  for (let k = 0; k < log.length; k += 4) {
    const t = log[k],
      a = log[k + 1],
      d = log[k + 2],
      n = log[k + 3]
    if (!k || t !== log[k - 4] || a !== log[k - 3]) {
      if (stop && performance.now() - asked > 200) {
        if (await stop()) return null
        asked = performance.now()
      }
      scanFrom(net, [{ station: acc[a].station, at: t }], ws, trace)
      // 最后一段走路、骑车的接法，要和行程表一模一样：接到的那一站自己也是走过去更快的，就从更早下车的地方算起
      for (let x = 0; x < nS; x++) {
        home[x] = trace.arrive[x]
        off[x] = x
      }
      for (const f of foot)
        if (trace.arrive[f.from] < NEVER && trace.arrive[f.from] + f.min < home[f.to]) {
          home[f.to] = trace.arrive[f.from] + f.min
          off[f.to] = off[f.from]
        }
    }
    boarded[a][t - c.t0] += n
    // 从下车的地方往回找：最后一程在哪上的车，上车前是哪一程换过来的
    const legs: Ride[] = []
    let down = t,
      next = -1
    for (let x = trace.lastConn[off[d]]; x >= 0; x = trace.readyConn[net.cFromP[next]]) {
      const b = trace.boardOf[x],
        id = net.cTrip[x],
        trip = net.trips[id]
      let on = loads.get(id)
      if (!on) loads.set(id, (on = new Float64Array(trip.stops.length - 1)))
      for (let z = nth[b]; z <= nth[x]; z++) on[z] += n
      put(riding, net.cDep[b], n)
      put(riding, net.cArr[x], -n)
      if (next < 0) down = net.cArr[x]
      else {
        const m = ((net.cTo[x] * 512 + net.cFrom[next]) * 2048 + net.cArr[x]) * 2048 + net.cDep[next]
        moves.set(m, (moves.get(m) ?? 0) + n)
        put(changing, net.cArr[x], n)
        put(changing, net.cDep[next], -n)
      }
      legs.unshift([trip.line, trip.dir, net.cFrom[b], net.cTo[x]])
      next = b
    }
    put(homeward, down, n)
    put(homeward, home[d], -n)
    if (!legs.length) onFoot += n
    const id = legs.join(),
      way = routes[d].get(id)
    if (way) way.n += n
    else routes[d].set(id, { n, legs })
  }

  const ids = [...loads.keys()].sort((x, y) => x - y),
    // 头尾没有散场观众的那几段不留
    trips = ids.map((id) => {
      const on = loads.get(id)!
      let from = 0,
        to = on.length
      while (from < to && !(on[from] > 0)) from++
      while (to > from && !(on[to - 1] > 0)) to--
      return { from, on: on.subarray(from, to) }
    })
  const at = new Int32Array(ids.length + 1)
  trips.forEach((x, k) => (at[k + 1] = at[k] + x.on.length))
  const load = new Float32Array(at[ids.length])
  trips.forEach((x, k) => load.set(x.on, at[k]))
  const cars = { trip: Int32Array.from(ids), from: Int32Array.from(trips, (x) => x.from), at, load }

  // 收车那一分钟起，还没上车的都算白等
  const last = net.tMax - c.t0
  const gates = acc.map((g, a): GateFlow => {
    const mk = () => new Float32Array(T),
      x: GateFlow = {
        station: g.station,
        walk: g.walk,
        out: Float32Array.from(c.heading[a]),
        coming: mk(),
        queue: mk(),
        platform: mk(),
        gone: mk(),
        lost: mk(),
      }
    let sent = 0,
      coming = 0,
      gone = 0
    for (let i = 0; i < T; i++) {
      sent += c.heading[a][i]
      coming += c.heading[a][i] - (i >= g.walk ? c.heading[a][i - g.walk] : 0)
      gone += boarded[a][i]
      const wait = i < last
      x.coming[i] = wait ? Math.max(0, coming) : 0
      x.queue[i] = wait ? c.queueLen[a][i] : 0
      x.platform[i] = wait ? c.platformWait[a][i] : 0
      x.gone[i] = gone
      x.lost[i] = Math.max(0, sent - gone - (wait ? coming + c.queueLen[a][i] + c.platformWait[a][i] : 0))
    }
    return x
  })
  let stranded = 0
  const noTrain = Float32Array.from(c.strandedAt, (n, i) => {
    stranded += n
    return Math.max(0, stranded - gates.reduce((x, g) => x + g.lost[i], 0))
  })
  const run = (a: Float64Array) => {
    let now = 0
    return Float32Array.from(a.subarray(0, T), (x) => Math.max(0, (now += x)))
  }
  return {
    scenario: s,
    ms: Math.round(performance.now() - begin),
    t0: c.t0,
    people: routes.reduce((x, m) => x + sum([...m.values()].map((w) => w.n)), 0),
    onFoot,
    gates,
    noTrain,
    riding: run(riding),
    changing: run(changing),
    homeward: run(homeward),
    ...cars,
    seg: segBy(cars, net),
    change: Float32Array.from(
      [...moves]
        .map(([m, n]) => {
          const dep = m % 2048,
            x = Math.floor(m / 2048),
            y = Math.floor(x / 2048)
          return [Math.floor(y / 512), y % 512, x % 2048, dep, n]
        })
        .sort((x, y) => x[2] - y[2])
        .flat(),
    ),
    ways: routes.map((m) => [...m.values()].sort((x, y) => y.n - x.n)),
  }
}

/** 此刻在跑、载着散场观众的一趟车：在它的第几段、开到这一段的几成、车上多少观众 */
export interface Moving {
  trip: number
  leg: number
  f: number
  n: number
}
export function movingAt(flow: Flow, net: Network, t: number): Moving[] {
  const out: Moving[] = []
  for (let k = 0; k < flow.trip.length; k++) {
    const { dep, arr } = net.trips[flow.trip[k]],
      a = flow.from[k],
      b = a + flow.at[k + 1] - flow.at[k] - 1
    if (t < dep[a] || t > arr[b + 1]) continue
    let i = a
    while (i < b && t >= dep[i + 1]) i++
    out.push({
      trip: flow.trip[k],
      leg: i,
      f: Math.min(1, (t - dep[i]) / Math.max(0.2, arr[i + 1] - dep[i])),
      n: flow.load[flow.at[k] + i - a],
    })
  }
  return out
}
/** 到 t 这一刻为止，每段轨道已经走过多少人，格式同 Flow.seg；不写 t 就是一整夜。播放时用它，河就慢慢变宽 */
export function segBy(cars: Pick<Flow, 'trip' | 'from' | 'at' | 'load'>, net: Network, t = Infinity): Float32Array {
  const out = new Float32Array(segments(net.pack).length * 2)
  cars.trip.forEach((id, k) => {
    const { dep, line, stops } = net.trips[id]
    for (let z = cars.at[k], i = cars.from[k]; z < cars.at[k + 1] && dep[i] <= t; z++, i++)
      for (const [g, back] of passes(net.pack, line, stops[i], stops[i + 1]))
        out[g * 2 + (back ? 1 : 0)] += cars.load[z]
  })
  return out
}
/** 一个站口在某一刻：走在路上、排队、站台上各多少人，累计走了多少、白等了多少。两分钟之间按直线算 */
export function gateAt(
  flow: Flow,
  g: GateFlow,
  t: number,
): Record<'coming' | 'queue' | 'platform' | 'gone' | 'lost', number> {
  const x = Math.min(g.gone.length - 1, Math.max(0, t - flow.t0)),
    i = Math.floor(x),
    j = Math.min(g.gone.length - 1, i + 1),
    at = (a: Float32Array) => a[i] + (a[j] - a[i]) * (x - i)
  return { coming: at(g.coming), queue: at(g.queue), platform: at(g.platform), gone: at(g.gone), lost: at(g.lost) }
}

/** 这一刻刚从某个站开走、又在那里拉上了人的车：哪条线，开走了几分钟（不到 span 分钟的才算）。
 *  环线一趟车一晚上在同一个站停好几次，每一次都算 */
export function leaving(
  flow: Flow,
  net: Network,
  station: number,
  t: number,
  span = 1.2,
): { line: number; ago: number }[] {
  const out: { line: number; ago: number }[] = []
  flow.trip.forEach((id, k) => {
    const { line, stops, dep } = net.trips[id]
    for (let z = flow.at[k], i = flow.from[k]; z < flow.at[k + 1] && dep[i] <= t; z++, i++)
      if (stops[i] === station && t - dep[i] <= span && flow.load[z] - (z > flow.at[k] ? flow.load[z - 1] : 0) >= 1)
        out.push({ line, ago: t - dep[i] })
  })
  return out
}

/** 一个片区的人坐哪几条线回的家：同样几条线的并在一起，人多的在前。line 是线号，接着坐同一条线的只写一次 */
export function linesOf(flow: Flow, d: number): { lines: number[]; n: number }[] {
  const by = new Map<string, { lines: number[]; n: number }>()
  for (const w of flow.ways[d]) {
    const lines = w.legs.map((l) => l[0]).filter((l, i, xs) => l !== xs[i - 1]),
      had = by.get(lines.join())
    if (had) had.n += w.n
    else by.set(lines.join(), { lines, n: w.n })
  }
  return [...by.values()].sort((x, y) => y.n - x.n)
}
/** 只看一个片区的人走了哪几段，格式同 Flow.seg。选中片区时用它画线宽 */
export function segOf(flow: Flow, pack: NetworkPack, d: number): Float32Array {
  const out = new Float32Array(flow.seg.length)
  for (const w of flow.ways[d])
    for (const leg of w.legs) for (const [g, back] of track(pack, leg)) out[g * 2 + (back ? 1 : 0)] += w.n
  return out
}
/** 每条线送走多少人：坐过这条线的都算，换乘的人每条线各算一次 */
export function byLine(flow: Flow, pack: NetworkPack): Float64Array {
  const out = new Float64Array(pack.lines.length)
  for (const ways of flow.ways) for (const w of ways) for (const l of new Set(w.legs.map((x) => x[0]))) out[l] += w.n
  return out
}
