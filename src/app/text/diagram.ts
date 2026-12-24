/** 运行图：横轴时间，纵轴车站，一条斜线一趟车。站距按区间运行时分排，车速不变时斜率就不变。只读引擎算好的结果，不改任何数 */
import type { Network, Trip } from '../../engine/network.ts'
import type { Leg } from '../../engine/scan.ts'
import type { Flow } from '../analysis/flow.ts'
import type { Journey, Model, Scenario } from '../state/scenario.ts'
import type { View } from '../state/view.ts'

export interface Row {
  station: number
  /** 离这一格顶上几分钟车程 */
  y: number
  /** 写站名的先后：0 场馆站，1 两头，2 换乘站，3 其他 */
  rank: number
  /** 从场馆那头开来的最后一班几点到这一站；没有车是 -1 */
  last: number
  /** 延时以前的最后一班 */
  was: number
}
/** 一趟车画出来的一段，从场馆那头画起 */
export interface Str {
  /** 车次在路网里的下标 */
  trip: number
  /** 从它停的第几站画起，和 Flow.from 同一种数法 */
  from: number
  up: boolean
  /** 我们加开的，见 ours */
  extra: boolean
  /** 一站一格：几点到、几点开、第几行 */
  stops: [arr: number, dep: number, row: number][]
}
/** 往一个方向的末班：以最后一个能上车的场馆站为准 */
export interface End {
  row: number
  up: boolean
  at: number
  to: number
}
/** 末班走过的一段边。往一个方向常要几趟车接起来：晚的只开到半路，更远的站靠早一点的那趟 */
export interface Edge {
  up: boolean
  /** 是哪一条斜线，见 Str。环线上同一趟车会绕几圈，光认车次不够 */
  trip: number
  from: number
  pts: [t: number, row: number][]
}
export interface Panel {
  key: string
  line: number
  rows: Row[]
  /** 头一行到末一行几分钟车程 */
  span: number
  strs: Str[]
  ends: End[]
  edges: Edge[]
  /** 延时以前的边，只有真往后挪了的方向才有 */
  olds: Edge[]
}

const hops = new WeakMap<object, Map<string, Int32Array>>()
/** 从场馆各站坐几站能到。只用来认哪一头离场馆近 */
function hopsFrom(net: Network, from: number[]): Int32Array {
  let m = hops.get(net.pack)
  if (!m) hops.set(net.pack, (m = new Map()))
  const key = from.join()
  let out = m.get(key)
  if (out) return out
  out = new Int32Array(net.nStations).fill(999)
  const next: number[][] = Array.from({ length: net.nStations }, () => [])
  for (const l of net.pack.lines)
    l.seq.forEach((a, i) => {
      const b = l.seq[i + 1] ?? (l.loop ? l.seq[0] : -1)
      if (b >= 0) {
        next[a].push(b)
        next[b].push(a)
      }
    })
  let edge = [...from]
  for (const s of edge) out[s] = 0
  for (let k = 1; edge.length; k++) {
    const more: number[] = []
    for (const a of edge)
      for (const b of next[a])
        if (out[b] > k) {
          out[b] = k
          more.push(b)
        }
    edge = more
  }
  m.set(key, out)
  return out
}

/** 对策里加开的车，图上画绿的。地铁照惯例给大活动加密的（rush）是它自己的安排，照平常的车画 */
export const ours = (t: Trip & { rush?: boolean }): boolean => !!t.extra && !t.rush

const byLine = new WeakMap<Network, Map<number, number[]>>()
function tripsOf(net: Network, line: number): number[] {
  let m = byLine.get(net)
  if (!m) {
    byLine.set(net, (m = new Map()))
    for (const [i, t] of net.trips.entries()) {
      if (!m.has(t.line)) m.set(t.line, [])
      m.get(t.line)!.push(i)
    }
  }
  return m.get(line) ?? []
}

