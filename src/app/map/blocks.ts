/** 没接高德时，近景里的街区：楼、路、水面、绿地、地铁走向和路名，还有从场馆走到站口的路。
 *  数据一个场馆一份，用到才加载；镜头和高德三维视图是同一个（camera.ts） */
import { night } from '../text/theme.ts'
import { lens, type Camera } from './camera.ts'
import { poly, world, type Poly, type Pt } from './geo.ts'
import { KM } from './people.ts'

/** 往东、往南、离地多少米 */
type Spot = [x: number, y: number, z: number]
/** 画面上的一块：左、上、右、下 */
type Box = [number, number, number, number]
/** 场馆在数据里的写法，单位分米，见 geo_build_blocks.py 的 hall_shape */
interface HallPack {
  c: number[]
  rings?: number[][]
  skin?: number[][][]
  lines?: string
  bowl: number[][]
}
interface Pack {
  at: number[]
  halls: Record<string, HallPack>
  walks: Record<string, Record<string, string>>
  box: string
  tall: string
  roads: string[]
  water: string
  green: string
  plaza: string
  rail: string[][]
  names: Record<string, string[]>
  along: Record<string, string>
}
const files: Record<string, () => Promise<{ default: unknown }>> = {
  olympic: () => import('../../../data/app/blocks/olympic.json'),
  gongti: () => import('../../../data/app/blocks/gongti.json'),
  wukesong: () => import('../../../data/app/blocks/wukesong.json'),
  shoudu: () => import('../../../data/app/blocks/shoudu.json'),
}
/** 鸟巢和国家体育馆挨着，合用一份 */
const fileOf: Record<string, string> = { birdnest: 'olympic', guoti: 'olympic' }

/** 一米在世界坐标里多长 */
const M = KM / 1000

// ───────── 拆开数据 ─────────
/** 一个字符是 0 到 89：从 # 往后数，跳过 < 和反斜杠 */
const CODE = new Uint8Array(128)
for (let c = 35, i = 0; i < 90; c++) if (c !== 60 && c !== 92) CODE[c] = i++
/** 坐标占两个字符；一串点里，后面每个点写和上一个点差几米，差得多的是 88 后面再跟两个，89 收尾 */
class Reader {
  private i = 0
  private s: string
  constructor(s: string) {
    this.s = s
  }
  get more() {
    return this.i < this.s.length
  }
  one() {
    return CODE[this.s.charCodeAt(this.i++)]
  }
  two() {
    return this.one() * 90 + this.one() - 4050
  }
  /** 高度两米一档，高过 175 米的另写 */
  height() {
    const a = this.one()
    return a === 88 ? this.two() : a * 2
  }
  step(a = this.one()) {
    return a === 88 ? this.two() : a - 44
  }
  line(): Pt[] {
    let x = this.two(),
      y = this.two()
    const out: Pt[] = [[x, y]]
    for (let a = this.one(); a !== 89; a = this.one()) out.push([(x += this.step(a)), (y += this.step())])
    return out
  }
  /** 一条立体的线：每个点离圆心 cx、cy 多远，离地多高，都是分米 */
  wire(cx: number, cy: number): Spot[] {
    return Array.from({ length: this.one() }, () => [cx + this.two() / 10, cy + this.two() / 10, this.two() / 10])
  }
  /** 长方形：一个角、一条长边、宽 */
  box(): Pt[] {
    const x = this.two(),
      y = this.two(),
      a = this.step(),
      b = this.step(),
      k = this.one() / Math.hypot(a, b)
    return [
      [x, y],
      [x + a, y + b],
      [x + a - b * k, y + b + a * k],
      [x - b * k, y + a * k],
    ]
  }
}
/** 一串里接着写的好多个，挨个读完 */
function all<T>(s: string, one: (r: Reader) => T): T[] {
  const r = new Reader(s),
    out: T[] = []
  while (r.more) out.push(one(r))
  return out
}
const area = (r: number[][]) =>
  r.reduce((s, p, i) => {
    const q = r[(i + 1) % r.length]
    return s + p[0] * q[1] - q[0] * p[1]
  }, 0)
/** 全都朝同一个方向绕：叠在一起不会互相抵掉，也好判断一面墙是不是背着镜头 */
const turned = <T extends number[]>(r: T[]): T[] => (area(r) < 0 ? [...r].reverse() : r)
/** 一堆点外面的一圈：朝一圈方向各找最远的一点，连起来就是。绕的方向和 turned 一样 */
const hull = (pts: Pt[]): Pt[] =>
  Array.from({ length: pts.length && 120 }, (_, i) => {
    const u = Math.cos((i * Math.PI) / 60),
      v = Math.sin((i * Math.PI) / 60)
    return pts.reduce((a, b) => (b[0] * u + b[1] * v > a[0] * u + a[1] * v ? b : a))
  }).filter((p, i, a) => p !== a[(i || a.length) - 1])
/** 一批平放的多边形，点都摊在一个数组里 */
interface Flat {
  xy: Float32Array
  /** 每个从第几个点开始 */
  from: number[]
  /** 圆心和半径，用来判断在不在画面里 */
  ball: Float32Array
  /** 路有多宽 */
  wide: number[]
}
function flat(rings: Pt[][], wide: number[] = []): Flat {
  const xy = new Float32Array(rings.reduce((a, r) => a + r.length, 0) * 2),
    ball = new Float32Array(rings.length * 3),
    from = [0]
  let i = 0
  rings.forEach((r, k) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity
    for (const [x, y] of turned(r)) {
      xy[i++] = x
      xy[i++] = y
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
    ball.set([(x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2], k * 3)
    from.push(i / 2)
  })
  return { xy, from, ball, wide }
}
/** 从 a 指向 b，长度是 1 */
const way = (a: ArrayLike<number>, b: ArrayLike<number>): Pt => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]
}
/** 把拐角抹圆：每个拐角切成两个，八边形就成了十六边形。湖岸、环岛、匝道存的是折线，不抹的话近看是一截一截的。
 *  急拐弯本来就是尖的，不动 */
const round = (p: Pt[], most: number, closed = false): Pt[] =>
  p.flatMap((b, i) => {
    const a = p[i - 1] ?? (closed ? p[p.length - 1] : b),
      c = p[i + 1] ?? (closed ? p[0] : b),
      [u, v] = [way(a, b), way(b, c)],
      same = u[0] * v[0] + u[1] * v[1],
      d = Math.min(most, 0.29 * Math.hypot(b[0] - a[0], b[1] - a[1]), 0.29 * Math.hypot(c[0] - b[0], c[1] - b[1]))
    if (same < 0.2 || same > 0.99) return [b]
    return [
      [b[0] - u[0] * d, b[1] - u[1] * d],
      [b[0] + v[0] * d, b[1] + v[1] * d],
    ]
  })
/** 沿着一条线，每隔不到 step 米取一个点 */
const dotsOn = (p: Pt[], step: number): Pt[] =>
  p.flatMap((b, i) => {
    const a = p[i - 1] ?? b,
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    return Array.from({ length: n }, (_, k): Pt => {
      const u = (k + 1) / n
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
    })
  })
