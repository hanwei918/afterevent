/** 点云城市：最底下一层，和 camera.ts 同一个镜头。不自己起循环，不看钟 */
import type { Camera } from './camera.ts'
import { KM } from './people.ts'
import { world } from './geo.ts'

/** 颜色；直径；隔几像素；亮度；一米几像素时开始出现、全亮（倒着写是走近淡出）；参差；光晕；雾多浓 */
type Tone = [string, number, number, number, number, number, number, number, number]
/** 看着调的数都在这里，建 Cloud 之前改。没写单位的是像素或几成 */
export const LOOK = {
  tone: {
    // 环路和放射路、主干路、次干路和支路、小区路和步道
    main: ['#c9d8e2', 1.45, 2.5, 1.1, 0, 0, 0.45, 0.28, 0.14],
    mid: ['#c9d8e2', 1.2, 2.6, 0.78, 0, 0, 0.45, 0.13, 0.24],
    minor: ['#7f93a1', 1.12, 2.4, 0.9, 0.008, 0.07, 0.45, 0, 0.5],
    path: ['#7f93a1', 1, 3.4, 0.5, 0.2, 0.7, 0.5, 0, 1.2],
    shore: ['#2f6f9f', 1.3, 2.4, 1.2, 0, 0, 0.35, 0, 0.45],
    lake: ['#2f6f9f', 1.25, 3.2, 1.1, 0, 0, 0.55, 0, 0.9],
    rail: ['#69797e', 1.05, 2, 0.75, 0, 0, 0.1, 0, 0.5],
    // 按占地密度撒的底
    mass: ['#7f93a1', 1.05, 1.5, 1.1, 0.5, 0.16, 0.8, 0, 0.6],
    // 檐口、竖棱、墙面、墙脚
    eave: ['#a9bcc9', 1.45, 2.1, 1.5, 0.03, 0.12, 0.25, 0.12, 0.5],
    post: ['#a9bcc9', 1.15, 2.8, 0.83, 0.05, 0.2, 0.4, 0, 1.1],
    wall: ['#46535c', 1.35, 3.8, 2.4, 0.12, 0.45, 0.6, 0, 1.1],
    foot: ['#46535c', 1.05, 5, 0.44, 0.12, 0.45, 0.4, 0, 1.6],
    // 站口细杆；街区以外的高楼
    pole: ['#f3f5f2', 0.9, 2.2, 0.55, 0.05, 0.2, 0, 0, 0.2],
    tall: ['#a9bcc9', 1.3, 2.2, 1.33, 0.012, 0.04, 0.3, 0, 0.6],
  } as Record<string, Tone>,
  /** 冷点再叠也亮不过原色的几成：路、水、楼；晕偏蓝 */
  cap: [0.8, 0.88, 1.08],
  chill: [0.58, 0.83, 1.06],
  /** 场馆的点：大、亮、密几倍，光晕，早几倍出现，朝镜头那面墙收到几成 */
  hot: { color: '#f0c987', size: 1.35, light: 1.7, dense: 1.6, halo: 0.2, early: 6, front: 0.4 },
  /** 路：全城时收到几成，往天边亮几成，走近后左右分开几米 */
  road: { city: 0.86, trail: 1.1, wide: [2.5, 2.5, 2, 0, 14] },
  /** 地面：脚下、天边、几倍镜头距离起变、多快。楼面：墙、顶暗到几成，一米几像素时开始挡、全挡 */
  air: { near: '#070a0d', far: '#172531', start: 0.62, rate: 0.5 },
  face: [0.3, 0.62, 0.08, 0.13],
  /** 场馆脚下的软光：多亮、几米远、最少几像素、染到旁边楼上几成 */
  pool: { light: 0.22, r: 320, least: 34, spill: 0.34 },
  /** 自己挑的地方只有路，没有楼：路亮几倍、粗几倍，脚下的软光收到几成，免得一片空地发黄 */
  bare: { light: 1.9, size: 1.3, pool: 0.4 },
  /** 几倍镜头距离起雾、多快、最淡剩几成 */
  fog: [0.95, 0.62, 0.1],
  /** 矮楼檐口剩几成、几米算高、近处棱和墙收到几成、四角收几成；高楼早几倍出现；檐口背着、朝着镜头几倍 */
  form: [0.75, 70, 0.85, 0.45],
  early: 2.5,
  side: [0.5, 1.3],
  /** 边多软、近大远小多少、最细半径、往镜头挪几米、走近后放大几倍 */
  dot: { soft: 0.6, grow: 0.62, thin: 0.75, lift: 0.5, close: 1.3 },
  /** 一米几像素时从全城换到街区：楼和水开始、换完；路开始、换完 */
  swap: [0.022, 0.06, 0.16, 0.42],
  /** 街区的楼从半径几成处化开：半斜、走近 */
  edge: [0.25, 0.8],
  /** 显出来的圈：过渡占几成、前沿亮几成 */
  reveal: [0.28, 0.5],
  /** 最密隔几米一个点，决定内存 */
  step: { road: 14, near: 3, water: 8, rail: 12, mass: 34, wild: 60, eave: 2.1, post: 2.6, wall: 4.6 },
  /** 人：hide 是一米几像素时开始被楼挡、全挡 */
  people: {
    tones: ['#f3f5f2', '#f0c987', '#ff4d4a', '#4fc38a'],
    size: 2.8,
    far: 0.72,
    soft: 0.8,
    halo: 0.28,
    hide: [0.25, 0.4],
  },
  /** 省电档：线、面上的点隔开几倍，最高像素比。最多留几个街区：平时、省电 */
  lite: { line: 1.25, face: 1.8, dpr: 2 },
  keep: [3, 1],
}
const TONE = Object.values(LOOK.tone)
const [SHORE, LAKE, RAIL, MASS, EAVE, POST, WALL, FOOT, POLE, TALL] = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
const TIGHT = Math.min(...TONE.map((t) => t[2]))
/** 数据在哪里：网页版用到哪一份才取哪一份，单文件版打在里面 */
export const SRC: Record<string, () => Promise<{ default: any }>> = {
  city: () => import('../../../data/app/cloud/city.json'),
  water: () => import('../../../data/app/cloud/water.json'),
  rail: () => import('../../../data/geo/tracks.json'),
  birdnest: () => import('../../../data/app/cloud/birdnest.json'),
  gongti: () => import('../../../data/app/cloud/gongti.json'),
  guoti: () => import('../../../data/app/cloud/guoti.json'),
  shoudu: () => import('../../../data/app/cloud/shoudu.json'),
  wukesong: () => import('../../../data/app/cloud/wukesong.json'),
}
/** 有出处的场馆高度（米），不填用数据里估的 */
const HIGH: Record<string, number> = { birdnest: 69 }
const get = async (id: string): Promise<any> => (await SRC[id]?.().catch(() => null))?.default ?? null