/** 整条线从上到下怎么排。环线从离场馆最远的地方剪开，场馆站摆在中间；南北走的北边在上，东西走的西边在上 */
function whole(net: Network, line: number, near: Int32Array): number[] {
  const { seq, loop } = net.pack.lines[line],
    n = seq.length
  if (loop) {
    const least = Math.min(...seq.map((s) => near[s])),
      door = seq.flatMap((s, i) => (near[s] === least ? [i] : [])),
      mid = door[door.length >> 1]
    return seq.map((_, i) => seq[(mid - (n >> 1) + i + n) % n])
  }
  const a = net.pack.stations[seq[0]],
    b = net.pack.stations[seq[n - 1]],
    dx = (b.x! - a.x!) * 0.77,
    dy = b.y! - a.y!
  return (Math.abs(dy) > Math.abs(dx) ? dy > 0 : dx < 0) ? [...seq].reverse() : [...seq]
}
/** 只要坐的这一程：上车站在上，下车站在下。环线走哪边，照着要坐的那趟车 */
function ridden(net: Network, l: Leg): number[] {
  const { seq, loop } = net.pack.lines[l.line],
    n = seq.length,
    a = seq.indexOf(l.from),
    b = seq.indexOf(l.to)
  if (!loop) return a < b ? seq.slice(a, b + 1) : seq.slice(b, a + 1).reverse()
  const t = net.trips[l.trip],
    step = seq[(a + 1) % n] === t.stops[boardAt(t, l) + 1] ? 1 : -1,
    out = [l.from]
  for (let i = a; out[out.length - 1] !== l.to && out.length < n; ) out.push(seq[(i = (i + step + n) % n)])
  return out
}
/** 环线上同一趟车会两次经过同一站，按开车时刻认是哪一次 */
const boardAt = (t: Trip, l: Leg) => t.stops.findIndex((s, i) => s === l.from && t.dep[i] === l.dep)

/** 一趟车按行号切成一段段单向的路：环线会绕回来，要切开；大站车跳几站不算断 */
function runsOf(t: Trip, at: Map<number, number>): { a: number; b: number; up: boolean }[] {
  const r = t.stops.map((s) => at.get(s) ?? -1),
    on = (i: number) => r[i] >= 0 && r[i + 1] >= 0 && Math.abs(r[i + 1] - r[i]) < 8,
    out: { a: number; b: number; up: boolean }[] = []
  for (let i = 0; i + 1 < r.length; i++) {
    if (!on(i)) continue
    const up = r[i + 1] < r[i],
      a = i
    while (i + 2 < r.length && on(i + 1) && r[i + 2] < r[i + 1] === up) i++
    out.push({ a, b: i + 1, up })
  }
  return out
}

/** 这条线上从场馆那头往外开的每一趟车。往下开的从最上面的场馆站画起，往上开的从最下面的画起；不经过场馆这头的车，跟散场的人无关 */
function strsOf(net: Network, line: number, at: Map<number, number>, top: number, low: number): Str[] {
  const out: Str[] = []
  for (const trip of tripsOf(net, line)) {
    const t = net.trips[trip],
      row = (k: number) => at.get(t.stops[k])!
    for (const { a, b, up } of runsOf(t, at)) {
      let from = a
      while (from < b && (up ? row(from) > low : row(from) < top)) from++
      if (from >= b || row(from) > low || row(from) < top) continue
      const stops: Str['stops'] = []
      for (let k = from; k <= b; k++) stops.push([t.arr[k], t.dep[k], row(k)])
      out.push({ trip, from, up, extra: ours(t), stops })
    }
  }
  return out.sort((a, b) => a.stops[0][1] - b.stops[0][1])
}
/** 折线的点：停站是平的，跑起来是斜的 */
export const pathOf = (stops: Str['stops']): [t: number, row: number][] =>
  stops.flatMap(([a, d, r], i): [number, number][] =>
    !i
      ? [[d, r]]
      : i === stops.length - 1 || a === d
        ? [[a, r]]
        : [
            [a, r],
            [d, r],
          ],
  )