/** 把一条线撑成有宽度的带子，投影以后自然近宽远窄。两头各多伸出半个宽度，路口才接得上 */
function ribbon(p: Pt[], wide: number): Pt[] {
  const left: Pt[] = [],
    right: Pt[] = [],
    w = wide / 2
  p.forEach((q, i) => {
    const u = way(p[i ? i - 1 : 0], p[i || 1]),
      v = i + 1 < p.length ? way(q, p[i + 1]) : u,
      n = way([0, 0], [-u[1] - v[1], u[0] + v[0]]),
      // 拐角处按斜接的长度伸出去，太尖的收住
      s = w / Math.max(0.5, n[1] * u[0] - n[0] * u[1]),
      e = i ? (i + 1 < p.length ? 0 : w) : -w,
      x = q[0] + u[0] * e,
      y = q[1] + u[1] * e
    left.push([x + n[0] * s, y + n[1] * s])
    right.push([x - n[0] * s, y - n[1] * s])
  })
  return [...left, ...right.reverse()]
}

interface Hall {
  /** 一圈圈点：墙脚、檐口，再往里收到屋顶的开口 */
  skin: Spot[][]
  /** 屋架的线；没有的，画一圈圈点之间的肋 */
  lines: Spot[][]
  /** 墙上的斜撑往旁边错开几个点；0 是竖着的窗格 */
  lean: number
  /** 从开口看进去：看台从里到外几圈，和场地四角 */
  seats: Spot[][]
  pitch: Spot[]
  /** 屋顶本来是盖上的：揭开看里面，只留边框和屋架 */
  roofed: boolean
}
function hallOf(d: HallPack): Hall {
  const [cx, cy] = d.c.map((v) => v / 10),
    // 鸟巢和工体的看台是椭圆，方的馆近似一圈圆角的方，还跟着馆转几度
    [[p0, q0, z0], [p1, q1, z1], [hw, hl], [square, turn] = [2, 0]] = d.bowl,
    cos = Math.cos((turn * Math.PI) / 180),
    sin = Math.sin((turn * Math.PI) / 180),
    place = (x: number, y: number, z: number): Spot => [
      cx + (x * cos - y * sin) / 10,
      cy + (x * sin + y * cos) / 10,
      z / 10,
    ],
    /** 一圈：横竖两个半径，东西头和南北头的高度 */
    oval = ([p, q, ew, ns]: number[]) =>
      turned(
        Array.from({ length: 72 }, (_, i) => {
          const [u, v] = [Math.cos, Math.sin].map((f) => f((i * Math.PI) / 36)),
            [x, y] = [u, v].map((a) => Math.sign(a) * Math.abs(a) ** (2 / square))
          return place(p * x, q * y, ew * u * u + ns * v * v)
        }),
      )
  return {
    skin: d.rings?.map(oval) ?? d.skin!.map((r) => turned(r.map((p) => p.map((v) => v / 10) as Spot))),
    lines: d.lines ? all(d.lines, (r) => r.wire(cx, cy)) : [],
    lean: d.rings && d.lines ? 3 : 0,
    seats: [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const z = z0 + (z1 - z0) * f
      return oval([p0 + (p1 - p0) * f, q0 + (q1 - q0) * f, z, z])
    }),
    pitch: turned([place(-hw, -hl, 0), place(hw, -hl, 0), place(hw, hl, 0), place(-hw, hl, 0)]),
    roofed: !d.rings,
  }
}

/** 挨着的十来个点一组，和围住它们的圆 */
interface Watch {
  x: number
  y: number
  r: number
  dots: Spot[]
}
const watchOf = (all: Spot[]): Watch[] =>
  Array.from({ length: Math.ceil(all.length / 12) }, (_, i) => {
    const dots = all.slice(i * 12, i * 12 + 12),
      [x, y] = [0, 1].map((e) => dots.reduce((a, p) => a + p[e], 0) / dots.length)
    return { x, y, r: Math.max(...dots.map((p) => Math.hypot(p[0] - x, p[1] - y))), dots }
  })
interface Town {
  /** 原点的世界坐标 */
  o: Pt
  /** 楼的外墙，和每幢从多高到多高。场馆也各算一幢，接在最后，写的是它外面的一圈 */
  walls: Flat
  lo: number[]
  hi: number[]
  /** 接在最后的那几幢各是哪个场馆 */
  homes: string[]
  /** 每面墙朝着光还是背着光，四档 */
  tone: Uint8Array
  /** 每面墙朝外的方向和位置。凹进去的墙隔不开别的楼，位置写成无穷远 */
  face: Float32Array
  /** 每个墙脚和墙顶落在画面的哪里，画一次算一次 */
  spots: Float32Array
  /** 搭在别的楼上面的塔楼，跟着底下那幢一起排前后 */
  host: number[]
  /** 楼的影子 */
  shade: Flat
  roads: Flat[]
  water: Flat
  green: Flat
  plaza: Flat
  rail: { color: string; path: Pt[] }[]
  /** 路名，和它那条路上每八米一个点 */
  signs: Record<string, { name: string; dots: Pt[] }[]>
  halls: Record<string, Hall>
  walks: Record<string, Record<string, Poly>>
  /** 人走的路，每十米一个点 */
  paths: Record<string, Pt[][]>
  /** 不能被楼挡住的地方：人走的路，场馆的开口 */
  watch: Record<string, Watch[]>
  /** 数据收到哪里为止：几个圆 */
  discs: Spot[]
}
/** 光从西南边来 */
const SUN = [-0.55, 0.84]
/** 从 a 到 b 的这面墙有多朝着光，-1 到 1 */
const lit = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1]
  return (dy * SUN[0] - dx * SUN[1]) / (Math.hypot(dx, dy) || 1)
}
/** 楼投在地上的影子有多长，越高越长 */
const long = (h: number) => Math.min(h * 0.3, 24)
/** 楼投在地上的影子：背着光的墙脚顺着光挪出去，别的墙脚不动 */
function shadeOf(ring: Pt[], h: number): Pt[] {
  const r = turned(ring),
    [x, y] = SUN.map((v) => -v * long(h)),
    away = r.map((a, i) => {
      const b = r[(i + 1) % r.length]
      return (b[1] - a[1]) * x > (b[0] - a[0]) * y
    })
  return r.flatMap((p, i) => {
    const before = away[(i || r.length) - 1],
      q: Pt = [p[0] + x, p[1] + y]
    return before === away[i] ? [before ? q : p] : before ? [q, p] : [p, q]
  })
}
const mapOf = <A, B>(o: Record<string, A>, f: (a: A) => B): Record<string, B> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]))
function unpack(d: Pack): Town {
  const o = world(d.at[0], d.at[1]),
    lines = (s: string) => all(s, (r) => r.line()),
    rings: Pt[][] = [],
    lo: number[] = [],
    hi: number[] = [],
    host: number[] = []
  all(d.box, (r) => {
    host.push(rings.length)
    lo.push(0)
    hi.push(r.height())
    rings.push(r.box())
  })
  all(d.tall, (r) => {
    const h = r.height()
    // 开头是 0 的搭在前一幢上面，后面写从多高到多高
    host.push(h ? rings.length : host[host.length - 1])
    lo.push(h ? 0 : r.height())
    hi.push(h || r.height())
    rings.push(r.line())
  })
  const halls = mapOf(d.halls, hallOf),
    walks = mapOf(d.walks, (w) => mapOf(w, (s) => lines(s)[0])),
    paths = mapOf(walks, (w) => Object.values(w).map((l) => dotsOn(l, 10)))
  for (const { skin } of Object.values(halls)) {
    host.push(rings.length)
    lo.push(0)
    hi.push(Math.max(...skin.flat().map((p) => p[2])))
    rings.push(hull(skin[1].map(([x, y]) => [x, y])))
  }
  const walls = flat(rings),
    { xy, from } = walls,
    tone = new Uint8Array(xy.length / 2),
    face = new Float32Array(tone.length * 3)
  for (let k = 0; k < rings.length; k++)
    for (let i = from[k]; i < from[k + 1]; i++) {
      const j = i + 1 < from[k + 1] ? i + 1 : from[k],
        dx = xy[j * 2] - xy[i * 2],
        dy = xy[j * 2 + 1] - xy[i * 2 + 1],
        n = Math.hypot(dx, dy),
        u = dy / n,
        v = -dx / n,
        at = u * xy[i * 2] + v * xy[i * 2 + 1],
        sun = u * SUN[0] + v * SUN[1]
      let out = -Infinity
      for (let e = from[k]; e < from[k + 1]; e++) out = Math.max(out, u * xy[e * 2] + v * xy[e * 2 + 1] - at)
      face.set([u, v, out < 0.3 ? at : Infinity], i * 3)
      // 这样分，拐成直角的两面墙总差着一档，楼角才看得出来
      tone[i] = Math.abs(sun) > Math.SQRT1_2 ? (sun > 0 ? 3 : 0) : sun > 0 ? 2 : 1
    }
  return {
    o,
    walls,
    lo,
    hi,
    homes: Object.keys(halls),
    tone,
    face,
    spots: new Float32Array(xy.length * 2),
    host,
    shade: flat(
      rings.map((r, k) => shadeOf(r, hi[k])),
      // 影子不到两像素长就不画，和太细的路一样
      hi.map((h) => long(h) / 2),
    ),
    roads: d.roads.map((s) => {
      const wide: number[] = []
      return flat(
        all(s, (r) => {
          const w = r.one()
          wide.push(w)
          return ribbon(round(r.line(), 30), w)
        }),
        wide,
      )
    }),
    water: flat(lines(d.water).map((r) => round(r, 40, true))),
    green: flat(lines(d.green).map((r) => round(r, 15, true))),
    plaza: flat(lines(d.plaza)),
    rail: d.rail.map(([, color, s]) => ({ color, path: lines(s)[0] })),
    signs: mapOf(d.names, (ns) => ns.map((name) => ({ name, dots: dotsOn(round(lines(d.along[name])[0], 60), 8) }))),
    halls,
    walks: mapOf(walks, (w) => mapOf(w, (l) => poly(l.map(([x, y]) => [o[0] + x * M, o[1] + y * M])))),
    paths,
    watch: Object.fromEntries(
      Object.entries(halls).map(([v, { skin }]) => [
        v,
        watchOf([
          ...paths[v].flat().map(([x, y]): Spot => [x, y, 1]),
          ...skin[skin.length - 1].filter((_, i, r) => i % Math.ceil(r.length / 16) === 0),
        ]),
      ]),
    ),
    discs: [
      ...Object.values(halls).map((h): Spot => [h.skin[0][0][0], h.skin[0][0][1], 2500]),
      ...Object.values(walks).flatMap((w) => Object.values(w).map((l): Spot => [...l[l.length - 1], 1200])),
    ],
  }
}

