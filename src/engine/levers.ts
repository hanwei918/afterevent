/** 三种对策：地铁加开与延时、接驳车、提前散场 */
import type { Network, Trip } from './network.ts'
import { NEVER, makeWorkspace, scanFrom } from './scan.ts'
import type { CrowdResult } from './crowd.ts'
import { distKm, type FootLink } from './plans.ts'

// ───────────── 地铁延时 ─────────────

export interface Extension {
  line: number
  /** 末班之后再多运行多少分钟 */
  minutes: number
  /** 延时期间的发车间隔 */
  headway: number
  /** 只延一个方向时写明 */
  dir?: number
  /** 公告的说法：某一站的末班延到几点。写了它就不看 minutes */
  until?: number
  station?: number
}

/** 找出某线某方向里最晚的一班「大交路」：停站数不少于该方向最长交路的 80% */
export function lastFullTrip(trips: Trip[], line: number, dir: number): Trip | null {
  const list = trips.filter((t) => t.line === line && t.dir === dir && !t.extra)
  if (!list.length) return null
  // 环线一趟车能转几圈：取收车最晚的那趟，只留最后一圈
  const laps = list.filter((t) => new Set(t.stops).size < t.stops.length - 1)
  if (laps.length) {
    const t = laps.sort((a, b) => b.arr[b.arr.length - 1] - a.arr[a.arr.length - 1])[0]
    const k = Math.max(0, t.stops.lastIndexOf(t.stops[t.stops.length - 1], t.stops.length - 2))
    return { ...t, stops: t.stops.slice(k), arr: t.arr.slice(k), dep: t.dep.slice(k) }
  }
  const late = list.filter((t) => t.dep[0] >= 21 * 60)
  const pool = late.length ? late : list
  const longest = Math.max(...pool.map((t) => new Set(t.stops).size))
  return pool.filter((t) => new Set(t.stops).size >= longest * 0.8).sort((a, b) => b.dep[0] - a.dep[0])[0]
}

/** 把末班车按原速原站再开几趟。
 *  一条线晚上常有长短两种交路，各站的末班不是同一趟车：凡是「至少是某一站末班」的车都顺延，
 *  并去掉它成为末班之前的那一截，免得凭空多出运力。 */
export function extendTrips(trips: Trip[], nDirs: (line: number) => number, exts: Extension[]): Trip[] {
  const add: Trip[] = []
  for (const line of new Set(exts.map((e) => e.line)))
    for (let d = 0; d < nDirs(line); d++) {
      const mine = exts.filter((e) => e.line === line && (e.dir == null || e.dir === d))
      if (!mine.length) continue
      const last = new Map<number, { t: Trip; k: number }>()
      for (const t of trips)
        if (t.line === line && t.dir === d && !t.extra)
          for (let k = 0; k + 1 < t.stops.length; k++) {
            const b = last.get(t.stops[k])
            if (!b || t.dep[k] > b.t.dep[b.k]) last.set(t.stops[k], { t, k })
          }
      const from = new Map<Trip, number>()
      for (const { t, k } of last.values()) from.set(t, Math.min(from.get(t) ?? Infinity, k))
      for (const [t, k] of from) {
        // 同一条线又有公告又有手动延时的，取更晚的那个，不重复加车
        const at = (e: Extension) => {
          const b = last.get(e.station!)
          return b ? b.t.dep[b.k] : Infinity
        }
        const minutes = Math.max(...mine.map((e) => (e.until == null ? e.minutes : e.until - at(e))))
        const step = Math.min(...mine.map((e) => e.headway)),
          shifts: number[] = []
        for (let m = step; m <= minutes; m += step) shifts.push(m)
        // 公告说延到几点，最后一趟就在几点
        if (minutes - (shifts[shifts.length - 1] ?? 0) >= step / 2) shifts.push(minutes)
        else if (shifts.length && mine.some((e) => e.until != null)) shifts[shifts.length - 1] = minutes
        for (const m of shifts)
          add.push({
            ...t,
            extra: true,
            route: '延时加开',
            stops: t.stops.slice(k),
            arr: t.arr.slice(k).map((x) => x + m),
            dep: t.dep.slice(k).map((x) => x + m),
          })
      }
    }
  return [...trips, ...add]
}

