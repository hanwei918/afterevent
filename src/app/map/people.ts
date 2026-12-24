/** 把一场的结果拆成一个个点：一个点是几个人，家在哪，几点离开场馆，或者没走成。
 *  人数和时刻全部来自推演结果；点撒在车站周围的哪一格是示意 */
import type { Flow } from '../analysis/flow.ts'
import type { View } from '../state/view.ts'
import type { Pt } from './geo.ts'

export interface Dot {
  /** 要去的片区 */
  d: number
  home: Pt
  /** 灯比整片早一点或晚一点灭，分钟 */
  lag: number
  /** 赶不上：几点断的；走成了是 Infinity */
  lost: number
  bus: boolean
  /** 几点上车离开场馆：第一趟地铁，或者接驳车 */
  go: number
  seat: number
  /** 灯的明暗，0 到 2 */
  tone: number
}
export interface Crowd {
  unit: number
  dots: Dot[]
  /** 每个片区的灯大约铺开多远，世界坐标 */
  spread: Float64Array
}

/** 一个点几个人：点太多糊成一片，太少看不出轻重 */
export const unitOf = (people: number) => [1, 2, 5, 10, 20, 50].find((u) => people / u <= 5000) ?? 100

/** 一公里在世界坐标里多长，按北京的纬度 */
export const KM = 1 / (40075 * Math.cos((39.95 * Math.PI) / 180))
/** 灯排在正南正北的格子上，跟北京的街一样，间距 0.24 公里 */
export const CELL = 0.24 * KM

/** 有种子的随机数：同一场每次画出来都一样 */
export const rand = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
/** 按比例分整数，总数对得上 */
function split(xs: ArrayLike<number>, unit: number, cap?: ArrayLike<number>): Int32Array {
  const out = new Int32Array(xs.length),
    left: [number, number][] = []
  let sum = 0,
    got = 0
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i] / unit
    sum += x
    out[i] = Math.min(Math.floor(x), cap ? cap[i] : Infinity)
    got += out[i]
    if (!cap || out[i] < cap[i]) left.push([x - Math.floor(x), i])
  }
  left.sort((a, b) => b[0] - a[0])
  for (const [f, i] of left) {
    if (got >= Math.round(sum) || f <= 0) break
    out[i]++
    got++
  }
  return out
}

let lattice: { key: string; cells: Map<number, Pt[]>; spread: Float64Array } | null = null
/** 每个片区的灯占哪些格子：离车站近的先占，隔几格空一格；各片区不重叠 */
function homes(pos: Pt[], need: Int32Array, key: string) {
  if (lattice?.key === key) return lattice
  const taken = new Set<string>(),
    cells = new Map<number, Pt[]>(),
    spread = new Float64Array(pos.length)
  // 人少的片区先占，免得被旁边的大片区挤远
  const ids = [...need.keys()].filter((d) => need[d] > 0).sort((a, b) => need[a] - need[b])
  for (const d of ids) {
    const r = rand(d * 7919 + 17),
      n = need[d],
      [cx, cy] = [Math.round(pos[d][0] / CELL), Math.round(pos[d][1] / CELL)]
    const reach = Math.ceil(Math.sqrt(n * 1.6)) + 9,
      list: [number, number, number][] = []
    for (let i = -reach; i <= reach; i++)
      for (let j = -reach; j <= reach; j++) list.push([Math.hypot(i, j) + r() * (2.2 + Math.sqrt(n) * 0.62), i, j])
    list.sort((a, b) => a[0] - b[0])
    const own: Pt[] = []
    for (const [, i, j] of list) {
      if (own.length >= n) break
      const k = `${cx + i},${cy + j}`
      if (taken.has(k)) continue
      taken.add(k)
      const p: Pt = [(cx + i) * CELL, (cy + j) * CELL]
      own.push(p)
      spread[d] = Math.max(spread[d], Math.hypot(p[0] - pos[d][0], p[1] - pos[d][1]))
    }
    cells.set(d, own)
  }
  return (lattice = { key, cells, spread })
}