const towns = new Map<string, Town>(),
  coming = new Map<string, Promise<void>>()
/** 取这个场馆的街区。第一次用到才下载，取过的不再取 */
export function loadBlocks(venue: string): Promise<void> {
  const key = fileOf[venue] ?? venue,
    got = coming.get(key)
  if (got) return got
  // 只有五个场馆有街区；别处散场时，近景里没有楼
  if (!files[key]) return Promise.resolve()
  const p = files[key]().then((m) => void towns.set(key, unpack(m.default as Pack)))
  coming.set(key, p)
  // 断网取不到时，过五秒才再试：画一帧就问一次，不能一帧重取一次
  p.catch(() => setTimeout(() => coming.delete(key), 5000))
  return p
}
const townOf = (venue: string) => towns.get(fileOf[venue] ?? venue)
/** 从场馆外墙走到这一站站口的路，沿真实的步道和路边。世界坐标；还没加载、没有这一站时是 null */
export function walkLine(venue: string, station: string): Poly | null {
  return townOf(venue)?.walks[venue]?.[station] ?? null
}

// ───────── 颜色 ─────────
type Rgb = number[]
const rgb = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((x, i) => x + (b[i] - x) * t)
const css = (c: Rgb) => `rgb(${c.map(Math.round).join()})`
const LAND = rgb(night.land)
/** 从近到远分几档，最后一档就是地面的颜色 */
const HAZE = 12
/** 屋顶是第几种颜色，前面几种是墙 */
const ROOF = 4
/** 从地面的颜色往亮里提几成：底色换深换浅，楼和路跟着走，明暗的差别不变 */
const up = (t: number, to = '#8db2bf') => mix(LAND, rgb(to), t)
const paint = {
  green: css(up(0.05, '#3f9a55')),
  plaza: css(up(0.05)),
  /** 楼的影子 */
  shade: 'rgba(0,0,0,0.35)',
  /** 主路、次路、支路、步道 */
  roads: [0.25, 0.19, 0.13, 0.1].map((t) => css(up(t))),
  /** 墙，从背着光到朝着光，最后是屋顶 */
  walls: [0.035, 0.09, 0.165, 0.27, 0.125].map((t) =>
    Array.from({ length: HAZE }, (_, i) => css(mix(up(t), LAND, i / (HAZE - 1)))),
  ),
  /** 屋顶的细边，只描近处几档 */
  edge: [0, 1, 2, 3, 4].map((i) => css(mix(up(0.34), LAND, i / 6))),
}

export interface BlocksOpt {
  /** 镜头在动：路名、屋顶的细边和太小的东西先不画，也不存底，停下来再补 */
  moving?: boolean
  /** 标题、读数、站名占着的地方，路名不往那里写 */
  keepOut?: Box[]
}
/** 在画好的底上写路名，让开 keepOut */
type Names = (g: CanvasRenderingContext2D, keepOut: Box[]) => void
/** 镜头没动时用的一张底 */
let still: { cv: HTMLCanvasElement; key: string; names?: Names } | undefined

/** 画街区。画在 g 现在的变换里，左上角是原点，大小按镜头的 w、h。数据还没到时什么也不画，回 false，顺手去取 */
export function drawBlocks(g: CanvasRenderingContext2D, c: Camera, venue: string, opt: BlocksOpt = {}): boolean {
  const t = townOf(venue),
    moving = !!opt.moving
  if (!t) {
    void loadBlocks(venue).catch(() => {})
    return false
  }
  // 半透明地淡进来时，也得先画成一张再叠，不然楼后面的楼会透出来
  if ((moving && g.globalAlpha === 1) || typeof document === 'undefined') {
    const names = render(g, c, t, venue, moving)
    if (!moving) names(g, opt.keepOut ?? [])
    return true
  }
  const { a, b } = g.getTransform(),
    dpr = Math.hypot(a, b),
    key = JSON.stringify([venue, c, moving, dpr])
  still ??= { cv: document.createElement('canvas'), key: '' }
  if (still.key !== key) {
    still.key = key
    still.cv.width = Math.round(c.w * dpr)
    still.cv.height = Math.round(c.h * dpr)
    const s = still.cv.getContext('2d')!
    s.scale(dpr, dpr)
    still.names = render(s, c, t, venue, moving)
  }
  g.drawImage(still.cv, 0, 0, c.w, c.h)
  // 读数一变，占着的地方就变：路名每次重写，底不用重画
  if (!moving) still.names?.(g, opt.keepOut ?? [])
  return true
}

