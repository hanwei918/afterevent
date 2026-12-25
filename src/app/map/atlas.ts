/** 全城散场时刻图的画法。只认画布、投影函数和 atlas.ts 的数据，不依赖 stage.ts。
 *  整座城是一面灯：每盏灯管一小块地，亮度看离它最近的那个站最晚几点散场，散得越晚越亮；拖到某个时刻，来不及的地方就灭。
 *  灯的明暗是紧挨着那个站办的数，离站远的要多走一段，得比它早散：图下面要带上 atlas.ts 的 noteOf() 那行小字 */
import type { NetworkPack } from '../../engine/network.ts'
import { night } from '../text/theme.ts'
import { bareText } from '../text/text.ts'
import { world, type Poly, type Pt } from './geo.ts'
import { FONT, follow, type Box, type Frame } from './rails.ts'

/** 几档灯，跟着 atlas.ts 的 BANDS 走：撑得到 22:00 的是暖色，撑不到的是冷色，各由暗到亮 */
export const LAMPS = ['#2f3c46', '#41566a', '#587690', '#7ea2bf', '#d8a658', '#ffd27c', '#fff1cf']
/** 拖时刻时：还来得及的，已经灭了的 */
export const LIT = '#f5cd8a',
  DARK = '#2f393d'

/** 每个站管的那一块，world() 坐标：离它最近、又在 km 公里以内。只跟车站位置有关，算一次就够 */
export function cellsOf(pack: NetworkPack, km = 2.5): Pt[][] {
  const at = pack.stations.map((s): Pt | null => (s.x == null || s.y == null ? null : world(s.x, s.y)))
  return pack.stations.map((s, i) => {
    const c = at[i]
    if (!c) return []
    const r = km / (40075 * Math.cos((s.y! * Math.PI) / 180)),
      near = at
        .flatMap((p, j) => (p && j !== i ? [{ p, far: Math.hypot(p[0] - c[0], p[1] - c[1]) }] : []))
        .filter((x) => x.far > 0 && x.far < r * 2)
        .sort((a, b) => a.far - b.far)
    // 从一个圆开始，挨个邻居切掉离对方更近的那一半
    let cell = Array.from({ length: 40 }, (_, k): Pt => {
      const a = (k / 40) * 2 * Math.PI
      return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]
    })
    for (const { p, far } of near) {
      const side = ([x, y]: Pt) => ((x - c[0]) * (p[0] - c[0]) + (y - c[1]) * (p[1] - c[1])) / far - far / 2
      cell = cell.flatMap((q, k) => {
        const n = cell[(k + 1) % cell.length],
          a = side(q),
          b = side(n)
        const cut: Pt = [q[0] + ((n[0] - q[0]) * a) / (a - b), q[1] + ((n[1] - q[1]) * a) / (a - b)]
        return a <= 0 ? (b <= 0 ? [q] : [q, cut]) : b <= 0 ? [cut] : []
      })
    }
    return cell
  })
}

/** 灯摆在屏幕的格子上：station 各管哪几盏，坐标是画布像素。画面不动时算一次就够 */
export interface Grid {
  /** 一格多宽，灯多宽，画布像素 */
  step: number
  size: number
  /** 第一格从哪起 */
  from: Pt
  /** 每个站的灯：x、y 挨着放 */
  at: Int16Array[]
}
/** 每块地里落进几个格子就点几盏。project 要回画布像素；step 是整数，灯才不会忽大忽小 */
export function gridOf(cells: Pt[][], project: (p: Pt) => Pt, w: number, h: number, step: number, size: number): Grid {
  // 拖动时格子跟着地走，不在原地闪
  const [ox, oy] = project([0, 0]).map((v) => ((Math.round(v) % step) + step) % step)
  return {
    step,
    size,
    from: [ox, oy],
    at: cells.map((cell) => {
      const p = cell.map(project),
        ys = p.map(([, y]) => y),
        out: number[] = []
      if (!p.length || Math.max(...ys) < 0 || Math.min(...ys) > h) return new Int16Array()
      const row = (v: number) => Math.ceil((v - oy) / step)
      for (let j = row(Math.max(0, Math.min(...ys))); j * step + oy < Math.min(h, Math.max(...ys)); j++) {
        // 这一行和边界交在哪两点，中间的都归它；左边算、右边不算，挨着的两块才不抢同一盏
        const y = j * step + oy,
          xs = p.flatMap(([x1, y1], k) => {
            const [x2, y2] = p[(k + 1) % p.length]
            return y1 > y === y2 > y ? [] : [x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)]
          })
        const to = Math.min(w, Math.max(...xs))
        for (let i = Math.ceil((Math.max(0, Math.min(...xs)) - ox) / step); i * step + ox < to; i++)
          out.push(i * step + ox, y)
      }
      return Int16Array.from(out)
    }),
  }
}
/** 把一个方框往外放到灯和灯的缝上：框边切在灯的中间，会剩下一丝一丝的 */
export function snapTo({ step, size, from }: Grid, dpr: number): (b: Box) => Box {
  const half = size >> 1
  return (b) =>
    b.map((v, k) => {
      const o = from[k % 2] - half
      return (Math[k < 2 ? 'floor' : 'ceil']((v * dpr - o) / step) * step + o) / dpr
    }) as Box
}
/** 一起变的灯分几拨，一拨比一拨晚一点亮、晚一点灭 */
export const WAVES = 7
const wave = (x: number, y: number) => ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 4) % WAVES
/** 点灯。color 说这个站的第几拨灯现在什么颜色 */
export function drawLamps(g: CanvasRenderingContext2D, { size, at }: Grid, color: (i: number, wave: number) => string) {
  const by = new Map<string, number[]>()
  at.forEach((xy, i) => {
    if (!xy.length) return
    const c = Array.from({ length: WAVES }, (_, k) => color(i, k))
    for (let j = 0; j < xy.length; j += 2) {
      const k = c[wave(xy[j], xy[j + 1])],
        list = by.get(k)
      list ? list.push(xy[j], xy[j + 1]) : by.set(k, [xy[j], xy[j + 1]])
    }
  })
  const half = size >> 1
  for (const [c, xy] of by) {
    g.fillStyle = c
    for (let j = 0; j < xy.length; j += 2) g.fillRect(xy[j] - half, xy[j + 1] - half, size, size)
  }
}