/** dim 整体亮度；reveal 从 origin 往外显出几米，不写全显；hot 点亮哪个场馆，own 是它自己的墙画几成；
 *  over 底下垫着高德，自己的地面褪掉几成，褪了就不画楼面 */
export type Opt = {
  dim?: number
  reveal?: number
  origin?: [number, number]
  hot?: string | null
  own?: number
  over?: number
}
/** 一个人占几个数：世界坐标 x、y，离地米数，颜色号，大小倍数（0 不画） */
export const STRIDE = 5

type Line = ArrayLike<number>
type Pin = { x: number; y: number; h: number }
/** 线是 lng, lat, lng, lat…；杆和高楼是世界坐标加高（米） */
export interface Shapes {
  roads?: { c: number; p: Line }[]
  rails?: Line[]
  rivers?: Line[]
  lakes?: Line[][]
  blocks?: { p: Line; h: number; hot?: boolean }[]
  poles?: Pin[]
  tall?: Pin[]
  mass?: { x0: number; y0: number; cell: number; nx: number; rows: string }
}

const { hypot, log2, max, min, round, floor, ceil, abs, sqrt, sin, atan2, PI } = Math
const M = KM / 1000
/** 一格 3.75 公里，街区再切四份；格里是 16 位整数 */
const TILE = 1 / 8192
const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255)
const ramp = (x: number, a: number, b: number) => max(0, min(1, (x - a) / (b - a)))
const ctz = (i: number) => (i ? 31 - Math.clz32(i & -i) : 14)
const hash = (x: number) => abs(sin(x) * 43758.5) % 1
/** 隔几米 → 疏密号，越大越早出现 */
const rank = (m: number) => max(0, min(31, round(2 * log2(m))))
const flat = (p: Line) => {
  const out = new Float64Array(p.length)
  for (let i = 0; i < p.length; i += 2) [out[i], out[i + 1]] = world(p[i], p[i + 1])
  return out
}
const undo = (l: number[], { origin: o, unit }: any, at = 0) => {
  const out = new Float64Array(l.length - at)
  for (let i = 0; i < out.length; i++) out[i] = l[i + at] * unit + (i < 2 ? o[i] : out[i - 2])
  return out
}
function cityOf(water: any, rail: any, d: any): Shapes {
  const s: Shapes = {
    rivers: water?.rivers ?? [],
    lakes: water?.lakes ?? [],
    tall: [],
    rails: Object.values<any>(rail?.seg ?? {}).map((l) => l.flat()),
  }
  if (!d) return s
  for (let i = 0; i < d.tall.length; i += 3) {
    const [x, y] = world(d.origin[0] + d.tall[i] * d.unit, d.origin[1] + d.tall[i + 1] * d.unit)
    s.tall!.push({ x, y, h: d.tall[i + 2] })
  }
  return {
    ...s,
    mass: d.mass,
    roads: ['ring', 'main', 'street'].flatMap((k, c) => d.roads[k].map((l: number[]) => ({ c, p: undo(l, d) }))),
  }
}
const venueOf = (d: any, high?: number): Shapes => ({
  roads: ['a', 'b', 'c', 'd'].flatMap((k, i) =>
    d.roads[k].map((l: number[]) => ({ c: [0, 2, 3, 3][i], p: undo(l, d) })),
  ),
  lakes: d.water.map((l: number[]) => [undo(l, d)]),
  blocks: d.buildings.map((b: number[]) => ({ p: undo(b, d, 2), h: (b[1] & 2 && high) || b[0], hot: (b[1] & 2) > 0 })),
})

/** 没有街区数据的地方：从全城那份里剪出 mid 周围 r 米。只剪不添，画出来的都是那份里有的 */
export function around(s: Shapes, mid: [number, number], r: number): Shapes {
  const R = r * M,
    near = (x: number, y: number) => hypot(x - mid[0], y - mid[1]) < R
  const cut = (p: Line): Line[] => {
    const out: number[][] = [],
      w = flat(p)
    let open: number[] | null = null
    for (let i = 0; i + 3 < p.length; i += 2) {
      // 一段路长的有几公里，离中点最近的地方在圈里就留着
      const [ax, ay, bx, by] = [w[i], w[i + 1], w[i + 2], w[i + 3]],
        dx = bx - ax,
        dy = by - ay
      const f = max(0, min(1, ((mid[0] - ax) * dx + (mid[1] - ay) * dy) / (dx * dx + dy * dy || 1)))
      if (!near(ax + dx * f, ay + dy * f)) open = null
      else if (open) open.push(p[i + 2], p[i + 3])
      else out.push((open = [p[i], p[i + 1], p[i + 2], p[i + 3]]))
    }
    return out
  }
  return {
    roads: s.roads?.flatMap(({ c, p }) => cut(p).map((q) => ({ c, p: q }))),
    rails: s.rails?.flatMap(cut),
    rivers: s.rivers?.flatMap(cut),
    lakes: s.lakes?.filter((l) => l.some((p) => cut(p).length)),
    // 高楼只知道在哪、多高，近处看是半空里几个散点，只留远的当天际线
    tall: s.tall?.filter((t) => near(t.x, t.y) && hypot(t.x - mid[0], t.y - mid[1]) > R / 3),
  }
}
const area = (r: Float64Array) => {
  let a = 0
  for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2)
    a += (r[k] - r[0]) * (r[i + 1] - r[1]) - (r[i] - r[0]) * (r[k + 1] - r[1])
  return a
}
/** 屋顶剪耳朵切成三角形，l 是正向的顶点号 */
function roof(p: Float64Array, l: number[]) {
  const out: number[] = []
  const turn = (a: number, b: number, c: number) =>
    (p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a]) > 0
  for (let i = 0, miss = 0; l.length > 2; ) {
    const n = l.length,
      [a, b, c] = [l[i % n], l[(i + 1) % n], l[(i + 2) % n]]
    const ear =
      turn(a, b, c) && !l.some((q) => q !== a && q !== b && q !== c && turn(a, b, q) && turn(b, c, q) && turn(c, a, q))
    if (ear) out.push(a, b, c)
    if (ear || miss++ > n) (l.splice((i + 1) % n, 1), (miss = 0))
    else i++
  }
  return out
}