// ───────── 画 ─────────
/** 离镜头太近的不画，免得放得无限大 */
const NEAR = 0.16
/** 画面分成小格子，几像素一格：数楼和楼碰没碰着，记哪里不能写字 */
const CELL = 10
/** 镜头是一次投影，写得成一张矩阵：在画面中心附近取四个点问 lens，把矩阵解出来，后面几万个点直接乘，不用一个个去调它。
 *  投出来的是 [横×远近, 竖×远近, 远近]，远近的倒数就是放大倍数 */
function solve(c: Camera, o: Pt): number[] {
  const see = lens(c),
    at = (x: number, y: number, z: number) => {
      const [sx, sy, f] = see(c.x + x * M, c.y + y * M, z)
      return [sx / f, sy / f, 1 / f]
    },
    q = at(0, 0, 0),
    by = [at(10, 0, 0), at(0, 10, 0), at(0, 0, 10)],
    cx = (c.x - o[0]) / M,
    cy = (c.y - o[1]) / M
  return q.flatMap((v, i) => {
    const [x, y, z] = by.map((p) => (p[i] - v) / 10)
    return [x, y, z, v - x * cx - y * cy]
  })
}

/** 一个点在镜头里：横×远近、竖×远近、远近 */
const view = (m: number[], [x, y, z]: Spot): Spot => [
  m[0] * x + m[1] * y + m[2] * z + m[3],
  m[4] * x + m[5] * y + m[6] * z + m[7],
  m[8] * x + m[9] * y + m[10] * z + m[11],
]
/** 一个点落在画面的哪里 */
const cast = (m: number[], p: Spot): Pt => {
  const [x, y, d] = view(m, p)
  return [x / d, y / d]
}
/** 一个面，伸到镜头背后的部分剪掉，剩下的落在画面的哪里 */
const cut = (face: Spot[]): Pt[] =>
  face.flatMap((b, i) => {
    const a = face[(i || face.length) - 1],
      u = (NEAR - a[2]) / (b[2] - a[2]),
      out: Pt[] = b[2] > NEAR ? [[b[0] / b[2], b[1] / b[2]]] : []
    if (a[2] > NEAR !== b[2] > NEAR) out.unshift([0, 1].map((e) => (a[e] + (b[e] - a[e]) * u) / NEAR) as Pt)
    return out
  })
/** 一点在不在一圈里面 */
const within = (r: Pt[], x: number, y: number) =>
  r.reduce((inside, [bx, by], i) => {
    const [ax, ay] = r[(i || r.length) - 1]
    return ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !inside : inside
  }, false)
/** 每个格子的中间底下是什么：0 是地面，1 是楼，2 是场馆和人，路名不能写 */
interface Mask {
  at: Uint8Array
  cols: number
  rows: number
}
const maskOf = ({ w, h }: Camera): Mask => {
  const [cols, rows] = [w, h].map((v) => Math.ceil(v / CELL))
  return { at: new Uint8Array(cols * rows), cols, rows }
}
/** box 里的格子一个个问，中间那一点算数的记成 v */
function stamp({ at, cols, rows }: Mask, [x0, y0, x1, y1]: Box, v: number, on = (_x: number, _y: number) => true) {
  const from = (p: number) => Math.max(0, Math.ceil(p / CELL - 0.5)),
    to = (p: number, n: number) => Math.min(n - 1, Math.floor(p / CELL - 0.5))
  for (let y = from(y0); y <= to(y1, rows); y++)
    for (let x = from(x0); x <= to(x1, cols); x++) if (on((x + 0.5) * CELL, (y + 0.5) * CELL)) at[y * cols + x] = v
}
/** 场馆占着的地方不写字：字有十几像素大，四个角都要在轮廓外面 */
function stampHall(mask: Mask, ring: Pt[]) {
  if (!ring.length) return
  const [xs, ys] = [0, 1].map((e) => ring.map((p) => p[e]))
  stamp(mask, [Math.min(...xs) - 8, Math.min(...ys) - 8, Math.max(...xs) + 8, Math.max(...ys) + 8], 2, (x, y) =>
    [-8, 8].some((a) => [-8, 8].some((b) => within(ring, x + a, y + b))),
  )
}
/** 楼的一面：什么颜色，在画面上的一圈 */
type Side = [tone: number, ring: Pt[]]
/** 楼朝着镜头的几面，伸到镜头背后的部分剪掉 */
function slice(m: number[], { walls: { xy, from }, lo, hi, tone }: Town, k: number): Side[] {
  const n = from[k + 1] - from[k],
    at = (i: number, z: number) => {
      const j = (from[k] + (i % n)) * 2
      return view(m, [xy[j], xy[j + 1], z])
    },
    ids = Array.from({ length: n }, (_, i) => i),
    walls = ids.map(
      (i): Side => [tone[from[k] + i], cut([at(i, lo[k]), at(i + 1, lo[k]), at(i + 1, hi[k]), at(i, hi[k])])],
    ),
    roof: Side = [ROOF, cut(ids.map((i) => at(i, hi[k])))]
  return [...walls, roof].filter(([, r]) => area(r) > 0)
}
/** 场馆离镜头多远；有一角伸到镜头背后时回 0，不画了 */
function farOf(m: number[], { skin }: Hall): number {
  const all = skin.map((r) => r.map((p) => view(m, p)[2]))
  return Math.min(...all.flat()) > NEAR / 2 ? (Math.min(...all[0]) + Math.max(...all[0])) / 2 : 0
}

/** 只画场馆，叠在高德的底图上：高德立起来的楼是实心的，没有开口，看不见看台。还没加载时什么也不画 */
export function drawVenue(g: CanvasRenderingContext2D, c: Camera, venue: string) {
  const t = townOf(venue)
  if (!t) return
  const m = solve(c, t.o),
    d = farOf(m, t.halls[venue])
  if (d) drawHall(g, m, t.halls[venue], 0, (c.k * M) / d)
}
/** 只写路名，底下是点云时用。让开场馆和人走的路，不管别的楼挡不挡 */
export function drawNames(g: CanvasRenderingContext2D, c: Camera, venue: string, keepOut: Box[] = []) {
  const t = townOf(venue)
  if (!t) return
  const mask = maskOf(c)
  stampHall(mask, outline(c, venue))
  writeSigns(g, c, signsOf(solve(c, t.o), t, venue, c, mask), keepOut)
}
/** 场馆占着画面的哪一块，一圈外轮廓：走到它后面的人和路要挡掉。还没加载、伸到镜头背后时是空的 */
export function outline(c: Camera, venue: string): Pt[] {
  const t = townOf(venue)
  if (!t) return []
  const m = solve(c, t.o),
    hall = t.halls[venue]
  return farOf(m, hall) ? hull(hall.skin.flat().map((p) => cast(m, p))) : []
}

/** 看得见的一幢 */
interface Solid {
  k: number
  /** 中间、最近、最远离镜头多远 */
  d: number
  near: number
  far: number
  /** 占着画面的哪一块 */
  box: Box
  /** 有一角伸到镜头背后的，剪剩哪几面。整幢不画的话，转一下镜头它就凭空没了 */
  rest?: Side[]
  /** 按中间的远近排第几 */
  no: number
  /** 要等哪几幢先画 */
  wait: Solid[]
  done?: boolean
}
/** 从后往前排。多半按中间的远近排就对；两幢在画面上叠着、远近又交错时，找一面把它们隔得最开的墙：
 *  镜头在这面墙的外侧，外侧那幢就在前。eye 是镜头底下的那一点 */
