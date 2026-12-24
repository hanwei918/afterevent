/** 场馆近景里的人：一个点约 unit 人，此刻坐在看台上、走在路上、排在站口，还是没走成。
 *  每分钟有多少人在哪里，全部来自人流流水（flow.ts），点数和它对得上；坐哪个座位、贴着路的哪一侧走是示意。
 *  坐标是以场馆为原点的米，x 向东，y 向南 */
import type { Network } from '../../engine/network.ts'
import type { Flow } from '../analysis/flow.ts'
import type { View } from '../state/view.ts'
import type { Pt } from './geo.ts'
import { KM, rand } from './people.ts'

/** 一米在世界坐标里多长 */
export const M = KM / 1000
/** 两个假设，用来把排队的人数换成队伍的长度：每平方米站 2.5 人，排队的通道宽 10 米。所以 25 个人排出一米 */
export const CROWDED = 2.5
export const LANE = 10
const PER_METER = CROWDED * LANE

// ───────── 看台 ─────────
/** 场馆外沿：一圈超椭圆。a、b 是半长，a 那一轴从正东往南转 rot 度，p 越大越方。
 *  照 OpenStreetMap 的轮廓拟合，差 2 米上下，国家体育馆差 7 米。
 *  top 是最高一排离地几米，roof 是屋顶，鸟巢的屋顶是公布的 69 米，其余按体量估。
 *  bowl 是看台的里沿和外沿：沿 a、沿 b 各占外沿的几成。鸟巢和工体照街区里那两个碗，三个小馆是估的 */
export interface Hall {
  a: number
  b: number
  p: number
  rot: number
  top: number
  roof: number
  bowl: [inA: number, inB: number, outA: number, outB: number]
}
const ROOM: Hall['bowl'] = [0.44, 0.44, 0.93, 0.93]
const HALLS: Record<string, Hall> = {
  birdnest: { a: 165, b: 152, p: 2, rot: 88, top: 46, roof: 69, bowl: [0.53, 0.3, 0.86, 0.8] },
  gongti: { a: 105, b: 139, p: 2, rot: 0, top: 27, roof: 42, bowl: [0.44, 0.49, 0.8, 0.83] },
  wukesong: { a: 66, b: 69, p: 10, rot: 0, top: 24, roof: 34, bowl: ROOM },
  shoudu: { a: 57, b: 64, p: 10, rot: 96, top: 20, roof: 28, bowl: ROOM },
  guoti: { a: 66, b: 124, p: 6, rot: 178, top: 24, roof: 43, bowl: ROOM },
}
export const hallOf = (venue: string): Hall =>
  HALLS[venue] ?? { a: 100, b: 100, p: 2, rot: 0, top: 24, roof: 30, bowl: ROOM }
/** 外沿是照真轮廓来的，还是随手画的一个圆 */
export const walled = (venue: string): boolean => venue in HALLS
/** 正东起往南 at 弧度的方向上，外沿离中心几米。inA、inB 是只看里面一圈时，沿两轴各缩到几成 */
export function rim(h: Hall, at: number, inA = 1, inB = inA): number {
  const a = at - (h.rot * Math.PI) / 180
  return (Math.abs(Math.cos(a) / h.a / inA) ** h.p + Math.abs(Math.sin(a) / h.b / inB) ** h.p) ** (-1 / h.p)
}