export class Bag {
  T: number
  n = 0
  at = new Uint16Array(4 << 14)
  cell = new Uint32Array(1 << 14)
  cells: { x: number; y: number; top: number; v: number[]; i: number[] }[] = []
  ids = new Map<number, number>()
  constructor(T: number) {
    this.T = T
  }
  id(x: number, y: number) {
    const gx = floor(x / this.T),
      gy = floor(y / this.T),
      key = gx * 65536 + gy
    let c = this.ids.get(key)
    if (c === undefined) {
      this.ids.set(key, (c = this.cells.length))
      this.cells.push({ x: gx * this.T, y: gy * this.T, top: 0, v: [], i: [] })
    }
    return c
  }
  /** turn 是切线的方向，墙是外法线 */
  dot(x: number, y: number, up: number, kind: number, q: number, turn = 0, hot = 0) {
    if (this.n === this.cell.length) {
      const { at, cell } = this
      ;(this.at = new Uint16Array(at.length * 2)).set(at)
      ;(this.cell = new Uint32Array(this.n * 2)).set(cell)
    }
    const c = this.id(x, y),
      t = this.cells[c],
      k = 65535 / this.T,
      i = this.n * 4,
      { at } = this
    t.top = max(t.top, up)
    this.cell[this.n++] = c
    at[i] = round((x - t.x) * k)
    at[i + 1] = round((y - t.y) * k)
    at[i + 2] = min(65535, round(up * 10))
    at[i + 3] = kind | (q << 4) | ((round((turn / PI) * 32) & 63) << 9) | (hot << 15)
  }
  /** 沿线放点；two 左右交替，记在离地高度里；shut 首尾相接 */
  line(p: Float64Array, kind: number, step: number, two = true, shut = false) {
    const n = p.length,
      s = step * M
    let i = floor(hash(p[0] * 9e6 + p[1] * 7e6) * 1024),
      left = 0
    for (let j = 2; j < n + (shut ? 2 : 0); j += 2) {
      const x = p[j - 2],
        y = p[j - 1],
        dx = p[j % n] - x,
        dy = p[(j % n) + 1] - y,
        len = hypot(dx, dy),
        turn = atan2(dy, dx)
      for (; left < len; left += s, i++) {
        const l = ctz(i)
        this.dot(
          x + (dx * left) / len,
          y + (dy * left) / len,
          two ? 0.1 + 0.1 * ((i >> (l + 1)) & 1) : 0,
          kind,
          rank(step * 2 ** l),
          turn,
        )
      }
      left -= len
    }
  }
  /** 岸线，加里头稀稀的点；大湖更稀 */
  lake(rings: Float64Array[], step: number) {
    let a = 0
    for (const r of rings) (this.line(r, SHORE, step, false, true), (a += area(r)))
    const m = step * 1.5 * 2 ** max(0, ceil(log2(sqrt(abs(a)) / M / step / 90))),
      s = m * M
    const ys = rings.flatMap((r) => [...r.filter((_, i) => i % 2)]),
      y1 = ys.reduce((a, b) => max(a, b))
    for (let j = ceil(ys.reduce((a, b) => min(a, b)) / s); j * s < y1; j++) {
      const cut: number[] = []
      for (const r of rings)
        for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
          const a = r[k + 1] - j * s,
            b = r[i + 1] - j * s
          if (a > 0 !== b > 0) cut.push(r[k] + ((r[i] - r[k]) * a) / (a - b))
        }
      cut.sort((a, b) => a - b)
      for (let c = 0; c + 1 < cut.length; c += 2)
        for (let i = ceil(cut[c] / s); i * s < cut[c + 1]; i++) {
          const h = hash(i * 127.1 + j * 311.7)
          this.dot((i + h * 0.6) * s, (j + ((h * 7) % 1) * 0.6) * s, 0, LAKE, rank(m * 2 ** min(ctz(i), ctz(j))))
        }
    }
  }
  /** 按占地密度撒点，匀到邻格去，看不出格子 */
  mass({ x0, y0, cell, nx, rows }: NonNullable<Shapes['mass']>, i: number) {
    const v = (parseInt(rows[i], 36) / 35) ** 2,
      size = cell * 98000,
      h = hash(i * 12.9898),
      gx = i % nx,
      gy = floor(i / nx)
    const step = hypot(x0 + gx * cell - 116.39, (y0 + gy * cell - 39.93) * 1.3) < 0.27 ? LOOK.step.mass : LOOK.step.wild
    const soft = (u: number) => 0.5 + 0.85 * (u < 0.5 ? sqrt(2 * u) - 1 : 1 - sqrt(2 - 2 * u))
    for (let j = 0; j < v * (size / step) ** 2; j++) {
      const [x, y] = world(
        x0 + (gx + soft((h + j * 0.7548777) % 1)) * cell,
        y0 + (gy + soft((h * 7 + j * 0.5698403) % 1)) * cell,
      )
      this.dot(x, y, 0, MASS, rank(size * sqrt(v / (j + 1))))
    }
  }
  /** 一栋楼：檐口、竖棱、墙面、墙脚的点，加挡后面的面 */
  block(r: Float64Array, h: number, hot: number) {
    const n = r.length / 2,
      t = this.cells[this.id(r[0], r[1])],
      v0 = t.v.length / 4,
      k = 65535 / this.T,
      S = LOOK.step
    if (n < 3) return
    const gap = hot ? S.post : S.wall,
      back = area(r) < 0,
      at = (i: number) => (back ? n - 1 - (i % n) : i % n)
    const X = (i: number) => r[2 * at(i)],
      Y = (i: number) => r[2 * at(i) + 1]
    const turn = (i: number) => atan2(Y(i + 1) - Y(i), X(i + 1) - X(i))
    const sharp = (i: number) => abs(sin((turn(i) - turn(i + n - 1)) / 2)) > 0.2
    const cut = (l: number, s: number) => 2 ** max(0, round(log2(l / s)))
    t.top = max(t.top, h)
    for (let i = 0; i < n; i++) {
      const x = (X(i) - t.x) * k,
        y = (Y(i) - t.y) * k,
        a = v0 + 2 * i,
        b = v0 + 2 * ((i + 1) % n)
      t.v.push(x, y, 0, 2 * hot, x, y, h, 1 + 2 * hot)
      t.i.push(a, b, a + 1, b, b + 1, a + 1)
    }
    for (const i of roof(
      r,
      Array.from({ length: n }, (_, i) => at(i)),
    ))
      t.i.push(v0 + 2 * at(i) + 1)
    // 两个真拐角之间算一面墙，弯墙不会每段都立棱
    let first = 0
    while (first < n && !sharp(first)) first++
    first %= n
    for (let i = first, e = i; i < first + n; i = e) {
      const ends = [0]
      do ends.push(ends[ends.length - 1] + hypot(X(e + 1) - X(e), Y(e + 1) - Y(e)) / M)
      while (++e < first + n && !sharp(e))
      const len = ends[ends.length - 1],
        edge = sharp(i),
        nh = cut(h, S.post),
        nr = cut(h, gap)
      if (len < 0.2) continue
      const walk = (parts: number, to: (a: number, x: number, y: number, turn: number) => void) => {
        for (let a = 0, j = 1; a < parts; a++) {
          const d = (a / parts) * len
          while (j < ends.length - 1 && ends[j] < d) j++
          const f = (d - ends[j - 1]) / (ends[j] - ends[j - 1] || 1),
            b = i + j - 1
          to(a, X(b) + (X(b + 1) - X(b)) * f, Y(b) + (Y(b + 1) - Y(b)) * f, turn(b))
        }
      }
      const ne = cut(len, S.eave),
        nc = cut(len, gap)
      walk(ne, (a, x, y, t) => {
        const q = a || !edge ? rank((len / ne) * 2 ** min(ctz(a), log2(ne))) : max(8, rank(len))
        this.dot(x, y, h, EAVE, q, t, hot)
        if (a % 2 === 0) this.dot(x, y, 0, FOOT, max(0, q - 1), t, hot)
      })
      if (edge)
        for (let j = 0; j < nh; j++)
          this.dot(X(i), Y(i), (h * j) / nh, POST, rank((h / nh) * 2 ** min(ctz(j), log2(nh))), 0, hot)
      walk(nc, (a, x, y, t) => {
        if (a)
          for (let j = 1; j < nr; j++)
            this.dot(
              x,
              y,
              (h * j) / nr,
              WALL,
              min(rank((len / nc) * 2 ** ctz(a)), rank((h / nr) * 2 ** ctz(j))),
              t - PI / 2,
              hot,
            )
      })
    }
  }
}