function backToFront({ walls: { xy, from }, face, host }: Town, all: Solid[], eye: Spot): Solid[] {
  let gap = 0,
    ahead = true
  /** a 有没有一面墙，b 整个在它外面。离得最开的那面说了算：ahead 记 b 在不在前。反过来问时 swap 为真 */
  const split = (a: number, b: number, swap: boolean) => {
    for (let i = from[a]; i < from[a + 1]; i++) {
      const u = face[i * 3],
        v = face[i * 3 + 1],
        at = face[i * 3 + 2]
      let out = Infinity
      for (let e = from[b]; e < from[b + 1] && out > gap; e++)
        out = Math.min(out, u * xy[e * 2] + v * xy[e * 2 + 1] - at)
      if (!(out > gap)) continue
      gap = out
      ahead = u * eye[0] + v * eye[1] > at !== swap
    }
  }
  all.sort((a, b) => b.d - a.d || a.k - b.k)
  all.forEach((s, i) => (s.no = i))
  const left = [...all].sort((a, b) => a.box[0] - b.box[0])
  for (let p = 0; p < left.length; p++)
    for (let q = p + 1; q < left.length && left[q].box[0] < left[p].box[2]; q++) {
      const turn = left[p].no < left[q].no,
        a = turn ? left[p] : left[q],
        b = turn ? left[q] : left[p]
      if (a.box[1] > b.box[3] || a.box[3] < b.box[1]) continue
      // b 在前吗。同一幢楼的裙房和塔楼按数据里的先后
      ahead = true
      if (a.near < b.far && host[a.k] !== host[b.k]) {
        // 化简以后挨着的楼会叠上一点，一米半以内都算隔得开
        gap = -1.5
        split(host[a.k], host[b.k], false)
        split(host[b.k], host[a.k], true)
      }
      if (ahead) b.wait.push(a)
      else a.wait.push(b)
    }
  const out: Solid[] = [],
    put = (s: Solid) => {
      if (s.done) return
      s.done = true
      s.wait.forEach(put)
      out.push(s)
    }
  all.forEach(put)
  return out
}

/** 从 watch 里的点望向镜头，视线最多在这幢楼里穿过几米：八米以上算全挡住，回 1；一点不挡回 0。
 *  刚擦着就透得快些，后面慢慢加，镜头转的时候楼是渐渐变透的，不会突然一跳。run 是从那里往镜头走，视线每高一米要走几米 */
function covers(
  { walls: { xy, from, ball }, hi }: Town,
  k: number,
  watch: (Watch & { run: number })[],
  eye: Spot,
): number {
  const x = ball[k * 3],
    y = ball[k * 3 + 1],
    r = ball[k * 3 + 2],
    high = hi[k]
  let most = 0
  for (const w of watch) {
    // 视线越走越高，高过楼顶就挡不住了：离得比这还远的一组不用看
    const reach = w.r + r + high * w.run
    if ((w.x - x) ** 2 + (w.y - y) ** 2 > reach * reach) continue
    for (const [px, py, pz] of w.dots) {
      const up = (high - pz) / (eye[2] - pz),
        dx = (eye[0] - px) * up,
        dy = (eye[1] - py) * up,
        n = Math.hypot(dx, dy)
      if (up <= 0 || Math.abs((x - px) * dy - (y - py) * dx) > r * n) continue
      // 视线所在的那条直线进出这幢楼几次，进去的减、出来的加，加起来就是落在楼里的长度
      let deep = 0
      for (let i = from[k], j = from[k + 1] - 1; i < from[k + 1]; j = i++) {
        const ax = xy[j * 2] - px,
          ay = xy[j * 2 + 1] - py,
          bx = xy[i * 2] - px,
          by = xy[i * 2 + 1] - py,
          a = ax * dy - ay * dx,
          b = bx * dy - by * dx
        if (a > 0 === b > 0) continue
        const u = a / (a - b),
          at = ((ax + (bx - ax) * u) * dx + (ay + (by - ay) * u) * dy) / n
        deep += Math.min(n, Math.max(0, at)) * (a > 0 ? 1 : -1)
      }
      most = Math.max(most, Math.abs(deep) / 8)
      if (most >= 1) return 1
    }
  }
  return Math.sqrt(most)
}