/** n 个座位，从里圈往外排，三个数一组：东、南、离地。人多就坐得密，人少就稀，看台总是坐满那么大一圈 */
export function stand(h: Hall, n: number): Float32Array {
  const N = 360,
    [ia, ib, oa, ob] = h.bowl,
    deep = ((oa - ia) * h.a + (ob - ib) * h.b) / 2,
    aisles = h.a > 90 ? 24 : 16,
    ring = new Float64Array(N * 3 + 3)
  const rows = (gap: number): [row: number, x: number, y: number, up: number][] => {
    const out: [number, number, number, number][] = []
    for (let k = 0; ; k++) {
      // 上下两层看台之间空一条横走道
      const u = 1 - (k * gap + (k * gap > deep * 0.45 ? 1.6 * gap : 0)) / deep
      if (u < 0) return out
      const fa = ia + (oa - ia) * u,
        fb = ib + (ob - ib) * u,
        up = h.top * (0.05 + 0.95 * u ** 1.25)
      // 一圈按走过的长度匀着放，方的场馆四条直边才不会稀
      for (let i = 0; i <= N; i++) {
        const at = (i / N) * 2 * Math.PI,
          r = rim(h, at, fa, fb),
          j = i * 3
        ring[j] = r * Math.cos(at)
        ring[j + 1] = r * Math.sin(at)
        ring[j + 2] = i ? ring[j - 1] + Math.hypot(ring[j] - ring[j - 3], ring[j + 1] - ring[j - 2]) : 0
      }
      const len = ring[N * 3 + 2],
        m = Math.floor(len / gap)
      for (let q = 0, i = 0; q < m; q++) {
        const s = (q + 0.5) / m
        if (Math.abs(((s * aisles) % 1) - 0.5) * (len / aisles) < 0.8 * gap) continue
        while (ring[i * 3 + 5] < s * len) i++
        const j = i * 3,
          v = (s * len - ring[j + 2]) / (ring[j + 5] - ring[j + 2] || 1)
        out.push([k, ring[j] + (ring[j + 3] - ring[j]) * v, ring[j + 1] + (ring[j + 4] - ring[j + 1]) * v, up])
      }
    }
  }
  let lo = 0.2,
    hi = deep
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2
    if (rows(mid).length >= n) lo = mid
    else hi = mid
  }
  // 空座散在各排，同一排里谁先走也打散，看台才是一片片稀下去，不是一圈圈擦掉
  const all = rows(lo),
    r = rand(n + 7),
    out = new Float32Array(n * 3)
  Array.from({ length: n }, (_, i) => all[Math.floor((i * all.length) / n)])
    .map((s) => [s[0] + r() * 2.6, s] as const)
    .sort((a, b) => b[0] - a[0])
    .forEach(([, s], i) => out.set(s.slice(1), i * 3))
  return out
}

// ───────── 路 ─────────
/** 从外墙到站口的路，每两米记一个点和朝一侧的法向 */
export interface Way {
  /** 全长几米 */
  len: number
  x: Float32Array
  y: Float32Array
  nx: Float32Array
  ny: Float32Array
}
const STEP = 2
const inside = (h: Hall, p: Pt) => Math.hypot(...p) < rim(h, Math.atan2(p[1], p[0]))
/** 切掉在场馆里面的那一截 */
export function leaving(h: Hall, pts: Pt[]): Pt[] {
  let i = pts.length - 1
  while (i >= 0 && !inside(h, pts[i])) i--
  if (i < 0 || i === pts.length - 1) return pts
  let a = pts[i],
    b = pts[i + 1]
  for (let k = 0; k < 20; k++) {
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    if (inside(h, m)) a = m
    else b = m
  }
  return [b, ...pts.slice(i + 1)]
}
/** 没有真实的走法时，照北京横平竖直的街走：先走短的那一边，再沿长的那一边 */
export const corner = (to: Pt): Pt[] => [[0, 0], Math.abs(to[0]) < Math.abs(to[1]) ? [to[0], 0] : [0, to[1]], to]
/** 真实的走法里有上天桥、绕花坛打的转，抹成弧线就是一圈圈的弹簧：先抽稀，再把绕回原地的那一截剪掉。
 *  剪完还是转来转去的，返回 null，照街道另猜一条。只管画法，走几分钟不动 */