/** 活动运行图：散场那段时间，某条线在这一站把车排得更密。
 *  加的车插在两班图定车中间，走法照后一班、只早不晚，所以哪一站的末班都不会变；前后至少隔 2 分钟 */
export interface Dense {
  station: number
  line: number
  dir: number
  from: number
  to: number
  /** 公告的间隔，分钟；写了它就不看 count */
  headway?: number
  /** 没有公布间隔的，按这一段时间共加几列；每次插在当时最空的那一段 */
  count?: number
  /** 我们另外加开的空车：从这一站始发，不算活动运行图 */
  special?: boolean
}
export const MIN_GAP = 2

export function thicken(trips: Trip[], list: Dense[]): Trip[] {
  const add: Trip[] = []
  for (const s of list) {
    // 这个方向在这一站的每一次发车；环线一趟车会经过好几次
    const calls: { t: Trip; k: number; at: number }[] = []
    for (const t of trips)
      if (t.line === s.line && t.dir === s.dir)
        t.stops.forEach((x, k) => {
          if (x === s.station && k + 1 < t.stops.length) calls.push({ t, k, at: t.dep[k] })
        })
    calls.sort((a, b) => a.at - b.at)
    const gaps = calls
      .slice(1)
      .map((b, i) => ({ from: calls[i].at, to: b.at, b, n: 0 }))
      .filter((g) => g.to - g.from >= MIN_GAP * 2 && g.to > s.from && g.from < s.to)
    const room = (g: (typeof gaps)[number]) => (g.to - g.from) / (g.n + 2) >= MIN_GAP
    if (s.headway)
      for (const g of gaps) while ((g.to - g.from) / (g.n + 1) > s.headway * 1.2 && room(g)) g.n++
    else
      for (let i = 0; i < (s.count ?? 0); i++) {
        // 每次都插在当时最空的那一段
        const g = gaps.filter(room).sort((a, b) => (b.to - b.from) / (b.n + 1) - (a.to - a.from) / (a.n + 1))[0]
        if (!g) break
        g.n++
      }
    for (const g of gaps)
      for (let i = 1; i <= g.n; i++) {
        const at = Math.round(g.from + (i * (g.to - g.from)) / (g.n + 1))
        if (at < s.from || at > s.to) continue
        const { t, k } = g.b,
          back = g.to - at
        // 环线一趟车要转好几圈：加开的只从这一站跑一圈，前面后面几圈都不能跟着多出车来
        const again = t.stops.indexOf(s.station, k + 1),
          lap = again >= 0 || t.stops.indexOf(s.station) < k,
          a = s.special || lap ? k : 0,
          b = again < 0 ? t.stops.length : again + 1
        add.push({
          ...t,
          extra: true,
          empty: true,
          rush: !s.special,
          route: s.special ? '加开临客' : '活动加开',
          stops: t.stops.slice(a, b),
          arr: t.arr.slice(a, b).map((x) => x - back),
          dep: t.dep.slice(a, b).map((x) => x - back),
        })
      }
  }
  return add.length ? [...trips, ...add] : trips
}

// ───────────── 接驳车 ─────────────

export interface ShuttleParams {
  buses: number
  seats: number
  /** 最多开几个方向 */
  maxStops: number
  /** 出口到接驳候车点的步行分钟 */
  walk: number
  /** 到站上下客和调头 */
  turnaround: number
  /** 最晚发车时刻 */
  until: number
  /** 下车后愿意再走、骑车或打车的最远直线距离 */
  lastMileKm: number
  /** 人不满时最多等几分钟 */
  maxHold: number
  /** 乘客最多肯等几分钟，等不到就走 */
  patience: number
  /** 首班车不早于几点；没写就不限 */
  notBefore?: number
  /** 一个方向一晚送不到这么多人就不派车；没写就不限 */
  minWay?: number
}
export const SHUTTLE_DEFAULT: ShuttleParams = {
  buses: 20,
  seats: 45,
  maxStops: 4,
  walk: 8,
  turnaround: 8,
  until: 25 * 60,
  lastMileKm: 3,
  maxHold: 10,
  patience: 45,
}