function render(g: CanvasRenderingContext2D, c: Camera, t: Town, venue: string, moving: boolean): Names {
  const m = solve(c, t.o),
    { w, h } = c,
    px = c.k * M,
    lean = (c.pitch * Math.PI) / 180,
    // 数据收到多远为止，像素；那条边上的放大倍数；它在画面上半截多高的地方，1 是顶边
    reach =
      px * Math.max(300, ...t.discs.map(([x, y, r]) => r - Math.hypot(t.o[0] + x * M - c.x, t.o[1] + y * M - c.y) / M)),
    edge = 1 / (1 + (reach * Math.sin(lean)) / c.dist),
    high = (reach * Math.cos(lean) * edge) / (h / 2),
    // 雾在放大倍数 0.4 的地方合上；数据的边会露出来时，提前到那条边上合
    end = 0.4 + Math.max(0, edge - 0.4) * Math.min(1, Math.max(0, (1.3 - high) / 0.3)),
    /** 放大倍数是 s 的地方，几成淡进地面 */
    haze = (s: number) => Math.min(1, Math.max(0, (end * 2.15 - s) / (end * 1.15))) ** 1.25
  g.fillStyle = night.land
  g.fillRect(0, 0, w, h)

  /** 在不在画面里：up 是高度。细得看不见的小路不算，镜头动着时再放宽一点 */
  const visible = ({ ball, wide }: Flat, k: number, up = 0) => {
    const x = ball[k * 3],
      y = ball[k * 3 + 1],
      r = ball[k * 3 + 2],
      d = m[8] * x + m[9] * y + m[11],
      near = px / Math.max(NEAR, d - r * Math.hypot(m[8], m[9]))
    if (wide[k] * near < (moving ? 1.6 : 0.7)) return false
    if (d < NEAR) return NEAR - d < r * Math.hypot(m[8], m[9])
    const sx = (m[0] * x + m[1] * y + m[3]) / d,
      sy = (m[4] * x + m[5] * y + m[7]) / d
    return sx > -r * near && sx < w + r * near && sy > -r * near && sy < h + r * near + (up * px) / d
  }
  /** 地上的一批多边形，同一种颜色一次填完。伸到镜头背后的部分剪掉 */
  const lay = (f: Flat, color: string) => {
    const { xy, from } = f
    g.beginPath()
    for (let k = 0; k + 1 < from.length; k++) {
      if (!visible(f, k)) continue
      const end = from[k + 1]
      let x = xy[end * 2 - 2],
        y = xy[end * 2 - 1],
        d = m[8] * x + m[9] * y + m[11],
        pen = false
      const go = (x: number, y: number, d: number) => {
        const sx = (m[0] * x + m[1] * y + m[3]) / d,
          sy = (m[4] * x + m[5] * y + m[7]) / d
        if (pen) g.lineTo(sx, sy)
        else g.moveTo(sx, sy)
        pen = true
      }
      for (let i = from[k]; i < end; i++) {
        const x1 = xy[i * 2],
          y1 = xy[i * 2 + 1],
          d1 = m[8] * x1 + m[9] * y1 + m[11]
        if (d1 > NEAR !== d > NEAR) {
          const u = (NEAR - d) / (d1 - d)
          go(x + (x1 - x) * u, y + (y1 - y) * u, NEAR)
        }
        if (d1 > NEAR) go(x1, y1, d1)
        x = x1
        y = y1
        d = d1
      }
      if (pen) g.closePath()
    }
    g.fillStyle = color
    g.fill()
  }
  lay(t.green, paint.green)
  lay(t.plaza, paint.plaza)
  lay(t.water, night.water)
  for (let i = 3; i >= 0; i--) lay(t.roads[i], paint.roads[i])
  lay(t.shade, paint.shade)
  // 地铁：官方线路色，细细一条，画面中心两像素宽
  for (const l of t.rail) lay(flat([ribbon(l.path, 2 / px)]), css(mix(rgb(l.color), LAND, 0.5)))
  // 地面越远越淡。平地上同一行离镜头一样远，盖一层从上到下的过渡就是准的
  const veil = g.createLinearGradient(0, 0, 0, h)
  for (let i = 0; i <= 16; i++) {
    const s = 1 + (((i / 16 - 0.5) * h) / c.dist) * Math.tan(lean)
    veil.addColorStop(i / 16, `rgba(${LAND.join()},${haze(s).toFixed(3)})`)
  }
  g.fillStyle = veil
  g.fillRect(0, 0, w, h)

  // 看得见的楼先投到画面上，再从后往前画。画面上谁也不挡谁的几十幢攒成一批，同一种颜色一次填完，镜头动起来才跟得上
  const { walls: W, hi, lo, homes, tone, host, spots } = t,
    { xy, from } = W,
    depth = (x: number, y: number) => m[8] * x + m[9] * y + m[11],
    all: Solid[] = [],
    grow = (b: Box, x: number, y: number) => {
      b[0] = Math.min(b[0], x)
      b[1] = Math.min(b[1], y)
      b[2] = Math.max(b[2], x)
      b[3] = Math.max(b[3], y)
    }
  for (let k = 0; k < hi.length; k++) {
    const base = host[k],
      d = Math.max(NEAR, depth(W.ball[base * 3], W.ball[base * 3 + 1]))
    // 雾里几乎看不出来的不画，镜头动着时再放宽一点
    if ((1 - haze(1 / d)) * ((W.ball[k * 3 + 2] * px) / d) < (moving ? 3 : 0.4)) continue
    if (!visible(W, k, hi[k])) continue
    let near = Infinity,
      far = -Infinity,
      least = Infinity
    for (let i = from[base]; i < from[base + 1]; i++) {
      const q = depth(xy[i * 2], xy[i * 2 + 1])
      near = Math.min(near, q)
      far = Math.max(far, q)
    }
    let box: Box = [Infinity, Infinity, -Infinity, -Infinity],
      rest: Solid['rest']
    for (let i = from[k]; i < from[k + 1]; i++) {
      const x = xy[i * 2],
        y = xy[i * 2 + 1],
        X = m[0] * x + m[1] * y + m[3],
        Y = m[4] * x + m[5] * y + m[7],
        q = depth(x, y)
      for (let e = 0; e < 2; e++) {
        const z = e ? hi[k] : lo[k],
          s = q + m[10] * z
        grow(box, (spots[i * 4 + e * 2] = (X + m[2] * z) / s), (spots[i * 4 + e * 2 + 1] = (Y + m[6] * z) / s))
        least = Math.min(least, s)
      }
    }
    if (least < NEAR) {
      // 场馆的面太多，不剪，直接不画
      if (homes[k - hi.length + homes.length]) continue
      rest = slice(m, t, k)
      box = [Infinity, Infinity, -Infinity, -Infinity]
      for (const [, r] of rest) for (const p of r) grow(box, ...p)
    }
    if (box[2] > 0 && box[0] < w && box[3] > 0 && box[1] < h) all.push({ k, d, near, far, box, rest, no: 0, wait: [] })
  }
  const heap: number[][] = Array.from({ length: HAZE * (ROOF + 1) }, () => []),
    cols = Math.ceil(w / CELL),
    rows = Math.ceil(h / CELL),
    seen = new Uint16Array(cols * rows),
    /** 变透的楼要描的棱：墙脚和墙角，一段四个数 */
    bones: number[] = []
  let batch = 1
  /** 把攒着的画出来。clear 是这一幢要有多透：面淡下去，棱描出来，看得见它后面的人 */
  const flush = (clear = 0) => {
    g.lineWidth = 0.7
    heap.forEach((a, key) => {
      if (!a.length) return
      g.beginPath()
      for (let i = 0; i < a.length; ) {
        const stop = i + 1 + a[i] * 2
        g.moveTo(a[i + 1], a[i + 2])
        for (i += 3; i < stop; i += 2) g.lineTo(a[i], a[i + 1])
        g.closePath()
      }
      const fog = key % HAZE,
        tone = (key / HAZE) | 0
      g.fillStyle = paint.walls[tone][fog]
      g.globalAlpha = 1 - 0.55 * clear
      g.fill()
      a.length = 0
      // 近处的屋顶描一道细边，轮廓才利落；镜头动着时省掉
      const top = tone === ROOF && fog < paint.edge.length && !moving
      g.strokeStyle = paint.edge[Math.min(fog, paint.edge.length - 1)]
      g.globalAlpha = top ? 1 : clear * 0.8
      if (top || (tone === ROOF && clear)) g.stroke()
    })
    if (bones.length) {
      g.beginPath()
      for (let i = 0; i < bones.length; i += 4) {
        g.moveTo(bones[i], bones[i + 1])
        g.lineTo(bones[i + 2], bones[i + 3])
      }
      g.globalAlpha = clear * 0.8
      g.stroke()
      bones.length = 0
    }
    g.globalAlpha = 1
    batch++
  }
  /** 和这一批里的楼碰着了没有；顺手把自己占的格子记上 */
  const clash = ([x0, y0, x1, y1]: Box) => {
    const a = Math.max(0, (x0 / CELL) | 0),
      b = Math.min(cols - 1, (x1 / CELL) | 0),
      e = Math.min(rows - 1, (y1 / CELL) | 0),
      top = Math.max(0, (y0 / CELL) | 0)
    let hit = false
    for (let y = top; y <= e && !hit; y++) for (let x = a; x <= b && !hit; x++) hit = seen[y * cols + x] === batch
    const now = hit ? batch + 1 : batch
    for (let y = top; y <= e; y++) seen.fill(now, y * cols + a, y * cols + b + 1)
    return hit
  }
  // 镜头往前看，地面上离它越远越深；深浅的坡度反推回去，就是它底下的那一点
  const back = (c.dist / px) ** 2,
    eye: Spot = [(c.x - t.o[0]) / M - m[8] * back, (c.y - t.o[1]) / M - m[9] * back, (c.dist / px) * Math.cos(lean)],
    hallAt = (k: number) => homes[k - hi.length + homes.length],
    watch = t.watch[venue].map((w) => ({ ...w, run: Math.hypot(eye[0] - w.x, eye[1] - w.y) / eye[2] })),
    /** 每幢楼要有多透。同一幢的裙房和塔楼一起透 */
    clear = new Float32Array(hi.length)
  for (const { k } of all) if (!hallAt(k)) clear[host[k]] = Math.max(clear[host[k]], covers(t, k, watch, eye))
  for (const { k, d, box, rest } of backToFront(t, all, eye)) {
    const fog = haze(1 / d),
      hall = hallAt(k),
      thin = clear[host[k]]
    if (hall) {
      flush()
      drawHall(g, m, t.halls[hall], hall === venue ? fog : Math.max(0.3, fog), px / d)
      continue
    }
    if (thin || clash(box)) flush()
    const shade = Math.round(fog * (HAZE - 1))
    if (rest) {
      for (const [i, r] of rest) {
        heap[i * HAZE + shade].push(r.length, ...r.flat())
        if (thin) r.forEach((p, e) => bones.push(...p, ...r[(e + 1) % r.length]))
      }
      if (thin) flush(thin)
      continue
    }
    const roof = heap[ROOF * HAZE + shade],
      end = from[k + 1],
      next = (i: number) => (i + 1 < end ? i + 1 : from[k]),
      /** 这面墙朝不朝着镜头 */
      facing = (i: number) => {
        const p = i * 4,
          q = next(i) * 4
        return (
          (spots[q] - spots[p]) * (spots[p + 3] - spots[p + 1]) >
          (spots[q + 1] - spots[p + 1]) * (spots[p + 2] - spots[p])
        )
      }
    roof.push(end - from[k])
    for (let i = from[k]; i < end; i++) {
      const p = i * 4,
        q = next(i) * 4
      roof.push(spots[p + 2], spots[p + 3])
      if (facing(i))
        heap[tone[i] * HAZE + shade].push(
          4,
          spots[p],
          spots[p + 1],
          spots[q],
          spots[q + 1],
          spots[q + 2],
          spots[q + 3],
          spots[p + 2],
          spots[p + 3],
        )
    }
    if (!thin) continue
    // 圆的塔楼有十几面，每一面都描就成了栅栏：只描拐得明显的墙角
    for (let i = from[k]; i < end; i++) {
      const j = next(i),
        q = j * 4,
        on = facing(i)
      if (on) bones.push(spots[i * 4], spots[i * 4 + 1], spots[q], spots[q + 1])
      if (on !== facing(j) || (on && t.face[i * 3] * t.face[j * 3] + t.face[i * 3 + 1] * t.face[j * 3 + 1] < 0.75))
        bones.push(spots[q], spots[q + 1], spots[q + 2], spots[q + 3])
    }
    flush(thin)
  }
  flush()
  if (moving) return () => {}
  const mask = maskOf(c),
    /** 从左边水平过来，到 x、y 这一点之前穿没穿过 a 到 b 的这条边。a、b 是在 spots 里的位置 */
    hop = (a: number, b: number, x: number, y: number) =>
      spots[a + 1] > y !== spots[b + 1] > y &&
      x < spots[a] + ((y - spots[a + 1]) / (spots[b + 1] - spots[a + 1])) * (spots[b] - spots[a]),
    /** 画面上的一点在不在这幢楼身上：楼顶里，或者哪面墙里 */
    onto = (k: number, x: number, y: number) => {
      let roof = false
      for (let i = from[k], j = from[k + 1] - 1; i < from[k + 1]; j = i++) {
        const [p, q] = [j * 4, i * 4]
        if (hop(p + 2, q + 2, x, y)) roof = !roof
        const [a, b, c, d] = [hop(p, q, x, y), hop(q, q + 2, x, y), hop(q + 2, p + 2, x, y), hop(p + 2, p, x, y)]
        if ((a !== b) !== (c !== d)) return true
      }
      return roof
    }
  // 透了一半的楼不挡字
  for (const { k, box, rest } of all)
    if (!hallAt(k) && clear[host[k]] < 0.5)
      stamp(mask, box, 1, (x, y) => (rest ? rest.some(([, r]) => within(r, x, y)) : onto(k, x, y)))
  for (const v of homes) stampHall(mask, outline(c, v))
  const signs = signsOf(m, t, venue, c, mask)
  return (g, keepOut) => writeSigns(g, c, signs, keepOut)
}