export function tidy(pts: Pt[]): Pt[] | null {
  const apart = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]),
    thin: Pt[] = []
  // 每 15 米取一个点，长的直线中间也补上，才看得出哪儿绕回来了
  for (const p of pts) {
    const q = thin[thin.length - 1]
    if (!q) {
      thin.push(p)
      continue
    }
    const d = apart(p, q),
      n = Math.floor(d / 15)
    for (let k = 1; k <= n; k++) thin.push([q[0] + ((p[0] - q[0]) * k * 15) / d, q[1] + ((p[1] - q[1]) * k * 15) / d])
  }
  const end = pts[pts.length - 1]
  if (apart(thin[thin.length - 1], end) > 1) thin.push(end)
  else thin[thin.length - 1] = end
  const out: Pt[] = []
  for (let i = 0; i < thin.length; i++) {
    out.push(thin[i])
    // 后面隔了 60 米以上又回到 25 米以内的，最远的那一个直接接上
    for (let j = thin.length - 1; j > i + 4; j--)
      if (apart(thin[i], thin[j]) < 25) {
        i = j - 1
        break
      }
  }
  let turn = 0
  for (let i = 2; i < out.length; i++) {
    const a = Math.atan2(out[i - 1][1] - out[i - 2][1], out[i - 1][0] - out[i - 2][0]),
      b = Math.atan2(out[i][1] - out[i - 1][1], out[i][0] - out[i - 1][0])
    turn += Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
  }
  return turn > 4 * Math.PI ? null : out
}
export function wayOf(pts: Pt[]): Way {
  const walk = (ps: Pt[]) => {
    const cum = [0]
    for (let i = 1; i < ps.length; i++)
      cum.push(cum[i - 1] + Math.hypot(ps[i][0] - ps[i - 1][0], ps[i][1] - ps[i - 1][1]))
    const len = cum[cum.length - 1],
      n = Math.max(1, Math.round(len / STEP)),
      out: Pt[] = []
    for (let k = 0, i = 1; k <= n; k++) {
      const d = (k / n) * len
      while (i < ps.length - 1 && cum[i] < d) i++
      const u = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)
      out.push([ps[i - 1][0] + (ps[i][0] - ps[i - 1][0]) * u, ps[i - 1][1] + (ps[i][1] - ps[i - 1][1]) * u])
    }
    return { out, len }
  }
  // 人流拐弯走的是弧线，不是直角：一百来米内的小折都抹顺
  let { out } = walk(pts)
  for (let k = 0; k < 60; k++)
    out = out.map((p, i) =>
      i && i < out.length - 1
        ? [(out[i - 1][0] + 2 * p[0] + out[i + 1][0]) / 4, (out[i - 1][1] + 2 * p[1] + out[i + 1][1]) / 4]
        : p,
    )
  const even = walk(out),
    n = even.out.length,
    w: Way = {
      // 站口就贴着场馆时，路也不能是零：下面都要拿它去除
      len: Math.max(1, even.len),
      x: new Float32Array(n),
      y: new Float32Array(n),
      nx: new Float32Array(n),
      ny: new Float32Array(n),
    }
  even.out.forEach(([x, y], i) => {
    const a = even.out[Math.max(0, i - 2)],
      b = even.out[Math.min(n - 1, i + 2)],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    w.x[i] = x
    w.y[i] = y
    w.nx[i] = -(b[1] - a[1]) / l
    w.ny[i] = (b[0] - a[0]) / l
  })
  return w
}
/** 离外墙 d 米、偏向一侧 side 米的地方 */
export function onWay(w: Way, d: number, side: number): Pt {
  const n = w.x.length - 1,
    f = Math.min(1, Math.max(0, d / w.len)) * n,
    i = Math.min(n - 1, Math.floor(f)),
    u = f - i,
    j = i + 1
  return [
    w.x[i] + (w.x[j] - w.x[i]) * u + (w.nx[i] + (w.nx[j] - w.nx[i]) * u) * side,
    w.y[i] + (w.y[j] - w.y[i]) * u + (w.ny[i] + (w.ny[j] - w.ny[i]) * u) * side,
  ]
}

// ───────── 人 ─────────
/** 一个站口，或者接驳车上客的地方 */
export interface Door {
  /** 站号；接驳车是 -1 */
  station: number
  way: Way
  /** 走过去几分钟 */
  walk: number
  /** 逐分钟累计，单位人：走出场馆的、进了站口的（接驳车是上了车的）、没走成的 */
  out: Float32Array
  in: Float32Array
  lost: Float32Array
  /** 每个点几点走出场馆、几点进站、几点知道走不成（没有就是 Infinity）和它在没走成的里排第几 */
  leave: Float32Array
  enter: Float32Array
  lostAt: Float32Array
  lostNo: Int32Array
  /** 走到的时候，队尾离站口几米 */
  tail: Float32Array
  /** 队伍横着站几列；路不够长时通道加宽几倍 */
  cols: number
  wide: number
}
export interface Scene {
  unit: number
  t0: number
  hall: Hall
  doors: Door[]
  /** 走出来时已经没车、哪个站也没去的人：每个点是几点的事。画在看台里 */
  stay: Float32Array
  n: number
  seats: Float32Array
  /** 每个点是哪个口的第几个；没去车站的是 -1 */
  door: Int8Array
  no: Int32Array
  /** 每个点固定的两份偏差，-0.5 到 0.5：站着走着才像人 */
  off: Float32Array
}