/** 往一个方向，每一行最后一班是谁；同一趟车连着的几行接成一段边 */
function edgeOf(strs: Str[], up: boolean, n: number): { last: Int32Array; edges: Edge[] } {
  const last = new Int32Array(n).fill(-1),
    by: ([s: Str, i: number] | null)[] = Array(n).fill(null)
  for (const s of strs)
    if (s.up === up)
      s.stops.forEach(([a, d, r], i) => {
        const t = i ? a : d
        if (t > last[r]) {
          last[r] = t
          by[r] = [s, i]
        }
      })
  const edges: Edge[] = [],
    way = up ? [...by].reverse() : by
  for (let k = 0; k < way.length; k++) {
    const hit = way[k]
    if (!hit) continue
    const [s, a] = hit
    let b = a
    while (way[k + 1]?.[0] === s) b = way[++k]![1]
    // 接在别的车后面的，从前一站画起，线才连得上它自己
    const k0 = Math.max(0, edges.length ? a - 1 : a)
    if (b > k0) edges.push({ up, trip: s.trip, from: s.from, pts: pathOf(s.stops.slice(k0, b + 1)) })
  }
  return { last, edges }
}

const lines = new WeakMap<object, Uint8Array>()
/** 每个站有几条线 */
function crossOf(net: Network): Uint8Array {
  let c = lines.get(net.pack)
  if (!c) {
    lines.set(net.pack, (c = new Uint8Array(net.nStations)))
    for (const l of net.pack.lines) for (const s of new Set(l.seq)) c[s]++
  }
  return c
}

function panel(net: Network, was: Network, own: Set<number>, near: Int32Array, line: number, leg?: Leg): Panel {
  const seq = leg ? ridden(net, leg) : whole(net, line, near),
    n = seq.length,
    at = new Map(seq.map((s, i) => [s, i])),
    cross = crossOf(net)
  // 相邻两站平均开几分钟
  const sum = seq.map(() => 0),
    cnt = seq.map(() => 0)
  for (const id of tripsOf(net, line)) {
    const t = net.trips[id]
    for (let i = 0; i + 1 < t.stops.length; i++) {
      const a = at.get(t.stops[i]),
        b = at.get(t.stops[i + 1])
      if (a == null || b == null || Math.abs(a - b) !== 1) continue
      sum[Math.max(a, b)] += t.arr[i + 1] - t.dep[i]
      cnt[Math.max(a, b)]++
    }
  }
  const least = Math.min(...seq.map((s) => near[s])),
    home = leg ? [0] : seq.flatMap((s, i) => (near[s] === least ? [i] : [])),
    top = home[0],
    low = home[home.length - 1]
  const strs = strsOf(net, line, at, top, low),
    dirs = leg ? [false] : [true, false],
    now = dirs.map((up) => edgeOf(strs, up, n)),
    before = was === net ? now : dirs.map((up) => edgeOf(strsOf(was, line, at, top, low), up, n))
  let y = 0
  const rows = seq.map((station, i): Row => {
    if (i) y += cnt[i] ? Math.max(1, sum[i] / cnt[i]) : 2.5
    return {
      station,
      y,
      rank: own.has(station) ? 0 : !i || i === n - 1 ? 1 : cross[station] > 1 ? 2 : 3,
      last: Math.max(...now.map((d) => d.last[i])),
      was: Math.max(...before.map((d) => d.last[i])),
    }
  })
  const ends = dirs.flatMap((up): End[] => {
    const row = up ? top : low
    let e: End | null = null
    for (const s of strs) {
      if (s.up !== up) continue
      const i = s.stops.findIndex((x) => x[2] === row),
        t = net.trips[s.trip]
      if (i >= 0 && i + 1 < s.stops.length && (!e || s.stops[i][1] > e.at))
        e = { row, up, at: s.stops[i][1], to: t.stops[t.stops.length - 1] }
    }
    return e ? [e] : []
  })
  return {
    key: leg ? `${line}|${leg.from}|${leg.to}` : `${line}`,
    line,
    rows,
    span: Math.max(1, y),
    strs,
    ends,
    edges: now.flatMap((d) => d.edges),
    olds: before.flatMap((d, i) => (d.last.some((t, r) => t >= 0 && now[i].last[r] > t + 1) ? d.edges : [])),
  }
}