const head = () => {
  const { fog, air, pool, hot, road, form, dot, cap, chill, face, side, early, reveal } = LOOK
  const put = (o: Record<string, number | number[]>) =>
    Object.entries(o).map(
      ([k, v]) =>
        `#define ${k} ${typeof v === 'number' ? '' : `vec${v.length}`}(${[v].flat().map((x) => x.toFixed(5))})\n`,
    )
  return `#version 300 es
${put({ FOG: fog, NEAR: rgb(air.near), FAR: rgb(air.far), AIR: [air.start, air.rate], WARM: rgb(hot.color), HOT: [hot.size, hot.light, log2(hot.dense), hot.halo], EARLY: [hot.early, early - 1], FRONT: hot.front, TRAIL: road.trail, FORM: form, CAP: cap, CHILL: chill, DARK: face, SIDE: side, SPILL: pool.spill, WAVE: reveal[1], THIN: dot.thin, LIFT: dot.lift, GROW: dot.grow, DUST: LOOK.step.mass }).join('')}
precision highp float;precision highp int;
uniform vec4 uCam,uView,uAt,uRev,uPool;
vec3 turn(vec2 d,float z){return vec3(d.x*uCam.x-d.y*uCam.y,d.x*uCam.y+d.y*uCam.x,z);}
float nearOf(vec3 P){return uView.x-P.y*uCam.w-P.z*uCam.z;}
vec4 lens(vec3 P,float n){return vec4(P.x*uView.x*2./uView.y,(P.z*uCam.w-P.y*uCam.z)*uView.x*2./uView.z,n-uView.x*.1,n);}
vec4 lift(vec3 P,float n){vec4 g=lens(P,n);g.z-=uView.x*.1*LIFT*uAt.w/n;return g;}
float rimOf(float up,float e){return mix(e,.94,smoothstep(35.,90.,up));}
float deep(float n){return 1.-exp(-max(0.,n/uView.x-AIR.x)*AIR.y);}
float pool(vec2 d){vec2 q=(d-uPool.xy)/uPool.z;float r=1.+dot(q,q);return uPool.w/(r*r);}
float corner(vec2 q){return FORM.w*smoothstep(.4,1.45,length(q*vec2(1.,.92)));}
float grain(vec2 p){return (fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))))-.5)/255.;}
`
}
const DOTS = `layout(location=0) in uvec4 a;
uniform vec4 uA[14],uB[14],uE[14],uRim,uBox,uHole[3];uniform vec3 uMix;uniform float uLit,uEdge,uSize,uStep,uOwn;
out vec4 vC;flat out vec4 vS;
void main(){
gl_Position=vec4(2,2,2,1);gl_PointSize=1.;vC=vec4(0);vS=vec4(1);
int c=int(a.w&15u);float q=float((a.w>>4)&31u)*.5,g=float((a.w>>9)&63u)*.09817477;bool hot=uLit>.5&&(a.w>>15)==1u,road=c<${SHORE},wet=c==${SHORE}||c==${LAKE},form=c>=${EAVE}&&c<=${FOOT};
vec2 d=uAt.xy+vec2(a.xy)*uAt.z,t=vec2(cos(g),sin(g));float up=float(a.z)*.1,wide=uE[c].z*uAt.w;
if(c<=${SHORE}){if(a.z>0u)d+=vec2(-t.y,t.x)*(float(a.z)-1.5)*wide*smoothstep(1.5,5.,wide*uView.x/max(1.,nearOf(turn(d,0.))));up=0.;}
vec3 P=turn(d,up*uAt.w),E=vec3(0,uCam.w,uCam.z)*uView.x-P;
float n=nearOf(P);if(n<uView.x*.05)return;
float f=uView.x/n,s=uAt.w*f,l=1.,high=smoothstep(35.,90.,up);
vec4 A=uA[c];
if(uE[c].y>0.)l=clamp((s*(hot?EARLY.x:form?1.+EARLY.y*high:1.)-uE[c].x)/(uE[c].y-uE[c].x),0.,1.);
if(l<.004)return;
float lit=pool(d)/max(uPool.w,1e-6)*SPILL;
if(c==${WALL}){if(dot(turn(t,0.),E)<=0.){if(!hot)return;}else if(hot)l*=FRONT;
lit*=.4+1.6*max(0.,dot(t,normalize(uPool.xy-d+1e-3)));t=vec2(-t.y,t.x);}
if(!hot&&(c==${EAVE}||c==${FOOT}))l*=mix(SIDE.x,SIDE.y,smoothstep(-.3,.55,dot(turn(vec2(t.y,-t.x),0.),E)/length(E)));
float py=P.y*uCam.z-P.z*uCam.w;
#define RUN(T) (length(vec2(T.x*n+P.x*(T.y*uCam.w+T.z*uCam.z),(T.y*uCam.z-T.z*uCam.w)*n+py*(T.y*uCam.w+T.z*uCam.z)))*f/n*uAt.w)
vec3 H=turn(t,0.),V=vec3(0,0,1);
float run=c==${POST}||c>=${POLE}?RUN(V):c==${WALL}?sqrt(RUN(H)*RUN(V)):c==${LAKE}||c==${MASS}?s*sqrt(max(uCam.z*f,.02)):RUN(H);
run=log2(max(run,1e-6))-A.y;
l*=clamp(q+run+1.+(hot?HOT.z:0.),0.,1.);
if(l<.004)return;
if(road||c==${MASS})l*=clamp(exp2(run)*(road?uStep:DUST),1.,1.7);
if(uRev.z>=0.){float r=length(d-uRev.xy);l*=(1.-smoothstep(uRev.z-uRev.w,uRev.z-uRev.w*.4,r))*(1.+WAVE*smoothstep(uRev.z-uRev.w*2.5,uRev.z-uRev.w,r));}
float mx=road?uMix.y:c==${MASS}?smoothstep(.055,.1,s):uMix.x;bool body=form||c==${TALL}||c==${MASS};
if(uMix.z>.5){if(!hot){l*=mx;if(body)l*=1.-smoothstep(uRim.z*rimOf(up,uEdge),uRim.z,length(d-uRim.xy));}}
else for(int i=0;i<3;i++)if(uHole[i].z>0.)l*=1.-mx*(1.-smoothstep(uHole[i].z*(body?rimOf(c==${TALL}?90.:0.,uEdge):.95),uHole[i].z,length(d-uHole[i].xy)));
uint r=(a.x*7919u)^(a.y*104729u)^(a.z*3079u);r=(r^(r>>13))*1274126177u;
l*=A.z*(1.-A.w*float((r>>8)&255u)/255.)*(FOG.z+(1.-FOG.z)*exp(-max(0.,n/uView.x-FOG.x)*FOG.y*uE[c].w));
if(road)l*=1.+TRAIL*max(0.,1.-f);
float w=A.x*pow(f,GROW)*uSize,k=uB[c].w;vec3 col=uB[c].rgb;
if(hot){w*=HOT.x;l*=HOT.y*uOwn;col=WARM;k=HOT.w;}
else if(form){l*=mix(FORM.x*mix(.6,1.,smoothstep(.12,.45,s)),1.,smoothstep(4.,FORM.y,up))*(c>${EAVE}?mix(1.,FORM.z,smoothstep(.95,1.7,f)):1.)*(1.+lit);col=mix(col*CAP.z,WARM,min(.45,lit));}
else if(c!=${POLE})col*=wet?CAP.y:c==${TALL}?CAP.z:CAP.x;
if(w<THIN){l*=w*w/(THIN*THIN);w=THIN;}
l=min(l,1.);
vec4 at=lift(P,n);if(!hot)l*=1.-corner(at.xy/n);
if(uBox.z>0.){vec2 e=1.-smoothstep(.62,.97,abs(d-uBox.xy)/uBox.zw);l*=e.x*e.y;}
if(l<.004)return;
gl_Position=at;vS=vec4(k>0.?w*6.+2.:w*2.+2.,w,hot?k:-k,${LOOK.dot.soft});gl_PointSize=vS.x;vC=vec4(col,l);
}`
const SPOT = `in vec4 vC;flat in vec4 vS;out vec4 o;
void main(){float d=length(gl_PointCoord-.5)*vS.x,a=1.-smoothstep(vS.y*(1.-vS.w)-.5,vS.y+.5,d);
vec3 c=vC.rgb;if(vS.z!=0.){float g=max(0.,1.-2.*d/vS.x),k=max(a,abs(vS.z)*g*g);if(vS.z<0.)c=min(vec3(1),c*mix(CHILL,vec3(1),a/max(k,1e-4)));a=k;}
a*=vC.a;if(a<.003)discard;o=vec4(c*a,a);}`
/** 楼面近黑，远处化进空气，朝场馆的一面接一点光。场馆揭掉屋顶和近墙 */
const FACE = `layout(location=0) in vec4 a;uniform float uIn,uEdge,uLit,uOwn;uniform vec4 uRim;out vec4 vP,vD;
void main(){vec2 d=uAt.xy+a.xy*uAt.z;float up=a.z,g=1.,hot=a.w>1.5?uLit:0.;
if(uRev.z>=0.){g=1.-smoothstep(uRev.z-uRev.w*.85,uRev.z-uRev.w*.3,length(d-uRev.xy));up*=g;}
if(hot<.5)g*=1.-smoothstep(uRim.z*rimOf(a.z,uEdge),uRim.z,length(d-uRim.xy));
vec3 P=turn(d,up*uAt.w);float n=nearOf(P);gl_Position=lens(P,n);vP=vec4(P,n);
g*=clamp((uAt.w*uView.x/n*(1.+EARLY.y*smoothstep(35.,90.,a.z))-DARK.z)/(DARK.w-DARK.z),0.,1.);vD=vec4(d,g*uIn*mix(1.,uOwn,step(.5,hot)),hot);}`
const FILL = `in vec4 vP,vD;out vec4 o;
void main(){if(vD.z<.3)discard;vec3 N=normalize(cross(dFdx(vP.xyz),dFdy(vP.xyz)));if(dot(N,vec3(0,uCam.w,uCam.z)*uView.x-vP.xyz)<0.)N=-N;
bool top=N.z>.7;if(vD.w>.5&&(top||dot(N,turn(vD.xy-uPool.xy,0.))>0.))discard;
float air=deep(vP.w),t=max(air,1.-smoothstep(.05,.24,uAt.w*uView.x/vP.w)),g=pool(vD.xy);vec3 a=mix(NEAR,FAR,air)*(1.-.45*corner(gl_FragCoord.xy/(uView.yz*uView.w)*2.-1.)),c=a*mix(top?DARK.y:DARK.x,1.,t);
c+=WARM*g*(top?.35:.9*max(0.,dot(N,turn(normalize(uPool.xy-vD.xy+1e-3),0.))));
o=vec4(mix(a+WARM*g,c,vD.z)+grain(gl_FragCoord.xy),1);}`
const FULL = `void main(){gl_Position=vec4(gl_VertexID==1?3:-1,gl_VertexID==2?3:-1,0,1);}`
const LAND = `out vec4 o;
void main(){vec2 q=gl_FragCoord.xy/(uView.yz*uView.w)*2.-1.,s=q*uView.yz*.5;float D=uView.x,k=uCam.z*D-s.y*uCam.w,n=D*40.,g=0.;
if(k>D*.05){float Y=-s.y*D/k;n=D-Y*uCam.w;float X=s.x*n/D;g=pool(vec2(X*uCam.x+Y*uCam.y,Y*uCam.x-X*uCam.y));}
o=vec4(mix(NEAR,FAR,deep(n))*(1.-.45*corner(q))+WARM*g+grain(gl_FragCoord.xy),1);}`
const FOLK = `layout(location=0) in vec4 a;layout(location=1) in float z;uniform vec4 uTone[4],uSet;out vec4 vC;flat out vec4 vS;
void main(){vec3 P=turn(a.xy,a.z*uAt.w);float n=nearOf(P);gl_Position=vec4(2,2,2,1);gl_PointSize=1.;vC=vec4(0);vS=vec4(1);
if(n<uView.x*.05||z<=0.)return;
float w=uSet.x*z*pow(uView.x/n,GROW),l=uSet.y;vec4 t=uTone[int(a.w)&3];if(w<THIN){l*=w*w/(THIN*THIN);w=THIN;}
gl_Position=lift(P,n);vS=vec4(t.w>0.?w*6.+2.:w*2.+2.,w,t.w,uSet.z);gl_PointSize=vS.x;vC=vec4(t.rgb,l);}`