/** 逐分钟累计的一条线，n 个人那一刻是几点。两分钟之间按直线算；到不了是 Infinity */
export function whenAt(cum: Float32Array, t0: number, n: number): number {
  if (!(cum[cum.length - 1] >= n)) return Infinity
  let lo = 0,
    hi = cum.length - 1
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (cum[m] >= n) hi = m
    else lo = m + 1
  }
  if (!lo) return t0
  const a = cum[lo - 1]
  return t0 + lo - 1 + (n - a) / (cum[lo] - a || 1)
}
/** 反过来：几点的时候累计了多少 */
export function valueOf(cum: Float32Array, x: number): number {
  const f = Math.min(cum.length - 1, Math.max(0, x)),
    i = Math.floor(f),
    j = Math.min(cum.length - 1, i + 1)
  return cum[i] + (cum[j] - cum[i]) * (f - i)
}

function doorOf(
  station: number,
  way: Way,
  walk: number,
  unit: number,
  t0: number,
  out: Float32Array,
  into: Float32Array,
  lost: Float32Array,
): Door {
  const T = out.length,
    n = Math.round(out[T - 1] / unit)
  // 没走成的人在站口的一头，还在排的接在后面，加起来就是队伍
  let most = 0
  for (let i = 0; i < T; i++) most = Math.max(most, valueOf(out, i - walk) - into[i] + lost[i])
  const wide = Math.max(1, most / PER_METER / (0.85 * way.len)),
    cols = Math.max(3, Math.round((LANE * wide) / Math.sqrt(unit / CROWDED))),
    d: Door = {
      station,
      way,
      walk,
      out,
      in: into,
      lost,
      leave: new Float32Array(n),
      enter: new Float32Array(n),
      lostAt: new Float32Array(n).fill(Infinity),
      lostNo: new Int32Array(n),
      tail: new Float32Array(n),
      cols,
      wide,
    }
  for (let j = 0; j < n; j++) {
    const p = (j + 0.5) * unit
    d.leave[j] = whenAt(out, t0, Math.min(p, out[T - 1]))
    d.enter[j] = Math.max(d.leave[j] + walk, whenAt(into, t0, p))
    const at = d.leave[j] + walk - t0
    d.tail[j] = slot(d, j, unit, valueOf(into, at), valueOf(lost, at))
  }
  // 谁没走成：每次都是刚进站不久的那几个，更早进去的先上了车
  const taken = new Uint8Array(n)
  let k = 0
  for (let m = 0; (m + 0.5) * unit <= lost[T - 1]; m++) {
    const t = whenAt(lost, t0, (m + 0.5) * unit)
    while (k < n && d.enter[k] <= t) k++
    let j = k - 1
    while (j >= 0 && taken[j]) j--
    if (j < 0) for (j = k; j < n && taken[j]; j++);
    if (j >= n) break
    taken[j] = 1
    d.lostAt[j] = t
    d.lostNo[j] = m
  }
  return d
}
/** 队伍里第 j 个点离站口几米：前面还有多少人没进站，加上站口已经站着的没走成的人 */
const slot = (d: Door, j: number, unit: number, gone: number, lost: number) =>
  Math.max(0, ((Math.floor(j / d.cols) + 0.5) * d.cols * unit - gone + lost) / (PER_METER * d.wide))