/** 场馆：比别的楼亮一档，描出檐口、开口和屋架；屋顶是揭开的，看得见看台。fog 是几成淡进地面，px 是它那里一米多少像素 */
function drawHall(
  g: CanvasRenderingContext2D,
  m: number[],
  { skin, lines, lean, seats, pitch, roofed }: Hall,
  fog: number,
  px: number,
) {
  const fine = Math.min(1.3, Math.max(0.6, px)),
    tint = (a: string, b = a, t = 0) => css(mix(mix(rgb(a), rgb(b), t), LAND, fog)),
    see = (p: Spot) => cast(m, p),
    drop = (r: Spot[], z: number) => r.map((p): Spot => [p[0], p[1], p[2] - z]),
    trace = (r: Spot[], close = true) => {
      r.map(see).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
      if (close) g.closePath()
    },
    fill = (r: Spot[], color: string) => {
      g.beginPath()
      trace(r)
      g.fillStyle = color
      g.fill()
    },
    stroke = (rs: Spot[][], color: string, width: number, close = false) => {
      g.beginPath()
      for (const r of rs) trace(r, close)
      g.strokeStyle = color
      g.lineWidth = width
      g.stroke()
    },
    /** 从下面一圈到上面一圈，一面面按朝向分明暗。背着镜头的不画，回哪几面画了 */
    band = (low: Spot[], high: Spot[], dark: string, light = dark) => {
      const a = low.map(see),
        b = high.map(see)
      return low.map((p, i) => {
        const j = (i + 1) % low.length
        if ((a[j][0] - a[i][0]) * (b[i][1] - a[i][1]) <= (a[j][1] - a[i][1]) * (b[i][0] - a[i][0])) return false
        fill([p, low[j], high[j], high[i]], tint(dark, light, (lit(p, low[j]) + 1) / 2))
        // 描一道同色的边，两面之间才不露缝
        g.strokeStyle = g.fillStyle
        g.lineWidth = 0.6
        g.stroke()
        return true
      })
    },
    line = '#6f8085',
    [foot, eave] = skin,
    hole = skin[skin.length - 1],
    n = foot.length,
    walls = band(foot, eave, '#29343a', '#46545a'),
    bars: Spot[][] = [],
    corners: Spot[][] = []
  walls.forEach((f, i) => {
    const j = (i + 1) % n,
      h = (i || n) - 1,
      long = Math.hypot(foot[j][0] - foot[i][0], foot[j][1] - foot[i][1]),
      [u, v] = [way(foot[h], foot[i]), way(foot[i], foot[j])]
    // 方的馆，看得见的墙角描一道竖线
    if ((f || walls[h]) && u[0] * v[0] + u[1] * v[1] < 0.8) corners.push([foot[i], eave[i]])
    if (!f) return
    // 鸟巢墙上是斜撑，往两边各错开几个点；别的馆是竖着的窗格，八米一道
    if (lean) i % lean || bars.push([foot[(i + lean) % n], eave[i]], [foot[(i + n - lean) % n], eave[i]])
    else
      for (let k = 0; k < Math.round(long / 8); k++)
        bars.push([foot, eave].map((r) => r[i].map((v, e) => v + ((r[j][e] - v) * k * 8) / long) as Spot))
  })
  stroke(bars, tint('#46545a', line, 0.45), fine * 0.8)
  stroke(corners, tint(night.label), fine)
  fill(eave, tint('#3a474c'))
  // 屋面从檐口一圈圈收到开口
  const roofs = skin
      .slice(2)
      .map((r, k) => band(skin[k + 1], r, roofed ? '#3d4a50' : '#36434a', roofed ? '#3d4a50' : '#43525a')),
    ribs = roofs.flatMap((f, k) => f.flatMap((on, i) => (on && i % 2 ? [[skin[k + 1][i], skin[k + 2][i]]] : [])))
  // 从开口看进去：屋顶有几米厚，下面是看台和场地
  g.save()
  g.beginPath()
  trace(hole)
  g.clip()
  fill(hole, tint('#2c373b'))
  g.beginPath()
  trace(drop(hole, 5))
  g.clip()
  for (let i = seats.length - 1; i >= 0; i--) fill(seats[i], tint('#1a2023', '#2a3539', i / (seats.length - 1)))
  stroke(seats, tint('#364247'), fine * 0.6, true)
  fill(pitch, tint(roofed ? '#333e42' : '#2b3b36'))
  stroke([pitch], tint('#5d6f69'), fine * 0.7, true)
  g.restore()
  stroke(lines.length ? lines : ribs, tint('#46545a', line, roofed ? 0.4 : 1), fine * 0.8)
  // 描轮廓：檐口看得见的都描，屋面只描拱过去就看不见的那道边，从这一圈接到那一圈
  const sides = [walls, ...roofs],
    rim: Spot[][] = []
  sides.forEach((f, k) =>
    f.forEach((on, i) => {
      const j = (i + 1) % n,
        up = sides[k + 1]?.[i]
      if (k ? up !== undefined && up !== on : on || up !== false) rim.push([skin[k + 1][i], skin[k + 1][j]])
      if (k && f[j] !== on) rim.push([skin[k][j], skin[k + 1][j]])
    }),
  )
  stroke([hole], tint(night.label, line, roofed ? 0.7 : 0), fine, true)
  stroke(rim, tint(night.label), fine * 1.2)
}