/** 铺点时一口气最多干几毫秒 */
const SLICE = 12

/** 一格：点从 at 起，疏密号不低于 q 的有 upto[q] 个；三角形从 tri 起 tris 个 */
type Cell = { p: [number, number]; size: number; top: number; at: number; upto: Uint32Array; tri: number; tris: number }
type Pack = { cells: Cell[]; dots: Uint16Array; verts: Float32Array; idx: Uint32Array }
type GPU = { pts: WebGLVertexArrayObject; tri: WebGLVertexArrayObject; own: WebGLBuffer[] }
/** 街区有 mid 中心、reach 半径；全城有 box 中心和半宽，边上化开 */
type Layer = Pack & { id: string; mid?: [number, number]; reach?: number; box?: number[]; gl?: GPU }
/** 着色器程序，叫它就是设一个 uniform */
type Prog = { (name: string, ...v: number[]): void; p: WebGLProgram }
/** 世界坐标 → 离画面中心几像素 */
const from =
  ({ x, y, k }: Camera) =>
  (p: ArrayLike<number>) => [(p[0] - x) * k, (p[1] - y) * k]
const turns = ({ rot, pitch }: Camera) => [rot, pitch].flatMap((a) => [Math.cos((a * PI) / 180), sin((a * PI) / 180)])