const running = (a: ArrayLike<number>): Float32Array => {
  let s = 0
  return Float32Array.from(a, (x) => (s += x))
}
/** 接驳车从哪里开：到上客点的路，走几分钟 */
export interface Curb {
  way: Way
  walk: number
}
/** ways 按 flow.gates 的顺序，一口一条 */
export function sceneOf(v: View, f: Flow, unit: number, hall: Hall, ways: Way[], curb: Curb | null): Scene {
  const T = f.gates[0]?.gone.length ?? 0,
    none = new Float32Array(T)
  const doors = f.gates.map((g, k) => {
    const out = running(g.out),
      into = new Float32Array(T)
    // 进站的 = 走到了的 - 还在排的
    for (let i = 0; i < T; i++)
      into[i] = Math.max(i ? into[i - 1] : 0, Math.min(out[i], out[i] - g.coming[i] - g.queue[i]))
    return doorOf(g.station, ways[k], g.walk, unit, f.t0, out, into, g.lost)
  })
  if (v.shuttle && curb) {
    // 去坐接驳车的 = 走出来的 - 去各站的 - 没车可坐的
    const out = new Float32Array(T),
      into = new Float32Array(T)
    for (let i = 0; i < T; i++)
      out[i] = Math.max(i ? out[i - 1] : 0, v.exitCum[i] - doors.reduce((a, d) => a + d.out[i], 0) - f.noTrain[i])
    for (const r of v.shuttle.runs) for (let i = Math.max(0, Math.ceil(r.dep - f.t0)); i < T; i++) into[i] += r.riders
    doors.push(doorOf(-1, curb.way, curb.walk, unit, f.t0, out, into, none))
  }
  const stay = Float32Array.from({ length: Math.round((f.noTrain[T - 1] ?? 0) / unit) }, (_, i) =>
    whenAt(f.noTrain, f.t0, Math.min((i + 0.5) * unit, f.noTrain[T - 1])),
  )
  // 座位的坐法和全城视图里的看台一样：走不成的坐最里圈，先走的坐最外圈
  const all: [key: number, door: number, no: number][] = []
  stay.forEach((t, i) => all.push([t - 1e6, -1, i]))
  doors.forEach((d, k) => d.leave.forEach((t, i) => all.push([d.lostAt[i] < Infinity ? d.lostAt[i] : 1e6 - t, k, i])))
  all.sort((a, b) => a[0] - b[0])
  const r = rand(all.length)
  return {
    unit,
    t0: f.t0,
    hall,
    doors,
    stay,
    n: all.length,
    seats: stand(hall, all.length),
    door: Int8Array.from(all, (x) => x[1]),
    no: Int32Array.from(all, (x) => x[2]),
    off: Float32Array.from({ length: all.length * 2 }, () => r() - 0.5),
  }
}

/** 一个点此刻的样子 */
export const HIDE = 0,
  SEAT = 1,
  WALK = 2,
  QUEUE = 3,
  LOST = 4,
  STAY = 5
export interface Spots {
  x: Float32Array
  y: Float32Array
  up: Float32Array
  as: Uint8Array
}
export const spotsFor = (s: Scene): Spots => ({
  x: new Float32Array(s.n),
  y: new Float32Array(s.n),
  up: new Float32Array(s.n),
  as: new Uint8Array(s.n),
})
/** 从座位走到外墙，画一分钟 */
const DOWN = 1
const ease = (u: number) => {
  const x = Math.min(1, Math.max(0, u))
  return x * x * (3 - 2 * x)
}
/** 排第 j 个的人站在通道的哪一列，离中线几米 */
const lane = (d: Door, j: number, off: number) => (((j % d.cols) + 0.5 + off * 0.8) / d.cols - 0.5) * LANE * d.wide

