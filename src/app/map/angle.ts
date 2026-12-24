/** 近景的镜头：绕着场馆转一圈，挑一个装得下场馆和最挤的一两个站、队伍又看得最清楚的角度 */
import { aim, cramped, distAt, ground, lens, scaleOf, wideOf, zoomOf, type Camera } from './camera.ts'
import { M, onWay, rim, type Hall, type Way } from './gate.ts'
import type { Pt } from './geo.ts'

export type Box = [left: number, top: number, right: number, bottom: number]
export const hit = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

/** 要拍进去的东西 */
export interface Sight {
  at: Pt
  hall: Hall
  /** 各站口的路和有多值得看：排队的、没走成的越多越要紧 */
  doors: { way: Way; weight: number }[]
  w: number
  h: number
  /** 标题、图例占着的地方 */
  busy: Box[]
  /** 接驳车上客的地方：也要拍进来，最好别被场馆挡住 */
  curb: Pt | null
}
/** 挑中的角度，和特意拍进来的是哪几个站口（doors 里的第几个），最要紧的在前 */
export interface Angle {
  cam: Camera
  doors: number[]
  /** 给场馆的牌子留了地方没有。小屏幕上常常留不出 */
  tag: boolean
}

const HIGH = scaleOf(17.5)
/** 画面上边留给远处的天，不放站和场馆，占几成 */
const SKY = 0.17
/** 场馆的牌子连着它和看台之间的空当，多宽多高 */
const TAG = [188, 64]

/** 场馆外沿的一圈点，地上的和屋顶上的 */
const around = (hall: Hall): [number, number, number][] =>
  Array.from({ length: 32 }, (_, i) => {
    const a = ((i >> 1) / 8) * Math.PI,
      r = rim(hall, a)
    return [r * Math.cos(a), r * Math.sin(a), i % 2 ? hall.roof : 0]
  })

/** 一个镜头里各样东西占着画面的哪一块，碰没碰着标题和图例。tag 是给不给场馆的牌子留地方 */
function framing({ at, hall, doors, w, h, busy, curb }: Sight, tag: boolean) {
  const small = cramped(w, h),
    pad = small ? 10 : 22,
    // 突出的那块站牌多大，见 near.ts 的 face
    sign = small ? [172, 92] : [204, 126],
    free: Box = [pad, Math.max(h * SKY, pad), w - pad, h - pad],
    ring = around(hall),
    /** 各站口的路上取几个点：头上、队尾、一路上 */
    list = doors.map((d, i) => ({
      ...d,
      i,
      end: onWay(d.way, d.way.len, 0),
      back: onWay(d.way, d.way.len - 120, 0),
      path: Array.from({ length: 12 }, (_, j) => onWay(d.way, (d.way.len * j) / 12, 0)),
    }))
  /** 场馆、站口和各块牌子在画面上占哪一块；有一点在镜头背后就是 null */
  const boxes = (c: Camera, set: typeof list): Box[] | null => {
    const see = lens(c),
      out: Box[] = []
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const [x, y, up] of ring) {
      const [sx, sy, f] = see(at[0] + x * M, at[1] + y * M, up)
      if (!f) return null
      out.push([sx - 8, sy - 8, sx + 8, sy + 8])
      l = Math.min(l, sx)
      r = Math.max(r, sx)
      t = Math.min(t, sy)
      b = Math.max(b, sy)
    }
    const mid = (l + r) / 2,
      /** 站牌不能压着的：看台、场馆的牌子、别的站牌 */
      kept: Box[] = [[l + (r - l) * 0.12, t + (b - t) * 0.1, r - (r - l) * 0.12, b - (b - t) * 0.1]]
    if (tag) {
      // 场馆的牌子写在看台上方；上方没地方才写在下面，那就得空出来
      const over: Box = [mid - TAG[0] / 2, t - TAG[1], mid + TAG[0] / 2, t],
        under: Box = [over[0], b, over[2], b + TAG[1]],
        low = over[1] < 8 || busy.some((q) => hit(over, q))
      kept.push(low ? under : over)
      if (low) out.push(under)
    }
    for (const { end } of set) {
      const [x, y, f] = see(at[0] + end[0] * M, at[1] + end[1] * M)
      if (!f) return null
      // 朝场馆外面挂，高低试几档
      const side = x < mid ? 1 : 0,
        face = [side, 1 - side]
          .flatMap((q) =>
            [52, 30, 100].map((up): Box => {
              const x0 = x - sign[0] * q
              return [x0, y - up - sign[1], x0 + sign[0], y - up]
            }),
          )
          .find((q) => !kept.some((z) => hit([q[0] - 6, q[1] - 6, q[2] + 6, q[3] + 6], z)))
      if (!face) return null
      kept.push(face)
      out.push([face[0], face[1], face[2], y + 18])
    }
    if (curb) {
      const [x, y, f] = see(at[0] + curb[0] * M, at[1] + curb[1] * M)
      if (!f) return null
      out.push([x - 60, y - 90, x + 60, y + 8])
    }
    return out
  }
  /** 出了边、压着标题和图例的，最少要往哪边挪多少；都没碰着是 null */
  const push = (xs: Box[]): Pt | null => {
    let [left, up, right, down] = [0, 0, 0, 0]
    const add = (dx: number, dy: number) => {
      left = Math.min(left, dx)
      right = Math.max(right, dx)
      up = Math.min(up, dy)
      down = Math.max(down, dy)
    }
    for (const x of xs) {
      add(Math.max(0, free[0] - x[0]), Math.max(0, free[1] - x[1]))
      add(Math.min(0, free[2] - x[2]), Math.min(0, free[3] - x[3]))
      for (const y of busy) {
        if (!hit(x, y)) continue
        const to = [y[0] - x[2], y[2] - x[0], y[1] - x[3], y[3] - x[1]],
          i = to.reduce((m, v, j) => (Math.abs(v) < Math.abs(to[m]) ? j : m), 0)
        i < 2 ? add(to[i], 0) : add(0, to[i])
      }
    }
    return left || right || up || down ? [left + right, up + down] : null
  }
  return { small, free, list, boxes, push }
}