export interface ShuttleRun {
  bus: number
  stop: number
  dep: number
  arr: number
  riders: number
  byDest: [number, number][]
  onward: number
}
export interface ShuttleStopPlan {
  stop: number
  driveMin: number
  runs: number
  riders: number
  /** 下车后转乘末班地铁的人 */
  onward: number
  first: number
  last: number
  /** 主要去哪些片区 */
  dests: [number, number][]
}
export interface ShuttlePlan {
  runs: ShuttleRun[]
  stops: ShuttleStopPlan[]
  riders: number
  /** 交还给散场仿真：这些人不进地铁站 */
  divert: Map<number, Float64Array>
}

export interface ShuttleInput {
  net: Network
  foot: FootLink[]
  crowd: CrowdResult
  /** 场馆到每个站的夜间行车分钟，不可达填 NEVER */
  drive: ArrayLike<number>
  /** 场馆周边步行可达的地铁站，不作为接驳终点 */
  exclude: number[]
  /** 去处已经定死：只开往这几个站，不再重新挑 */
  only?: number[]
  params: ShuttleParams
}

/** 下车到走进站台几分钟 */
export const ALIGHT = 4
/** 接末班车要多留几分钟，路上堵一点也还赶得上 */
export const CUSHION = 5
type Cover = (h: number, at: number) => Uint8Array
/** 只跟线网和最后几公里有关，试不同车数时接着用 */
const covers = new WeakMap<Network, { foot: FootLink[]; km: number; cover: Cover }>()
/** 到了某个站、某一时刻之后，还能去哪些片区。带缓存，按 5 分钟取整（往晚取，不虚报） */
function makeCover(input: ShuttleInput): Cover {
  const { net, foot, params } = input,
    old = covers.get(net)
  if (old && old.foot === foot && old.km === params.lastMileKm) return old.cover
  const ws = makeWorkspace(net)
  const cache = new Map<number, Uint8Array>()
  const near: number[][] = []
  const st = net.pack.stations
  const nearOf = (h: number) =>
    (near[h] ??= st
      .map((_, d) => d)
      .filter(
        (d) =>
          d === h ||
          (st[h].x != null && st[d].x != null && distKm(st[h].x!, st[h].y!, st[d].x!, st[d].y!) <= params.lastMileKm),
      ))
  /** 1 = 下车步行、骑车或短途打车；2 = 转末班地铁 */
  const cover = (h: number, at: number): Uint8Array => {
    const t = Math.ceil(at / 5) * 5
    const key = h * 4096 + t
    const hit = cache.get(key)
    if (hit) return hit
    const out = new Uint8Array(net.nStations)
    const r = scanFrom(net, [{ station: h, at: t + ALIGHT + CUSHION }], ws)
    for (const f of foot) if (r.arrive[f.from] < NEVER) out[f.to] = 2
    for (let d = 0; d < net.nStations; d++) if (r.arrive[d] < NEVER) out[d] = 2
    for (const d of nearOf(h)) out[d] = 1
    cache.set(key, out)
    return out
  }
  covers.set(net, { foot, km: params.lastMileKm, cover })
  return cover
}

