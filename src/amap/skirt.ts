/** 接驳车绕开散场人流：高德步行规划给出人往各个地铁站怎么走，把这些路外扩成一条条窄带，
 *  再当作避让区域交给高德驾车规划，看哪几条接驳线原来要从人堆里穿过去、绕开以后要几分钟。
 *  过街天桥、地下通道、地铁通道上下错开，不挡车，剔掉 */
import type { LngLat } from './rest.ts'

/** 一段步行：kind 是高德给的道路类型 */
export interface WalkPart {
  kind: number
  path: LngLat[]
}
/** 3 地下通道，4 过街天桥，5 地铁通道 */
const APART = new Set([3, 4, 5])
/** 人流占的路往两边各扩这么多米 */
const HALF = 12
/** 高德的上限：一次最多 32 个区域，每个最多 16 个顶点 */
const MOST = 32,
  POINTS = 8

const KX = 111320 * Math.cos((39.95 * Math.PI) / 180),
  KY = 110574
const flat = ([x, y]: LngLat): [number, number] => [x * KX, y * KY]
const same = (a: LngLat, b: LngLat) => a[0] === b[0] && a[1] === b[1]

/** 折线抽稀，偏离不超过 tol 米 */
function thin(pts: LngLat[], tol = 6): LngLat[] {
  if (pts.length < 3) return pts
  const a = flat(pts[0]),
    b = flat(pts[pts.length - 1]),
    [dx, dy] = [b[0] - a[0], b[1] - a[1]],
    len = Math.hypot(dx, dy)
  let far = 0,
    at = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const p = flat(pts[i]),
      d = len ? Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len : Math.hypot(p[0] - a[0], p[1] - a[1])
    if (d > far) [far, at] = [d, i]
  }
  return far > tol
    ? [...thin(pts.slice(0, at + 1), tol).slice(0, -1), ...thin(pts.slice(at), tol)]
    : [pts[0], pts[pts.length - 1]]
}

/** 人在地面上走的几段，每段一条折线。几个站共用的开头只留一份 */
export function crowdWays(walks: WalkPart[][]): LngLat[][] {
  const out: LngLat[][] = [],
    had = new Set<string>()
  for (const parts of walks) {
    let run: LngLat[] = []
    const end = () => {
      if (run.length > 1) out.push(thin(run))
      run = []
    }
    for (const { kind, path } of parts) {
      if (APART.has(kind)) {
        end()
        continue
      }
      for (let i = 0; i < path.length; i++) {
        const p = path[i],
          last = run[run.length - 1]
        if (last && same(last, p)) continue
        const id = last && `${last}|${p}`
        if (id && had.has(id)) {
          end()
          run = [p]
          continue
        }
        if (id) had.add(id)
        run.push(p)
      }
    }
    end()
  }
  return out
}

/** 折线外扩成的一圈 */
function band(pts: LngLat[]): LngLat[] {
  const P = pts.map(flat),
    left: LngLat[] = [],
    right: LngLat[] = []
  P.forEach((p, i) => {
    const a = P[Math.max(0, i - 1)],
      b = P[Math.min(P.length - 1, i + 1)],
      d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      nx = (-(b[1] - a[1]) / d) * HALF,
      ny = ((b[0] - a[0]) / d) * HALF
    left.push([(p[0] + nx) / KX, (p[1] + ny) / KY])
    right.unshift([(p[0] - nx) / KX, (p[1] - ny) / KY])
  })
  return [...left, ...right]
}
/** 交给高德的避让区域。超出上限的取长的，短的不管 */
export function avoidAreas(ways: LngLat[][]): LngLat[][] {
  const cut = ways.flatMap((w) => {
    const out: LngLat[][] = []
    for (let i = 0; i < w.length - 1; i += POINTS - 1) out.push(w.slice(i, i + POINTS))
    return out
  })
  return cut
    .sort((a, b) => long(b) - long(a))
    .slice(0, MOST)
    .map(band)
}
const long = (w: LngLat[]) =>
  w.slice(1).reduce((n, p, i) => {
    const [a, b] = [flat(w[i]), flat(p)]
    return n + Math.hypot(a[0] - b[0], a[1] - b[1])
  }, 0)

const side = (a: LngLat, b: LngLat, c: LngLat) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const cross = (a: LngLat, b: LngLat, c: LngLat, d: LngLat) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
/** 这条车路要不要从人流里过：和哪一块避让区域相交，或者有一截在里面 */
export const meets = (road: LngLat[], areas: LngLat[][]): boolean =>
  areas.some((r) => {
    const xs = r.map((p) => p[0]),
      ys = r.map((p) => p[1]),
      box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    for (let i = 1; i < road.length; i++) {
      const a = road[i - 1],
        b = road[i]
      if (
        Math.max(a[0], b[0]) < box[0] ||
        Math.min(a[0], b[0]) > box[1] ||
        Math.max(a[1], b[1]) < box[2] ||
        Math.min(a[1], b[1]) > box[3]
      )
        continue
      if (inside(a, r) || r.some((p, k) => cross(a, b, p, r[(k + 1) % r.length]))) return true
    }
    return false
  })
const inside = (p: LngLat, r: LngLat[]): boolean => {
  let yes = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (
      r[i][1] > p[1] !== r[j][1] > p[1] &&
      p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]
    )
      yes = !yes
  return yes
}