/** 标题、图例换了大小以后，这个镜头还用不用得 */
export function clear(o: Sight, a: Angle): boolean {
  const { list, boxes, push } = framing(o, a.tag),
    xs = boxes(
      a.cam,
      a.doors.map((i) => list[i]),
    )
  return !!xs && !push(xs)
}

export function angleFor(o: Sight, tag = true): Angle {
  const { at, hall, w, h, busy, curb } = o,
    { small, free, list, boxes, push } = framing(o, tag),
    // 最小放到几级：再小，接了高德时楼就立不起来了
    low = scaleOf(16.85 - Math.log2(wideOf(w, h))),
    // 手机上放得更斜，远近压得更短
    pitch = small ? 62 : 58,
    order = list.filter((d) => d.weight > 0).sort((a, b) => b.weight - a.weight),
    all = order.reduce((a, d) => a + d.weight, 0) || 1,
    // 只带最挤的一个，或者带上另外一两个，都试一遍
    sets = (small ? [[0]] : [[0], [0, 1], [0, 2], [1, 2], [0, 1, 2]])
      .filter((x) => x.every((i) => order[i]))
      .map((x) => x.map((i) => order[i]))
  const cam = (rot: number, k: number): Camera => ({
    x: at[0],
    y: at[1],
    k,
    pitch,
    rot,
    dist: distAt(w, h, zoomOf(k)),
    w,
    h,
  })
  const shift = (c: Camera, dx: number, dy: number): Camera | null => {
    const g = ground(c, w / 2, h * 0.6)
    return g && aim(c, g, w / 2 + dx, h * 0.6 + dy)
  }
  /** 标题底下到画面底边的正中 */
  const under = busy.reduce((a, x) => (x[1] < h / 2 && x[0] < w / 2 ? Math.max(a, x[3]) : a), h * SKY),
    middle = (under + h) / 2
  /** 按这个朝向和大小，把镜头挪到装得下的地方；怎么挪都不行是 null。先让场馆在正中，不行就让场馆和站的中点在标题底下的正中 */
  const fit = (rot: number, k: number, set: typeof order): Camera | null => {
    const from = cam(rot, k),
      n = set.length + 1,
      half: Pt = [0, 1].map((i) => at[i] + (set.reduce((a, d) => a + d.end[i], 0) / n) * M) as Pt
    for (let c of [from, aim(from, half, w / 2, middle)] as (Camera | null)[])
      for (let step = 0; c && step < 10; step++) {
        const xs = boxes(c, set),
          by = xs && push(xs)
        if (!xs) break
        if (!by) return c
        if (Math.hypot(...by) < 0.5) break
        c = shift(c, by[0] * 1.05, by[1] * 1.05)
      }
    return null
  }
  /** 装得下以后，再往空地方的正中挪一挪，挪到碰着东西为止。手机上标题占满了上半截，正中从标题底下算起 */
  const settle = (c: Camera, set: typeof order): Camera => {
    const xs = boxes(c, set)!,
      dx = (free[0] + free[2] - Math.min(...xs.map((x) => x[0])) - Math.max(...xs.map((x) => x[2]))) / 2,
      top = Math.min(...xs.map((x) => x[1])),
      end = Math.max(...xs.map((x) => x[3])),
      dy = (small ? middle : (free[1] + free[3]) / 2) - (top + end) / 2
    for (const u of [1, 0.75, 0.5, 0.25]) {
      const to = shift(c, dx * u, dy * u),
        ys = to && boxes(to, set)
      if (ys && !push(ys)) return to
    }
    return c
  }
  /** 队伍那一截在屏幕上有多长，再看场馆有多大。少拍进来一个挤的站，就少一截故事；走的路跑出画面、钻到图例底下扣得更多；
   *  差不多时让北边朝上 */
  const worth = (c: Camera, set: typeof order) => {
    const see = lens(c),
      on = (p: Pt) => see(at[0] + p[0] * M, at[1] + p[1] * M),
      lies = ([x, y, f]: ReturnType<typeof on>) =>
        f > 0 && x > 0 && x < w && y > 0 && y < h && !busy.some((q) => hit([x, y, x, y], q))
    let sum = 0
    for (const d of set) {
      const a = on(d.end),
        b = on(d.back),
        shown = d.path.filter((p) => lies(on(p))).length / d.path.length,
        // 人朝着我们走过来才好看，站在场馆后面的打个折
        far = a[1] < on([0, 0])[1] ? 0.6 : 1
      sum += d.weight * Math.hypot(a[0] - b[0], a[1] - b[1]) * shown ** 3 * far
    }
    const told = set.reduce((a, d) => a + d.weight, 0) / all,
      // 在场馆后面：比场馆正中还远，又没偏出去多少
      back = curb && on(curb)[1] < on([0, 0])[1] && Math.abs(on(curb)[0] - on([0, 0])[0]) < hall.b * c.k * M
    return (sum / all + 60 * c.k * M) * told ** 1.2 * (1 - 0.1 * Math.abs(c.rot / 180)) * (back ? 0.5 : 1)
  }
  let best: Angle | null = null,
    top = 0
  // 先都放到最小试一遍，得分高的先细看：再大也超不过现在最好的，就不用看了
  const far = sets
    .flatMap((set) =>
      Array.from({ length: 24 }, (_, i) => {
        const c = fit(i * 15 - 180, low, set)
        return c && { cam: c, set, score: worth(c, set) }
      }),
    )
    .filter((x) => x != null)
    .sort((a, b) => b.score - a.score)
  const steps = Math.ceil(Math.log2(HIGH / low) * 10)
  for (const x of far)
    for (let i = 0; i <= steps; i++) {
      // 从大往小试，头一个装得下的就是这个朝向最好的；大到顶也超不过现在最好的，就不用试了
      const k = HIGH * (low / HIGH) ** (i / steps)
      if (x.score * (k / low) * 1.1 < top) break
      const c = fit(x.cam.rot, k, x.set)
      if (!c) continue
      const score = worth(c, x.set)
      if (score > top) {
        top = score
        best = { cam: settle(c, x.set), doors: x.set.map((d) => d.i), tag }
      }
      break
    }
  if (best) return best
  // 装不下：先不管接驳车，再不给场馆的牌子留地方
  if (curb) return angleFor({ ...o, curb: null }, tag)
  if (tag) return angleFor(o, false)
  // 屏幕太小，怎么都装不下：对着最挤的那个站和场馆中间，站在近处
  const end = order[0]?.end ?? [0, 0]
  return {
    cam: aim(
      cam((Math.atan2(end[0], end[1]) * 180) / Math.PI, low),
      [at[0] + (end[0] / 2) * M, at[1] + (end[1] / 2) * M],
      w / 2,
      middle,
    ),
    doors: order.slice(0, 1).map((d) => d.i),
    tag,
  }
}