export function planShuttles(input: ShuttleInput): ShuttlePlan {
  const { net, crowd, drive, params } = input
  const nS = net.nStations
  const cover = makeCover(input)
  const ex = new Set(input.exclude)
  const pool = [...crowd.strandedByExit]
    .map(([x, m]) => ({ at: x + params.walk, exit: x, m }))
    .sort((a, b) => a.at - b.at)
  const empty: ShuttlePlan = { runs: [], stops: [], riders: 0, divert: new Map() }
  if (!pool.length || params.buses <= 0) return empty

  const run = (allowed: number[]) =>
    dispatch(
      input,
      pool,
      [...allowed].sort((a, b) => a - b),
      cover,
    )
  if (input.only) return run(input.only.filter((h) => !ex.has(h) && drive[h] < NEVER))
  const cands = Array.from({ length: nS }, (_, h) => h).filter((h) => !ex.has(h) && drive[h] < NEVER)
  // 先按「每分钟周转能送多少人」粗筛，免得逐个细算
  const total = new Float64Array(nS)
  for (const p of pool) for (let d = 0; d < nS; d++) total[d] += p.m[d]
  const mid = pool[Math.floor(pool.length / 2)].at
  const rough = cands.map((h) => {
    const c = cover(h, mid + drive[h])
    let n = 0
    for (let d = 0; d < nS; d++) if (c[d]) n += total[d]
    return { h, n, s: Math.min(n, params.buses * params.seats) / (2 * drive[h] + params.turnaround) }
  })
  // 差不到一人就算一样多，再按站号排：不同浏览器的浮点零头不一样，免得同一场排出两套车
  const bySpeed = [...rough].sort((a, b) => Math.round((b.s - a.s) * 1000) || a.h - b.h),
    byLoad = [...rough].sort((a, b) => Math.round(b.n - a.n) || a.h - b.h)
  const keep = new Set([...bySpeed.slice(0, 45), ...byLoad.slice(0, 25)].map((x) => x.h))

  let stops = [...keep]
  let best = run(stops)
  if (params.maxStops > 0 && best.stops.length > params.maxStops) {
    // 另一条路：从零开始，每次加一个最能多送人的方向。车多、方向少时这样更好
    const short = [
      ...new Set([...best.stops.map((s) => s.stop).slice(0, 10), ...byLoad.slice(0, 6).map((x) => x.h)]),
    ].sort((a, b) => a - b)
    let grown = empty
    for (let k = 0; k < params.maxStops; k++) {
      const had = grown.stops.map((s) => s.stop)
      let next: ShuttlePlan | null = null
      for (const h of short) {
        if (had.includes(h)) continue
        const p = run([...had, h])
        if (!next || p.riders > next.riders + 1) next = p
      }
      if (!next || next.riders <= grown.riders + 1) break
      grown = next
    }
    // 逐步砍掉运得最少的方向，直到现场管得过来
    for (let guard = 0; guard < 60 && best.stops.length > params.maxStops; guard++) {
      const ranked = best.stops
      const next = Math.max(params.maxStops, Math.floor(ranked.length * 0.7))
      stops = ranked.slice(0, next).map((s) => s.stop)
      best = run(stops)
    }
    // 一样多时，选方向少的那套，现场更好安排
    if (grown.riders > best.riders + 1 || (grown.riders > best.riders - 1 && grown.stops.length < best.stops.length))
      best = grown
  }
  // 人太少的方向不派：从最少的那个去起，去一个重排一遍，它的人能并到别的方向就并过去
  while (best.stops.length && best.stops[best.stops.length - 1].riders < (params.minWay ?? 0))
    best = run(best.stops.slice(0, -1).map((s) => s.stop))
  return best
}