function build(model: Model, v: View, want: { line: number; leg?: Leg }[]): Panel[] {
  const s = v.scenario,
    net = model.network(s),
    // 原来的末班：自己配的延时、公告里的延时都不算
    was = model.network({ ...s, extend: {}, specials: 0, notice: undefined }),
    acc = model.access(s).map((a) => a.station),
    near = hopsFrom(net, acc),
    own = new Set(acc)
  return want.map((w) => panel(net, was, own, near, w.line, w.leg))
}
/** 画整条线 */
export const panelsOf = (model: Model, v: View, ids: number[]): Panel[] =>
  build(
    model,
    v,
    ids.map((line) => ({ line })),
  )
/** 行程图：每一程一格，只画要坐的那几站 */
export const tripPanels = (model: Model, v: View, j: Journey): Panel[] =>
  build(
    model,
    v,
    j.legs.map((leg) => ({ line: leg.line, leg })),
  )

/** 这条线延了时没有：自己配的，或者公告里的 */
export const longer = (s: Scenario, line: string) =>
  (s.extend[line] ?? 0) > 0 || !!s.notice?.some((x) => x.line === line)
/** 要紧的线，按要紧的先后：门口按上车人数排，别的按漏了多少人排，延了时的都算上。main 是默认画的几条 */
export function linesOf(model: Model, v: View): { main: number[]; all: number[] } {
  const s = v.scenario,
    pack = model.packs.networks[s.service],
    own = new Set(model.access(s).map((a) => a.station)),
    load = new Float64Array(pack.lines.length),
    lost = pack.lines.map((l) => [...new Set(l.seq)].reduce((a, x) => a + v.stranded[x], 0))
  for (const d of v.departures) load[d.line] += d.load
  const ids = pack.lines.map((_, i) => i),
    isDoor = (i: number) => pack.lines[i].seq.some((x) => own.has(x)),
    late = (i: number) => longer(s, pack.lines[i].n)
  const door = ids.filter(isDoor).sort((a, b) => load[b] - load[a]),
    rest = ids.filter((i) => !isDoor(i)).sort((a, b) => +late(b) - +late(a) || lost[b] - lost[a]),
    more = rest.filter(late),
    // 漏的人不到一成的线，不占一格
    bad = rest.filter((i) => !late(i) && lost[i] >= Math.max(20, v.totals.strandedAll * 0.1))
  const main = [...door.slice(0, 2), ...more.slice(0, 2)]
  if (main.length < 3) main.push(...bad.slice(0, 1))
  return { main, all: [...new Set([...main, ...door, ...more, ...bad])].slice(0, 6) }
}

/** 这趟车此刻走到第几行（可以是小数）、在画出来的第几段上；还没开或已经到了是 null */
export function whereAt(s: Str, t: number): { row: number; leg: number } | null {
  const p = s.stops
  if (t < p[0][1] || t > p[p.length - 1][0]) return null
  let i = 0
  while (i + 2 < p.length && p[i + 1][0] <= t) i++
  const [, dep, a] = p[i],
    [arr, , b] = p[i + 1]
  return { row: t >= arr ? b : t <= dep ? a : a + ((b - a) * (t - dep)) / (arr - dep), leg: i }
}