export interface Ground {
  water: { fill: Pt[][]; line: Pt[][] }
}
interface Shape {
  properties: { kind: string }
  geometry: { type: string; coordinates: any }
}
/** 底图里只用河湖，换成 world() 坐标 */
export function groundOf(features: Shape[]): Ground {
  const out: Ground = { water: { fill: [], line: [] } },
    path = (r: [number, number][]) => r.map(([x, y]) => world(x, y))
  for (const { properties, geometry: q } of features) {
    if (properties.kind !== 'water') continue
    const lines = q.type === 'LineString' ? [q.coordinates] : q.type === 'MultiLineString' ? q.coordinates : [],
      areas = q.type === 'Polygon' ? q.coordinates : q.type === 'MultiPolygon' ? q.coordinates.flat() : []
    out.water.line.push(...lines.map(path))
    out.water.fill.push(...areas.map(path))
  }
  return out
}
/** 灯下面的底：地面、河湖 */
export function drawGround(f: Frame, { water }: Ground) {
  const { g } = f
  g.fillStyle = night.land
  g.fillRect(0, 0, f.w, f.h)
  g.fillStyle = g.strokeStyle = night.water
  g.lineJoin = 'round'
  g.beginPath()
  for (const r of water.fill) follow(f, r)
  g.fill('evenodd')
  g.lineWidth = Math.max(1, Math.min(4, f.z * 1.1))
  g.beginPath()
  for (const r of water.line) follow(f, r)
  g.stroke()
}
/** 灯上面的线：地铁线用地面的颜色从灯里划过去 */
export function drawLines(f: Frame, rails: Poly[]) {
  const { g } = f
  g.lineJoin = 'round'
  g.strokeStyle = night.land
  g.lineWidth = Math.max(1.3, Math.min(4.5, f.z * 1.9))
  g.beginPath()
  for (const p of rails) follow(f, p.pts)
  g.stroke()
}
/** 圈出一个站管的那一块 */
export function drawCell(f: Frame, cell: Pt[], color: string, width: number) {
  const { g } = f
  g.lineJoin = 'round'
  for (const [c, w] of [
    [night.land, width + 3],
    [color, width],
  ] as const) {
    g.strokeStyle = c
    g.lineWidth = w
    g.beginPath()
    follow(f, cell)
    g.closePath()
    g.stroke()
  }
}