/** t 时刻每个点在哪里。第 i 个点就是全城视图看台上的第 i 个座位，落下来的时候才接得上 */
export function settle(s: Scene, t: number, o: Spots) {
  const { doors, unit, seats, hall } = s,
    now = doors.map((d) => ({
      gone: valueOf(d.in, t - s.t0),
      lost: valueOf(d.lost, t - s.t0),
      from: Math.atan2(d.way.y[0], d.way.x[0]),
    }))
  for (let i = 0; i < s.n; i++) {
    const k = s.door[i],
      j = s.no[i]
    if (k < 0) {
      o.x[i] = seats[i * 3]
      o.y[i] = seats[i * 3 + 1]
      o.up[i] = seats[i * 3 + 2]
      o.as[i] = t >= s.stay[j] ? STAY : SEAT
      continue
    }
    const d = doors[k],
      w = now[k],
      go = d.leave[j]
    if (t < go - DOWN) {
      o.x[i] = seats[i * 3]
      o.y[i] = seats[i * 3 + 1]
      o.up[i] = seats[i * 3 + 2]
      o.as[i] = SEAT
      continue
    }
    const a = s.off[i * 2],
      b = s.off[i * 2 + 1]
    if (t < go + d.walk) {
      // 从朝着路的那一侧出来，走上一百来米并成一股
      const at = w.from + a * 1.7,
        r = rim(hall, at) * 1.02,
        x0 = r * Math.cos(at),
        y0 = r * Math.sin(at)
      if (t < go) {
        const u = ease(1 + (t - go) / DOWN)
        o.x[i] = seats[i * 3] + (x0 - seats[i * 3]) * u
        o.y[i] = seats[i * 3 + 1] + (y0 - seats[i * 3 + 1]) * u
        o.up[i] = seats[i * 3 + 2] * (1 - u)
        o.as[i] = SEAT
        continue
      }
      const u = (t - go) / d.walk,
        far = u * Math.max(0, d.way.len - d.tail[j]),
        e = ease(far / Math.min(130, d.way.len * 0.5)),
        // 路上三三两两，快到了才收拢；前面有队的，各站各的列
        line = ease((u - 0.88) / 0.12),
        side = b * LANE * 1.3 * (1 - line) + (d.tail[j] > 0 ? lane(d, j, b) : b * LANE) * line,
        [x, y] = onWay(d.way, far, side)
      o.x[i] = x0 + (x - x0) * e
      o.y[i] = y0 + (y - y0) * e
      o.up[i] = 0
      o.as[i] = WALK
      continue
    }
    let back = 0,
      col = j
    if (t < d.enter[j]) {
      back = slot(d, j, unit, w.gone, w.lost)
      o.as[i] = QUEUE
    } else if (t >= d.lostAt[j]) {
      // 没走成的人从站口又出来，后出来的把先出来的往后推
      back = Math.max(0, (w.lost - (Math.floor(d.lostNo[j] / d.cols) + 0.5) * d.cols * unit) / (PER_METER * d.wide))
      col = d.lostNo[j]
      o.as[i] = LOST
    } else {
      // 站台在地下，画不出来，人数写在牌子上
      o.x[i] = d.way.x[d.way.x.length - 1]
      o.y[i] = d.way.y[d.way.y.length - 1]
      o.up[i] = 0
      o.as[i] = HIDE
      continue
    }
    const [x, y] = onWay(d.way, d.way.len - back + (a * 0.8 * LANE * d.wide) / d.cols, lane(d, col, b))
    o.x[i] = x
    o.y[i] = y
    o.up[i] = 0
  }
}

/** 这么多人排出多少米 */
export const metersOf = (d: Door, people: number) => people / (PER_METER * d.wide)

/** 近景里最值得看的一刻：画面里 doors 这几个口，队伍排得最长的那一分钟；没人排队的小场子，看站台上人最多的时候 */
export function crestOf(v: View, doors: number[]): number {
  const top = doors.map((k) => v.gates[k]).sort((a, b) => b.peak - a.peak)[0]
  if (top?.peak >= 100) return top.peakAt
  let k = 0
  v.waiting.forEach((x, i) => {
    if (x > v.waiting[k]) k = i
  })
  return v.t0 + k
}

// ───────── 站牌 ─────────
/** 一个站一个方向的末班 */
export interface Last {
  line: number
  /** 开往哪一站 */
  to: number
  dep: number
  trip: number
  /** 整夜在这里上这个方向的车的观众，抵掉在这里下车的 */
  riders: number
}
/** 这个站各方向的末班，坐的观众多的在前 */
export function lastsOf(net: Network, f: Flow, station: number): Last[] {
  const by = new Map<string, Last>()
  net.trips.forEach((t, i) => {
    const k = t.stops.lastIndexOf(station, t.stops.length - 2)
    if (k < 0) return
    const id = `${t.line}|${t.dir}`,
      had = by.get(id)
    if (!had || t.dep[k] > had.dep)
      by.set(id, { line: t.line, to: t.stops[t.stops.length - 1], dep: t.dep[k], trip: i, riders: had?.riders ?? 0 })
  })
  for (let k = 0; k < f.trip.length; k++) {
    const t = net.trips[f.trip[k]],
      i = t.stops.lastIndexOf(station, t.stops.length - 2) - f.from[k],
      on = (z: number) => (z >= 0 && f.at[k] + z < f.at[k + 1] ? f.load[f.at[k] + z] : 0)
    // 前一段到这一段多出来的人，就是在这里上的
    if (i >= 0) by.get(`${t.line}|${t.dir}`)!.riders += Math.max(0, on(i) - on(i - 1))
  }
  return [...by.values()].sort((a, b) => b.riders - a.riders)
}