const FONT = '"AE Sans","PingFang SC","Microsoft YaHei",sans-serif'
/** 一条路的名字能写在哪 */
interface Sign {
  name: string
  /** 路中间一排、路的两边各一排，每八米一个点。写不下字的是空的，第三个数是 1 的压在楼上 */
  rows: (Spot | null)[][]
  /** 上次写在哪一排、从第几个点起 */
  was?: string
}
const sizeOf = (w: number) => (w < 600 ? 11 : 12)
/** 镜头一换算一次，各条路上哪些地方写得下字 */
function signsOf(m: number[], t: Town, venue: string, { w, h, k }: Camera, mask: Mask): Sign[] {
  const see = ([x, y]: Pt): Spot => {
    const [X, Y, d] = view(m, [x, y, 0])
    return [X / d, Y / d, d]
  }
  // 人流有十来米宽，字不压在人身上
  for (const p of t.paths[venue].flat()) {
    const [x, y, d] = see(p),
      r = (7 * k * M) / d + 9
    if (d > NEAR) stamp(mask, [x - r, y - r, x + r, y + r], 2)
  }
  return t.signs[venue].map(({ name, dots }) => {
    // 这条路在画面里的样子，记着离镜头多远；太远的、伸到镜头背后的地方断开
    const road = dots.map((p) => see(p)).map((p) => (p[2] > NEAR && p[2] < 1.7 ? p : null)),
      row = (side: number) =>
        road.map((p, i): Spot | null => {
          if (!p) return null
          const [u, v] = way(road[i - 1] ?? p, road[i + 1] ?? p),
            x = p[0] - v * side * sizeOf(w) * 1.25,
            y = p[1] + u * side * sizeOf(w) * 1.25
          if (x < 18 || x > w - 18 || y < h * 0.12 || y > h - 18) return null
          const on = mask.at[((y / CELL) | 0) * mask.cols + ((x / CELL) | 0)]
          return on > 1 ? null : [x, y, on]
        })
    return { name, rows: [0, 1, -1].map(row) }
  })
}
/** 路名一个字一个字沿着路写；路在画面里太陡时，字立着从上往下排，和纸质地图一样。写在路中间，人流占着时挪到路边，
 *  让开 keepOut 和别的路名。裁过的字体里还缺「辰、翠、竹」，重裁字体时会从这里捡到 */
function writeSigns(g: CanvasRenderingContext2D, { w, h }: Camera, signs: Sign[], keepOut: Box[]) {
  const size = sizeOf(w),
    gap = size * 1.45,
    taken = [...keepOut],
    free = (p: Spot | null) =>
      p && taken.some((b) => p[0] > b[0] - 9 && p[0] < b[2] + 9 && p[1] > b[1] - 9 && p[1] < b[3] + 9) ? null : p
  g.font = `400 ${size}px ${FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  for (const s of signs) {
    const { name } = s
    let best: Pt[] | undefined,
      least = Infinity,
      where = ''
    for (const [side, spots] of s.rows.entries()) {
      const row = spots.map(free)
      for (let i = 0; i < row.length; i += 2) {
        const at: Pt[] = []
        let left = 0,
          behind = 0
        for (let j = i; j < row.length && at.length < name.length; j++) {
          const p = row[j],
            q = row[Math.max(i, j - 1)]
          if (!p || !q) break
          const d = Math.hypot(p[0] - q[0], p[1] - q[1])
          for (; left <= d && at.length < name.length; left += gap) {
            at.push([0, 1].map((e) => q[e] + ((p[e] - q[e]) * left) / (d || 1)) as Pt)
            behind += p[2]
          }
          left -= d
        }
        // 一半以上被楼挡住的不写，写了就成了人家屋顶上的字；路在这里拐弯的也不写，字会挤在一起
        if (at.length < name.length || behind > at.length / 2) continue
        const steps = at.slice(1).map((p, e) => way(at[e], p)),
          bent = Math.min(...steps.slice(1).map((s, e) => s[0] * steps[e][0] + s[1] * steps[e][1])),
          tight = Math.min(...at.slice(1).map((p, e) => Math.hypot(p[0] - at[e][0], p[1] - at[e][1])))
        if (bent < 0.93 || tight < gap * 0.9) continue
        // 挑离画面中间近、又直、露出来的一截，能写在路中间就写在路中间；上次写的地方还空着，就不挪
        const [x, y] = at[at.length >> 1],
          end = at[at.length - 1],
          bend = 1 - Math.hypot(end[0] - at[0][0], end[1] - at[0][1]) / gap / (at.length - 1),
          far =
            Math.hypot((x - w / 2) / w, (y - h * 0.58) / h) +
            bend * 6 +
            (behind / at.length) * 0.5 +
            (side ? 0.12 : 0) -
            (s.was === `${side},${i}` ? 1 : 0)
        if (far < least) {
          least = far
          best = at
          where = `${side},${i}`
        }
      }
    }
    if (!best) continue
    s.was = where
    const last = best.length - 1,
      dx = best[last][0] - best[0][0],
      dy = best[last][1] - best[0][1],
      steep = Math.abs(dy) > Math.abs(dx) * 1.2
    if (steep ? dy < 0 : dx < 0) best.reverse()
    best.forEach((p, i) => {
      const a = best[Math.max(0, i - 1)],
        b = best[Math.min(last, i + 1)]
      g.save()
      g.translate(...p)
      if (!steep) g.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]))
      g.strokeStyle = night.land
      g.lineWidth = 3
      g.strokeText(name[i], 0, 0)
      g.fillStyle = night.label
      g.fillText(name[i], 0, 0)
      g.restore()
      taken.push([p[0] - 14, p[1] - 14, p[0] + 14, p[1] + 14])
    })
  }
}

/** 场馆的形状：墙脚、檐口、开口一圈圈，屋架，看台。点云底上照它描点。还没加载时是 null */
export function frameOf(venue: string) {
  const t = townOf(venue)
  return t ? { o: t.o, ...t.halls[venue] } : null
}