/** 先把点摆好，马上能画。人流流水晚一两秒到，那之前先当作一走出场馆就上了车 */
export function gather(v: View, pos: Pt[]): Crowd {
  const unit = unitOf(v.totals.demand)
  const need = split(v.demand, unit),
    lost = split(v.stranded, unit, need),
    bus = split(
      v.bus,
      unit,
      need.map((n, d) => n - lost[d]),
    )
  const at = homes(pos, need, `${v.scenario.service}|${unit}|${need.join()}`),
    bins = v.strandedGrid.length / v.demand.length
  const all = v.exitCum[v.exitCum.length - 1] || 1,
    exit = (q: number) => {
      const i = v.exitCum.findIndex((x) => x >= q * all)
      return v.t0 + (i < 0 ? v.exitCum.length - 1 : i)
    }
  const dots: Dot[] = []
  for (let d = 0; d < need.length; d++) {
    const cells = at.cells.get(d) ?? [],
      n = need[d],
      r = rand(d * 104729 + 3),
      order = cells.map((c) => [r(), c] as const).sort((a, b) => a[0] - b[0])
    for (let i = 0; i < n && i < order.length; i++) {
      // 走得早的走成了，走得晚的赶不上
      const k = i - (n - lost[d])
      let cut = Infinity
      if (k >= 0) {
        const want = ((k + 0.5) / lost[d]) * v.strandedGrid[d * bins + bins - 1]
        let b = 0
        while (b < bins - 1 && v.strandedGrid[d * bins + b] < want) b++
        const lo = b ? v.strandedGrid[d * bins + b - 1] : 0,
          hi = v.strandedGrid[d * bins + b]
        cut = v.t0 + (b - 1 + (hi > lo ? (want - lo) / (hi - lo) : 1)) * v.gridStep
      }
      dots.push({
        d,
        home: order[i][1],
        lag: r() * 4 - 1.5,
        lost: cut,
        bus: k < 0 && i >= n - lost[d] - bus[d],
        go: exit((i + r()) / n),
        seat: 0,
        tone: r() < 0.22 ? 0 : r() < 0.6 ? 1 : 2,
      })
    }
  }
  // 座位从里往外排：走不掉的坐最里圈，先走的坐最外圈
  const seats = [...dots].sort(
    (a, b) => (a.lost < Infinity ? a.lost : 1e6 - a.go) - (b.lost < Infinity ? b.lost : 1e6 - b.go),
  )
  seats.forEach((x, i) => (x.seat = i))
  // 坐接驳车的，照发车时刻走
  const riders = dots.filter((x) => x.bus).sort((a, b) => a.go - b.go),
    runs = [...(v.shuttle?.runs ?? [])].sort((a, b) => a.dep - b.dep)
  let k = 0,
    left = 0
  for (const r of runs)
    for (left += r.riders; k < riders.length && left >= unit / 2; left -= unit) riders[k++].go = r.dep
  return { unit, dots, spread: at.spread }
}

/** 流水到了以后，照它改每个点离开场馆站的时刻：到几点为止走了多少人，看台上就空掉多少座位 */
export function depart(c: Crowd, f: Flow) {
  const T = f.gates[0]?.gone.length ?? 0,
    gone = Float32Array.from({ length: T }, (_, i) => f.gates.reduce((a, g) => a + g.gone[i], 0)),
    all = gone[T - 1] ?? 0,
    xs = c.dots.filter((x) => x.lost === Infinity && !x.bus).sort((a, b) => a.go - b.go)
  let i = 0
  xs.forEach((x, k) => {
    const n = ((k + 0.5) / xs.length) * all
    while (i < T - 1 && gone[i] < n) i++
    x.go = f.t0 + i
  })
}
/** 一趟车上的 n 个人画几个点。零头按车次错开，几百趟加起来还是那么多人 */
export const dotsOf = (n: number, unit: number, trip: number): number =>
  Math.floor(n / unit + ((trip * 0.6180339887) % 1))
/** 此刻在哪些站换车、各有多少人 */
export function changingAt(f: Flow, t: number): Map<number, number> {
  const out = new Map<number, number>(),
    x = f.change
  for (let i = 0; i < x.length && x[i + 2] <= t; i += 5)
    if (t < x[i + 3]) out.set(x[i], (out.get(x[i]) ?? 0) + x[i + 4])
  return out
}