const nth = new WeakMap<Flow, Map<number, number>>()
/** 画出来的每一段车上有多少散场观众 */
export function aboard(f: Flow, s: Str): Float32Array {
  let m = nth.get(f)
  if (!m) nth.set(f, (m = new Map([...f.trip].map((id, k) => [id, k]))))
  const out = new Float32Array(s.stops.length - 1),
    k = m.get(s.trip)
  if (k != null)
    for (let i = 0; i < out.length; i++) {
      const z = f.at[k] + s.from + i - f.from[k]
      if (z >= f.at[k] && z < f.at[k + 1]) out[i] = f.load[z]
    }
  return out
}

/** 照同样几条线坐，在哪一程没车了 */
export interface Miss {
  /** 第几程 */
  leg: number
  /** 几点到那一程的站台 */
  at: number
  /** 那一程的末班几点开走的 */
  gone: number
  /** 断之前坐上的几趟 */
  rode: Leg[]
}
/** 几点走出场馆、照 j 的几条线坐，会断在哪一换；坐得到是 null。拿最晚时刻加一分钟来问，就知道极限卡在哪里 */
export function missOf(net: Network, j: Journey, exitAt: number): Miss | null {
  const rode: Leg[] = []
  let t = exitAt + j.walk
  for (const [i, l] of j.legs.entries()) {
    let best: Leg | null = null,
      gone = -1
    for (const trip of tripsOf(net, l.line)) {
      const x = net.trips[trip]
      if (x.dir !== l.dir) continue
      for (let a = x.stops.indexOf(l.from); a >= 0; a = x.stops.indexOf(l.from, a + 1)) {
        const b = x.stops.indexOf(l.to, a + 1)
        if (b < 0) break
        gone = Math.max(gone, x.dep[a])
        if (x.dep[a] >= t && (!best || x.arr[b] < best.arr)) best = { ...l, trip, dep: x.dep[a], arr: x.arr[b] }
      }
    }
    if (!best) return { leg: i, at: t, gone, rode }
    rode.push(best)
    if (j.legs[i + 1]) t = best.arr + changeOf(net, l, j.legs[i + 1])
  }
  return null
}
/** 从这一程的站台走到下一程的站台要几分钟 */
export function changeOf(net: Network, a: Leg, b: Leg): number {
  const p = (s: number, l: Leg) => net.pack.platforms.findIndex((x) => x[0] === s && x[1] === l.line && x[2] === l.dir),
    from = p(a.to, a),
    to = p(b.from, b),
    k = net.xferTo[from].indexOf(to)
  return from === to || k < 0 ? 0 : net.xferMin[from][k]
}

/** 从几点起，这时走出场馆的人过半坐不到家：各片区按去的人数加权。整夜都坐得到是 -1 */
export function halfAt(v: View): number {
  const order = [...v.demand.keys()].filter((d) => v.demand[d] > 0).sort((a, b) => v.cliffExit[a] - v.cliffExit[b])
  let left = order.reduce((a, d) => a + v.demand[d], 0)
  const half = left / 2
  for (const [i, d] of order.entries()) {
    left -= v.demand[d]
    // 同一分钟断的几个片区一起算完
    if (v.cliffExit[order[i + 1]] === v.cliffExit[d]) continue
    if (left < half) return v.cliffExit[d] < 0 ? -1 : v.cliffExit[d] + 1
  }
  return -1
}
/** 场馆周边有几个方向的车。整场还没算完时，时间轴照这个数先占好高度，算完不跳 */
export function waysNear(model: Model, s: Scenario): number {
  const near = new Set(model.access(s).map((a) => a.station)),
    from = Math.min(Math.floor((s.end - 30) / 30) * 30, 22 * 60),
    ways = new Set<string>()
  for (const t of model.network(s).trips)
    if (t.stops.some((x, k) => k < t.stops.length - 1 && near.has(x) && t.dep[k] >= from))
      ways.add(`${t.line}|${t.dir}`)
  return ways.size
}