/** 图上写名字的地方：放在前面的先占位置，挤不下的不写。as 是大家更熟的叫法 */
export interface Mark {
  station: string
  as?: string
  /** 只在宽的图上写，窄了写不下 */
  wide?: true
}
export const MARKS: Mark[] = [
  { station: '国贸' },
  { station: '新首钢', as: '首钢园' },
  { station: '工人体育场', as: '工体', wide: true },
  { station: '奥体中心', wide: true },
  { station: '环球度假区' },
  { station: '望京' },
  { station: '五棵松', wide: true },
  { station: '顺义' },
  { station: '昌平' },
  { station: '北京南站', wide: true },
  { station: '国展', wide: true },
  { station: '天通苑' },
  { station: '亦庄火车站', wide: true },
  { station: '良乡大学城' },
  { station: '生命科学园', wide: true },
  { station: '大兴机场' },
  { station: '黄村火车站' },
  { station: '通州北关', wide: true },
  { station: '国家图书馆', wide: true },
]
/** 写名字和时刻，每个字牌先垫一块地面色：灯是一格一格的，光靠描边字会发毛。
 *  text 是名字后面跟的那几个字；out 说这个站是不是已经来不及了，跟着灯一起暗下去；keep 是图例、标题占着的地方，不往上写；snap 把垫底的方框对齐到灯的缝上 */
export function drawNames(
  { g, w, h, project }: Frame,
  pack: NetworkPack,
  marks: (Mark & { strong?: boolean })[],
  text: (station: number) => string,
  {
    keep = [],
    out = () => false,
    snap = (b) => b,
  }: { keep?: Box[]; out?: (station: number) => boolean; snap?: (b: Box) => Box } = {},
) {
  const here = marks.flatMap(({ station, as, strong }) => {
      const i = pack.stations.findIndex((s) => s.n === station)
      if (i < 0) return []
      const [x, y] = project(world(pack.stations[i].x!, pack.stations[i].y!)),
        r = strong ? 7 : 2.5
      return x < 0 || y < 0 || x > w || y > h ? [] : [{ i, x, y, r, strong, name: as ?? bareText(station) }]
    }),
    // 点先都占好位置，字才不会压在别人的点上
    taken = [...keep, ...here.map(({ x, y, r }) => snap([x - r - 1, y - r - 1, x + r + 1, y + r + 1]))],
    hits = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1],
    /** 没选中的站的点。选中的站实在没处写字时，可以盖掉它们。said 是选中的站的字牌，压着谁谁就不画 */
    loose = new Set(taken.slice(keep.length).filter((_, k) => !here[k].strong)),
    said: Box[] = []
  g.save()
  g.textBaseline = 'middle'
  here.forEach(({ i, x, y, r, name, strong }, k) => {
    const say = `${name} ${text(i)}`,
      size = strong ? 15 : 13,
      own = taken[keep.length + k]
    if (!strong && said.some((b) => hits(b, own))) return
    g.font = `500 ${size}px ${FONT}`
    const wide = Math.ceil(g.measureText(say).width),
      half = Math.round(size * 0.6),
      gap = r + 6,
      plate = (ax: number, ay: number) => snap([ax - 3, ay - half, ax + wide + 3, ay + half])
    // 右、左、上、下挨个试；先写要紧的，都不行就不写。选中的站一定要有名字：多试几处，再不行就盖掉没选中的点
    const up = y - gap - half,
      down = y + gap + half,
      spots = [
        [x + gap, y],
        [x - gap - wide, y],
        [x - wide / 2, up],
        [x - wide / 2, down],
        ...(strong ? [x - r, x + r - wide].flatMap((ax) => [up, down].map((ay) => [ax, ay])) : []),
      ],
      fit = (full: Box[]) =>
        spots.find(([ax, ay]) => {
          const b = plate(ax, ay)
          return b[0] >= 4 && b[1] >= 4 && b[2] <= w - 4 && b[3] <= h - 4 && !full.some((c) => c !== own && hits(b, c))
        }),
      spot = fit(taken) ?? (strong ? fit(taken.filter((c) => !loose.has(c))) : undefined)
    if (!spot && !strong) return
    const ink = out(i) ? night.label : night.ink
    if (spot) {
      const [ax, ay] = spot,
        b = plate(ax, ay)
      taken.push(b)
      if (strong) said.push(b)
      g.fillStyle = night.land
      // 字牌和点连成一块
      if (ay === y) g.fillRect(Math.min(b[0], x), b[1], Math.max(b[2], x) - Math.min(b[0], x), b[3] - b[1])
      else g.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1])
      g.fillStyle = ink
      g.fillText(say, ax, ay)
    }
    g.fillStyle = night.land
    g.fillRect(own[0], own[1], own[2] - own[0], own[3] - own[1])
    g.fillStyle = ink
    if (strong) {
      // 选中的：一个方框套一个点，多小的一块地都看得清
      g.fillRect(x - r, y - r, 2 * r, 2 * r)
      g.fillStyle = night.land
      g.fillRect(x - r + 2, y - r + 2, 2 * r - 4, 2 * r - 4)
      g.fillStyle = ink
      g.fillRect(x - 2, y - 2, 4, 4)
    } else g.fillRect(x - r, y - r, 2 * r, 2 * r)
  })
  g.restore()
}