export class Cloud {
  ok = false
  onReady: (() => void) | null = null
  /** 省电档，触屏默认开 */
  lite = false
  layers: Layer[] = []
  canvas: HTMLCanvasElement
  gl: WebGL2RenderingContext | null = null
  stat = { dots: 0, calls: 0 }
  private prog: Record<'dots' | 'face' | 'folk' | 'land', Prog> | null = null
  private folk: { v: WebGLVertexArrayObject; b: WebGLBuffer; a: Float32Array } | null = null
  private cam: Camera | null = null
  private dpr = 1
  private asked = new Map<string, Promise<void>>()
  private dead = false
  private now = ''
  /** 上一次点亮的是哪个场馆 */
  private hot: string | null | undefined
  /** 软光：中心和亮度 */
  private glow = [0, 0, 0]

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    try {
      this.gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' })
      this.lite = matchMedia('(pointer: coarse)').matches
    } catch {}
    if (!this.gl) return
    canvas.addEventListener('webglcontextlost', this.lost)
    canvas.addEventListener('webglcontextrestored', this.back)
    this.start()
  }
  private lost = (e: Event) => {
    e.preventDefault()
    this.ok = false
    this.cam = null
    for (const l of this.layers) l.gl = undefined
  }
  private back = () => {
    this.start()
    if (this.ok) this.onReady?.()
  }
  private start() {
    const gl = this.gl!,
      top = head()
    if (this.dead || gl.isContextLost()) return
    const make = (...src: string[]): Prog => {
      const p = gl.createProgram()!,
        seen: Record<string, WebGLUniformLocation | null> = {}
      src.forEach((s, i) => {
        const o = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!
        gl.shaderSource(o, top + s)
        gl.compileShader(o)
        gl.attachShader(p, o)
        gl.deleteShader(o)
      })
      gl.linkProgram(p)
      return Object.assign(
        (name: string, ...v: number[]) =>
          (gl as any)[`uniform${v.length}f`]((seen[name] ??= gl.getUniformLocation(p, name)), ...v),
        { p },
      )
    }
    const all = { dots: make(DOTS, SPOT), face: make(FACE, FILL), folk: make(FOLK, SPOT), land: make(FULL, LAND) }
    for (const { p } of Object.values(all))
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        return console.warn(
          '点云的着色器编不过',
          gl.getProgramInfoLog(p),
          ...gl.getAttachedShaders(p)!.map((o) => gl.getShaderInfoLog(o)),
        )
    const b = gl.createBuffer()!
    this.prog = all
    this.folk = { v: this.vao(b, [4, 1]), b, a: new Float32Array(0) }
    this.ok = true
    for (const l of this.layers) this.upload(l)
  }
  /** size 是每个浮点属性占几格；空的是四个整数 */
  private vao(b: WebGLBuffer, size: number[], idx: WebGLBuffer | null = null) {
    const gl = this.gl!,
      v = gl.createVertexArray()!
    gl.bindVertexArray(v)
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    if (!size.length) gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 8, 0)
    size.forEach((n, i) => gl.vertexAttribPointer(i, n, gl.FLOAT, false, 4 * (size[0] + (size[1] ?? 0)), 16 * i))
    for (let i = 0; i < max(1, size.length); i++) gl.enableVertexAttribArray(i)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx)
    gl.bindVertexArray(null)
    return v
  }
  private upload(l: Layer) {
    const gl = this.gl!
    if (!this.ok || l.gl) return
    const own = [l.dots, l.verts, l.idx].map((data, i) => {
      const b = gl.createBuffer()!,
        to = i > 1 ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER
      gl.bindBuffer(to, b)
      gl.bufferData(to, data, gl.STATIC_DRAW)
      return b
    })
    l.gl = { pts: this.vao(own[0], []), tri: this.vao(own[1], [4], own[2]), own }
  }

  /** 形状变成点，存成一层，同名的换掉。写了 mid 和 reach 就是街区 */
  async add(id: string, s: Shapes, mid?: [number, number], reach?: number) {
    const bag = new Bag(mid ? TILE / 4 : TILE),
      S = LOOK.step,
      g = s.mass
    // 干一小会儿让一下，不卡页面。机器忙、让出去半天才轮到，下一回就多干一会儿，不然总也铺不完
    let due = performance.now() + SLICE
    const each = async <A>(list: A[] | undefined, put: (a: A, i: number) => void) => {
      let i = 0
      for (const a of list ?? []) {
        put(a, i++)
        const was = performance.now()
        if (was < due) continue
        await new Promise((r) => setTimeout(r))
        const now = performance.now()
        due = now + max(SLICE, (now - was) / 3)
      }
    }
    await each(s.roads, (r) => bag.line(flat(r.p), r.c, mid ? S.near : S.road))
    await each(s.rails, (r) => bag.line(flat(r), RAIL, S.rail, false))
    await each(s.rivers, (r) => bag.line(flat(r), SHORE, S.water))
    await each(s.lakes, (l) => bag.lake(l.map(flat), S.water))
    await each(s.blocks, (b) => bag.block(flat(b.p), b.h, b.hot ? 1 : 0))
    await each(s.poles, ({ x, y, h }) => {
      for (let j = 0; j < 64; j++) bag.dot(x, y, (h * j) / 63, POLE, 31)
    })
    await each(s.tall, ({ x, y, h }) => {
      for (let j = 1; j <= 16; j++) bag.dot(x, y, (h * j) / 16, TALL, j > 15 ? 31 : rank((h / 16) * 2 ** ctz(j)))
    })
    await each(g && [...g.rows], (v, i) => v !== '0' && bag.mass(g!, i))
    if (this.dead) return
    this.drop(id)
    const l: Layer = { id, ...pack(bag), mid, reach }
    if (g) {
      const a = world(g.x0, g.y0),
        b = world(g.x0 + g.nx * g.cell, g.y0 + (g.rows.length / g.nx) * g.cell)
      l.box = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / 2, (a[1] - b[1]) / 2]
    }
    // 街区留够了丢最早的，正看着的不动
    const near = this.layers.filter((o) => o.reach),
      over = near.length + 1 - LOOK.keep[+this.lite]
    if (reach)
      for (const o of near.filter((o) => o.id !== this.now).slice(0, max(0, over))) {
        this.drop(o.id)
        this.asked.delete(o.id)
      }
    this.layers.push(l)
    this.upload(l)
    this.onReady?.()
  }
  private drop(id: string) {
    const gl = this.gl
    for (const { gl: g } of this.layers.filter((l) => l.id === id))
      if (gl && g) {
        g.own.forEach((b) => gl.deleteBuffer(b))
        gl.deleteVertexArray(g.pts)
        gl.deleteVertexArray(g.tri)
      }
    this.layers = this.layers.filter((l) => l.id !== id)
  }

  /** 已经有东西可看了 */
  get drawn() {
    return this.layers.length > 0
  }
  /** 正点着的街区和全城都齐了没有 */
  get full() {
    return ['city', this.hot].every((id) => !id || !SRC[id] || this.layers.some((l) => l.id === id))
  }
  /** 全城。缺哪份就少画哪份，再叫会重取 */
  city() {
    return this.once('city', async () => {
      const [water, rail, d] = await Promise.all(['water', 'rail', 'city'].map(get))
      await this.add('city', cityOf(water, rail, d))
      if (!water || !rail || !d) throw 0
    })
  }
  /** 场馆周围的街区。自己挑的地方没有街区数据，就拿全城那份里 at 周围的顶上，铺得和街区一样密 */
  venue(id: string, at: [number, number]) {
    return this.once(id, async () => {
      if (!SRC[id]) {
        const [water, rail, d] = await Promise.all(['water', 'rail', 'city'].map(get))
        if (!d) throw 0
        return this.add(id, around(cityOf(water, rail, d), at, 3050), at, 3.05 * KM)
      }
      const d = await get(id)
      if (!d) throw 0
      await this.add(id, venueOf(d, HIGH[id]), world(d.origin[0], d.origin[1]), 3.05 * KM)
    })
  }
  private once(id: string, load: () => Promise<void>): Promise<void> {
    let p = this.asked.get(id)
    if (!p) this.asked.set(id, (p = this.gl ? load().catch(() => void this.asked.delete(id)) : Promise.resolve()))
    return p
  }

  resize(w: number, h: number, dpr: number) {
    this.dpr = this.lite ? min(dpr, LOOK.lite.dpr) : dpr
    const W = max(1, round(w * this.dpr)),
      H = max(1, round(h * this.dpr))
    if (this.canvas.width !== W) this.canvas.width = W
    if (this.canvas.height !== H) this.canvas.height = H
  }

  private use(g: Prog, c: Camera, reveal = -1, o = [c.x, c.y]) {
    const { pool } = LOOK,
      m = M * c.k,
      R = reveal < 0 ? -1 : reveal * m
    this.gl!.useProgram(g.p)
    g('uCam', ...turns(c))
    g('uView', c.dist, c.w, c.h, this.dpr)
    g('uPool', ...from(c)(this.glow), max(pool.least, pool.r * m), this.glow[2])
    g('uRev', ...from(c)(o), R, max(1, R * LOOK.reveal[0]))
  }
  /** 这一格在画面里就回最近处放大几倍 */
  private sees(c: Camera, { p, top, size }: Cell, [cr, sr, cp, sp]: number[]) {
    let near = Infinity,
      out = 15
    for (let i = 0; i < 8; i++) {
      // 楼会伸出格子一点
      const [dx, dy] = from(c)([p[0] + size * (i & 1 ? 1.08 : -0.08), p[1] + size * (i & 2 ? 1.08 : -0.08)])
      const X = (dx * cr - dy * sr) * c.dist * 2,
        Y = dx * sr + dy * cr,
        Z = i & 4 ? top * M * c.k : 0
      const n = c.dist - Y * sp - Z * cp,
        V = (Y * cp - Z * sp) * c.dist * 2
      near = min(near, n)
      out &= +(X < -n * c.w) | (+(X > n * c.w) << 1) | (+(V < -n * c.h) << 2) | (+(V > n * c.h) << 3)
    }
    return out ? 0 : c.dist / max(near, c.dist * 0.05)
  }

  draw(c: Camera, { over = 0, hot, own = 1, dim = 1, reveal, origin }: Opt = {}) {
    const { gl, prog: P, stat } = this
    stat.dots = stat.calls = 0
    this.cam = c
    this.hot = hot
    if (!gl || !this.ok || !P) return
    const { road, dot, lite, edge, swap: W } = LOOK,
      cs = turns(c),
      m = M * c.k
    const mix = ramp(m, W[0], W[1]),
      feather = edge[0] + (edge[1] - edge[0]) * ramp(m, 0.1, 0.5)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.depthMask(true)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    if (dim <= 0) return
    gl.depthFunc(gl.LEQUAL)
    // 叠着的街区只画点亮的或最近的
    const gap = (l: Layer, p: number[]) => hypot(l.mid![0] - p[0], l.mid![1] - p[1])
    const off = (l: Layer) => (l.id === hot ? -1 : gap(l, [c.x, c.y])),
      near: Layer[] = []
    for (const l of this.layers.filter((l) => l.reach).sort((a, b) => off(a) - off(b)))
      if (near.length < 3 && near.every((o) => gap(o, l.mid!) > o.reach! + l.reach!)) near.push(l)
    const seen: [Layer, Cell, number][] = []
    for (const l of this.layers)
      if (l.gl && (!l.reach || (near.includes(l) && (mix || l.id === hot))))
        for (const t of l.cells) {
          const f = this.sees(c, t, cs)
          if (f) seen.push([l, t, f])
        }
    this.now = near[0]?.id ?? ''
    const mid = near.find((l) => l.id === hot)?.mid
    const bare = !!mid && !SRC[hot!],
      B = LOOK.bare
    this.glow = mid ? [...mid, LOOK.pool.light * dim * (bare ? B.pool : 1)] : [c.x, c.y, 0]
    gl.disable(gl.DEPTH_TEST)
    if (over < 1) {
      gl.enable(gl.BLEND)
      gl.blendColor(0, 0, 0, 1 - over)
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ZERO)
      this.use(P.land, c)
      gl.bindVertexArray(null)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.disable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.enable(gl.DEPTH_TEST)
    const at = (t: Cell) => g('uAt', ...from(c)(t.p), (t.size / 65535) * c.k, m)
    const rim = (name: string, o?: Layer) => g(name, ...from(c)(o?.mid ?? [0, 0]), (o?.reach ?? 0) * c.k, 0)

    // 先把楼面写进深度，往后推一点，不盖自己的棱
    let g = P.face
    this.use(g, c, reveal, origin ?? near[0]?.mid)
    g('uIn', mix)
    g('uOwn', own)
    g('uEdge', feather)
    gl.colorMask(!over, !over, !over, !over)
    gl.enable(gl.POLYGON_OFFSET_FILL)
    gl.polygonOffset(2, 4)
    for (const [l, t, f] of seen) {
      if (!mix || !t.tris || f * m * LOOK.early < LOOK.face[2]) continue
      gl.bindVertexArray(l.gl!.tri)
      g('uLit', +(l.id === hot))
      rim('uRim', l)
      at(t)
      gl.drawElements(gl.TRIANGLES, t.tris, gl.UNSIGNED_INT, t.tri * 4)
      stat.calls++
    }
    gl.disable(gl.POLYGON_OFFSET_FILL)
    gl.colorMask(true, true, true, true)

    g = P.dots
    this.use(g, c, reveal, origin ?? near[0]?.mid)
    TONE.forEach(([col, size, every, light, a, b, vary, halo, fog], i) => {
      const thin = !this.lite ? 1 : i === LAKE || i === MASS || i === WALL ? lite.face : lite.line
      const up = bare ? ramp(m, W[2], W[3]) : 0,
        line = i < SHORE
      const quiet =
        (i < SHORE ? road.city + (1 - road.city) * ramp(log2(m), -5.6, -3.4) : 1) * (line ? 1 + (B.light - 1) * up : 1)
      g(`uA[${i}]`, (size / 2) * (line ? 1 + (B.size - 1) * up : 1), log2(every * thin), light * dim * quiet, vary)
      g(`uB[${i}]`, ...rgb(col), halo)
      g(`uE[${i}]`, a, b, road.wide[i] ?? 0, fog)
    })
    g('uOwn', own)
    g('uSize', this.dpr * (1 + (dot.close - 1) * ramp(log2(m), -5.6, -0.6)))
    g('uEdge', feather)
    for (let i = 0; i < 3; i++) rim(`uHole[${i}]`, near[i])
    gl.enable(gl.BLEND)
    gl.depthMask(false)
    const least = TIGHT * (this.lite ? min(lite.line, lite.face) : 1)
    let last: Layer | null = null
    for (const [l, t, f] of seen) {
      const n = t.upto[max(0, floor(2 * log2(least / (m * f * max(1, f) * 1.3)) - 2))] ?? 0
      if (!n) continue
      if (l !== last) {
        const on = l.reach || l.box ? 1 : 0,
          b = l.box ?? [0, 0, 0, 0]
        gl.bindVertexArray(l.gl!.pts)
        g('uLit', +(l.id === hot))
        g('uStep', l.reach ? LOOK.step.near : LOOK.step.road)
        g('uBox', ...from(c)(b), b[2] * c.k, b[3] * c.k)
        rim('uRim', l)
        g('uMix', on * mix, on * ramp(m, W[2], W[3]), l.reach ? 1 : 0)
        last = l
      }
      at(t)
      gl.drawArrays(gl.POINTS, t.at, n)
      stat.dots += n
      stat.calls++
    }
    gl.bindVertexArray(null)
  }
  /** 紧接着 draw() 画人，同一个镜头。街区里被楼挡，拉远不挡 */
  people(buf: ArrayLike<number>, n: number) {
    const { gl, cam: c, folk: F, prog: P } = this,
      L = LOOK.people,
      N = n * STRIDE
    if (!gl || !this.ok || !c || !F || !P || n < 1) return
    const m = M * c.k,
      g = P.folk,
      hide = ramp(log2(m), log2(L.hide[0]), log2(L.hide[1]))
    if (F.a.length < N) F.a = new Float32Array(ceil(N * 1.25))
    // 双精度里减去镜头，再交给显卡
    for (let i = 0; i < N; i++) F.a[i] = i % STRIDE > 1 ? buf[i] : (buf[i] - (i % STRIDE ? c.y : c.x)) * c.k
    this.use(g, c)
    g('uAt', 0, 0, 1, m)
    L.tones.forEach((t, i) => g(`uTone[${i}]`, ...rgb(t), this.lite ? 0 : L.halo))
    gl.enable(gl.BLEND)
    gl.depthMask(false)
    gl.bindVertexArray(F.v)
    gl.bindBuffer(gl.ARRAY_BUFFER, F.b)
    gl.bufferData(gl.ARRAY_BUFFER, F.a.subarray(0, N), gl.STREAM_DRAW)
    // 没挡的照画，挡住的按远近淡掉
    for (const [test, l] of hide
      ? [
          [gl.LEQUAL, 1],
          [gl.GREATER, 1 - hide],
        ]
      : [[gl.ALWAYS, 1]]) {
      if (!l) continue
      gl.depthFunc(test)
      g('uSet', (L.size / 2) * this.dpr * max(L.far, min(1.6, 1 + 0.2 * log2(m))), l, L.soft, 0)
      gl.drawArrays(gl.POINTS, 0, n)
    }
    gl.bindVertexArray(null)
  }

  dispose() {
    const { gl, folk, prog } = this
    this.dead = true
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    this.canvas.removeEventListener('webglcontextrestored', this.back)
    for (const l of this.layers) this.drop(l.id)
    if (gl && folk && prog) {
      for (const g of Object.values(prog)) gl.deleteProgram(g.p)
      gl.deleteBuffer(folk.b)
      gl.deleteVertexArray(folk.v)
    }
    this.prog = this.folk = this.cam = this.onReady = null
    this.ok = false
  }
}
/** 按格、按疏密号排好，一格只画前几个；本来就稀的几类往后排 */
export function pack(b: Bag): Pack {
  const count = new Uint32Array(b.cells.length * 32 + 1),
    dots = new Uint16Array(b.n * 4)
  const late = TONE.flatMap((t) => [1, LOOK.hot.dense].map((k) => floor(2 * log2(t[2] / k / TIGHT))))
  const slot = (i: number) => {
    const w = b.at[i * 4 + 3]
    return b.cell[i] * 32 + 31 - max(0, min(31, ((w >> 4) & 31) - late[(w & 15) * 2 + (w >> 15)]))
  }
  for (let i = 0; i < b.n; i++) count[slot(i) + 1]++
  for (let i = 1; i < count.length; i++) count[i] += count[i - 1]
  const start = count.slice(),
    verts = new Float32Array(b.cells.reduce((n, c) => n + c.v.length, 0)),
    idx: number[] = []
  for (let i = 0; i < b.n; i++) for (let j = start[slot(i)]++ * 4, k = 0; k < 4; k++) dots[j + k] = b.at[i * 4 + k]
  let v = 0
  const cells = b.cells.map((c, k): Cell => {
    const at = count[k * 32],
      tri = idx.length
    verts.set(c.v, v)
    for (const i of c.i) idx.push(i + v / 4)
    v += c.v.length
    return {
      p: [c.x, c.y],
      size: b.T,
      top: c.top,
      at,
      upto: Uint32Array.from({ length: 32 }, (_, q) => count[k * 32 + 32 - q] - at),
      tri,
      tris: c.i.length,
    }
  })
  return { cells, dots, verts, idx: Uint32Array.from(idx) }
}