function dispatch(
  input: ShuttleInput,
  pool: { at: number; exit: number; m: Float64Array }[],
  allowed: number[],
  cover: Cover,
): ShuttlePlan {
  const { net, drive, params } = input
  const nS = net.nStations
  const { seats, turnaround, until, maxHold, patience } = params
  /** 每个目的地的候车队伍，按出场先后 */
  const lines: { exit: number; at: number; n: number }[][] = Array.from({ length: nS }, () => [])
  const wait = new Float64Array(nS)
  const free = Array.from({ length: params.buses }, () => 0)
  const runs: ShuttleRun[] = []
  const divert = new Map<number, Float64Array>()
  let pi = 0
  for (let t = Math.max(pool[0].at, Math.ceil(params.notBefore ?? 0)); t <= until; t++) {
    while (pi < pool.length && pool[pi].at <= t) {
      const p = pool[pi++]
      for (let d = 0; d < nS; d++)
        if (p.m[d] > 1e-9) {
          lines[d].push({ exit: p.exit, at: p.at, n: p.m[d] })
          wait[d] += p.m[d]
        }
    }
    // 等太久的人不等了，回到「赶不上」里
    for (let d = 0; d < nS; d++)
      while (lines[d].length && t - lines[d][0].at > patience) {
        wait[d] -= lines[d].shift()!.n
        if (!lines[d].length) wait[d] = 0
      }
    for (;;) {
      const bus = free.findIndex((x) => x <= t)
      if (bus < 0) break
      let bh = -1,
        bs = 0,
        bn = 0
      for (const h of allowed) {
        const c = cover(h, t + drive[h])
        let n = 0,
          old = t
        for (let d = 0; d < nS; d++)
          if (c[d] && wait[d] > 1e-9) {
            n += wait[d]
            if (lines[d][0].at < old) old = lines[d][0].at
          }
        if (n < 1) continue
        // 坐不满就先等，除非最早到的人已经等够久，或后面不再有人来
        if (n < seats * 0.9 && t - old < maxHold && pi < pool.length) continue
        // 后面还有人来，就至少坐满半车再发；人都走完了，8 个人也送
        if (n < (pi < pool.length ? seats / 2 : 8)) continue
        const load = Math.min(seats, n)
        const s = load / (2 * drive[h] + turnaround)
        if (s > bs + 1e-6) {
          bs = s
          bh = h
          bn = n
        }
      }
      if (bh < 0) break
      const c = cover(bh, t + drive[bh])
      const f = Math.min(1, seats / bn)
      const byDest: [number, number][] = []
      let riders = 0,
        onward = 0
      for (let d = 0; d < nS; d++) {
        if (!c[d] || wait[d] <= 1e-9) continue
        let take = wait[d] * f
        byDest.push([d, take])
        riders += take
        wait[d] -= take
        if (c[d] === 2) onward += take
        while (take > 1e-9 && lines[d].length) {
          const q = lines[d][0]
          const k = Math.min(take, q.n)
          let m = divert.get(q.exit)
          if (!m) divert.set(q.exit, (m = new Float64Array(nS)))
          m[d] += k
          q.n -= k
          take -= k
          if (q.n <= 1e-9) lines[d].shift()
        }
        // 浮点零头：队伍空了就当没人，免得下一轮去读空队伍
        if (wait[d] <= 1e-9 || !lines[d].length) {
          wait[d] = 0
          lines[d] = []
        }
      }
      runs.push({ bus, stop: bh, dep: t, arr: t + drive[bh], riders, byDest, onward })
      free[bus] = t + 2 * drive[bh] + turnaround
    }
  }
  const by = new Map<number, ShuttleRun[]>()
  for (const r of runs) {
    if (!by.has(r.stop)) by.set(r.stop, [])
    by.get(r.stop)!.push(r)
  }
  const stops = [...by]
    .map(([stop, rs]) => {
      const dm = new Map<number, number>()
      for (const r of rs) for (const [d, n] of r.byDest) dm.set(d, (dm.get(d) ?? 0) + n)
      return {
        stop,
        driveMin: drive[stop],
        runs: rs.length,
        riders: rs.reduce((a, r) => a + r.riders, 0),
        onward: rs.reduce((a, r) => a + r.onward, 0),
        first: Math.min(...rs.map((r) => r.dep)),
        last: Math.max(...rs.map((r) => r.dep)),
        dests: [...dm].sort((a, b) => b[1] - a[1]),
      }
    })
    .sort((a, b) => Math.round(b.riders - a.riders) || a.stop - b.stop)
  return { runs, stops, riders: runs.reduce((a, r) => a + r.riders, 0), divert }
}

/** 没有高德行车时间时的粗估：绕出场馆周边和进下客点算 10 分钟，再按直线距离 × 1.35，市区 30、快速路 55 公里每小时。
 *  近处故意不往短里估：场馆门口的路散场时最慢，估短了接驳车的效果会偏乐观 */
export function estimateDrive(net: Network, x: number, y: number): Float64Array {
  return Float64Array.from(net.pack.stations, (s) => {
    if (s.x == null) return NEVER
    const km = distKm(x, y, s.x, s.y!) * 1.35
    return Math.round(10 + (Math.min(km, 6) / 30) * 60 + (Math.max(0, km - 6) / 55) * 60)
  })
}
