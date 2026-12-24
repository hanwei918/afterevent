/** 人流的参考画法：整夜画成一条越走越细的河，某一刻画成会动的点，另有一张「场馆门口」小图。
 *  只认画布、投影函数和 flow.ts 的数据，不依赖 stage.ts */
import type { Network } from '../../engine/network.ts'
import type { Flow } from '../analysis/flow.ts'
import { gateAt, leaving, passes } from '../analysis/flow.ts'
import { night } from '../text/theme.ts'
import { about } from '../text/text.ts'
import { along, type Poly, type Pt } from './geo.ts'
import { FONT, follow, type Box, type Frame } from './rails.ts'

/** 一万人画多宽（像素，再乘倍数 z） */
const WIDE = 12
/** 细到这么多就不再细，不然看不见 */
const THIN = 0.7
/** 比灯色更亮的一点：主干的芯、站台上等车的、正在换乘的 */
const PALE = '#fff3d6'

/** 固定的「随机」数：同一个点每一帧都在同一个偏移上，不会闪 */
function dice(a: number, b = 0): number {
  let t = Math.imul(a + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35)
  t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d)
  t = Math.imul(t ^ (t >>> 12), 0x297a2d39)
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296
}
/** 人数折成点数。零头按概率进一，点的总数才和总人数对得上 */
const dots = (n: number, per: number, a: number, b = 0) => Math.floor(n / per + dice(a, b))

let spare: HTMLCanvasElement | null = null
/** 先在一张透明画布上用实色画完，再整张淡淡地盖上去：线段接头处就不会叠出亮斑 */
function layer(f: Frame, alpha: number, draw: (f: Frame) => void) {
  const top = f.g.canvas,
    c = (spare ??= document.createElement('canvas'))
  if (c.width !== top.width || c.height !== top.height) {
    c.width = top.width
    c.height = top.height
  }
  const g = c.getContext('2d')!
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, c.width, c.height)
  g.setTransform(f.g.getTransform())
  g.lineCap = g.lineJoin = 'round'
  draw({ ...f, g })
  f.g.save()
  f.g.setTransform(1, 0, 0, 1, 0, 0)
  f.g.globalAlpha = alpha
  f.g.drawImage(c, 0, 0)
  f.g.restore()
}

/** 按人数分三档明暗：占不到一成的是细暗线，主干才亮。under 是占 full 的几成 */
const SHADES = [
  { under: 0.012, alpha: 0.34 },
  { under: 0.07, alpha: 0.62 },
  { under: Infinity, alpha: 0.95 },
]
/** 整夜的人流。paths 是 railPaths() 的结果，seg 用 Flow.seg。full 是多少人画满 WIDE 那么宽，各场都用一万，人少的场次河就是细。
 *  只看一个片区时，seg 换成 segOf() 的结果，full 换成其中最大的数乘二，不然细得看不见 */
export function drawRiver(f: Frame, paths: Poly[], pack: Network['pack'], seg: Float32Array, full = 1e4) {
  const n = paths.map((_, i) => seg[i * 2] + seg[i * 2 + 1]),
    wide = (x: number) => Math.max(THIN, (x / full) * WIDE) * f.z
  // 每段的两头各接着哪一段：线宽在车站两边慢慢过渡，不突然变粗变细
  const ends = paths.map((): [number, number] => [-1, -1])
  let i = 0
  for (const l of pack.lines) {
    const m = l.seq.length - (l.loop ? 0 : 1)
    for (let k = 0; k < m; k++) {
      if (k || l.loop) ends[i + k][0] = i + ((k + m - 1) % m)
      if (k < m - 1 || l.loop) ends[i + k][1] = i + ((k + 1) % m)
    }
    i += m
  }
  const order = [...paths.keys()].filter((k) => n[k] >= 0.5).sort((a, b) => n[a] - n[b])
  /** 画人数占 full 的 from 到 to 的那些段；size 从本来的线宽算出要画多宽 */
  const pass = (from: number, to: number, color: string, size: (w: number) => number) => (at: Frame) => {
    at.g.strokeStyle = color
    for (const k of order) {
      if (n[k] < from * full || n[k] >= to * full) continue
      const w = wide(n[k]),
        [a, b] = ends[k].map((x) => (x < 0 || n[x] < 0.5 ? w : (w + wide(n[x])) / 2)),
        steps = Math.max(Math.abs(a - w), Math.abs(b - w)) < 0.4 ? 1 : 8
      for (let j = 0; j < steps; j++) {
        const u = (j + 0.5) / steps,
          // 离哪头近就往哪头靠，中间一半保持本段的宽
          e = u < 0.25 ? 1 - u * 4 : u > 0.75 ? u * 4 - 3 : 0
        at.g.lineWidth = size(w + ((u < 0.5 ? a : b) - w) * e * e)
        at.g.beginPath()
        follow(at, part(paths[k], j / steps, (j + 1) / steps))
        at.g.stroke()
      }
    }
  }
  layer(
    f,
    0.16,
    pass(0.07, Infinity, night.lamp, (w) => w * 1.7 + 3 * f.z),
  )
  SHADES.forEach((x, k) =>
    layer(
      f,
      x.alpha,
      pass(SHADES[k - 1]?.under ?? 0, x.under, night.lamp, (w) => w),
    ),
  )
  layer(
    f,
    0.6,
    pass(0.15, Infinity, PALE, (w) => w * 0.36),
  )
}
/** 折线从几成到几成的那一截 */
function part(p: Poly, from: number, to: number): Pt[] {
  if (from <= 0 && to >= 1) return p.pts
  const a = p.len * from,
    b = p.len * to
  return [along(p, from), ...p.pts.filter((_, i) => p.cum[i] > a && p.cum[i] < b), along(p, to)]
}

const sprites = new Map<string, HTMLCanvasElement>()
/** 一个带光晕的点。先画成小图再贴，几百个点每帧都画得动 */
function sprite(color: string): HTMLCanvasElement {
  let c = sprites.get(color)
  if (c) return c
  c = document.createElement('canvas')
  c.width = c.height = 32
  const g = c.getContext('2d')!,
    shade = g.createRadialGradient(16, 16, 0, 16, 16, 16)
  shade.addColorStop(0, color)
  shade.addColorStop(0.34, color)
  shade.addColorStop(0.44, `${color}48`)
  shade.addColorStop(1, `${color}00`)
  g.fillStyle = shade
  g.fillRect(0, 0, 32, 32)
  sprites.set(color, c)
  return c
}
const dot = (g: CanvasRenderingContext2D, color: string, x: number, y: number, r: number) =>
  g.drawImage(sprite(color), x - r * 2.4, y - r * 2.4, r * 4.8, r * 4.8)
/** 围着一处一圈圈往外摆的第 j 个点，不重叠 */
const heap = (j: number, gap: number): Pt => {
  const r = gap * Math.sqrt(j + 0.5),
    a = j * 2.39996
  return [Math.cos(a) * r, Math.sin(a) * r]
}

/** 一千人的车画多宽（像素，再乘 z） */
const TRAIN = 6
/** 某一刻的人：每趟车是一颗拖着尾巴的灯，越宽车上散场的观众越多；换乘的人围在换乘站，一个点约 per 人。
 *  at 给出车站的 world() 坐标 */
export function drawRiders(
  f: Frame,
  paths: Poly[],
  flow: Flow,
  net: Network,
  at: (station: number) => Pt,
  t: number,
  per = 25,
) {
  const { g, z } = f
  for (let k = 0; k < flow.change.length; k += 5) {
    const [, to, from, until, n] = flow.change.subarray(k, k + 5)
    if (from > t) break
    if (t >= until) continue
    const [x, y] = f.project(at(to))
    for (let j = dots(n, per, k) - 1; j >= 0; j--) {
      const [dx, dy] = heap(j + dice(k, j) * 6, 1.7 * z)
      dot(g, PALE, x + dx, y + dy, 0.9 * z)
    }
  }
  /** 第 k 趟车在 when 这一刻开到哪、拉着多少人；还没有散场观众或已经下完了，回 null */
  const where = (k: number, when: number): [Pt, number] | null => {
    const { dep, arr, line, stops } = net.trips[flow.trip[k]],
      first = flow.from[k],
      last = first + flow.at[k + 1] - flow.at[k] - 1
    if (when < dep[first] || when > arr[last + 1]) return null
    let i = first
    while (i < last && when >= dep[i + 1]) i++
    const ps = passes(net.pack, line, stops[i], stops[i + 1]),
      u = Math.min(0.9999, (when - dep[i]) / Math.max(0.2, arr[i + 1] - dep[i])) * ps.length,
      [s, back] = ps[Math.floor(u)]
    return [f.project(along(paths[s], u % 1, back)), flow.load[flow.at[k] + i - first]]
  }
  g.save()
  g.lineCap = 'round'
  g.strokeStyle = night.lamp
  for (let k = 0; k < flow.trip.length; k++) {
    // 尾巴是它刚走过的两分钟，从尾画到头，越来越宽越来越亮
    let had: Pt | null = null
    for (let j = 8; j >= 0; j--) {
      const now = where(k, t - j / 4)
      if (now && had) {
        const w = Math.max(0.8, (Math.sqrt(now[1] / 1000) * TRAIN * (9 - j)) / 9) * z
        g.globalAlpha = 0.12 + 0.88 * ((8 - j) / 8) ** 2
        g.lineWidth = w
        g.beginPath()
        g.moveTo(...had)
        g.lineTo(...now[0])
        g.stroke()
      }
      had = now?.[0] ?? null
      if (!j && now) {
        g.globalAlpha = 1
        dot(g, night.lamp, ...now[0], Math.max(0.9, Math.sqrt(now[1] / 1000) * TRAIN * 0.62) * z)
      }
    }
  }
  g.restore()
}

/** 小图里一个点代表几个人：挑个整数，让最高的那堆也放得下 */
const EACH = [10, 20, 50, 100, 200]
/** 「场馆门口」小图：人从场馆走出来，在几个站口堆起来，开走一趟车就矮一截，末班车走了还剩下的变红。
 *  box 是小图占的地方，宽 280 到 380、高 170 到 260 都放得下四个站；venue 是场馆的短名。每帧重画 */
export function drawGates(g: CanvasRenderingContext2D, box: Box, flow: Flow, net: Network, venue: string, t: number) {
  const [left, top, right, bottom] = box,
    gap = 4.4,
    // 一晚上没人去的站不占地方
    gates = flow.gates.filter((x) => x.out.some((n) => n > 0)),
    wide = (right - left) / gates.length,
    row = Math.min(17, Math.max(4, Math.floor((wide - 14) / gap))),
    floor = bottom - 58,
    tall = Math.max(4, Math.floor((floor - top - 62) / gap)),
    peak = Math.max(...gates.map((x) => x.lost.reduce((m, n, i) => Math.max(m, n + x.queue[i] + x.platform[i]), 0))),
    per = EACH.find((n) => peak / n <= row * tall) ?? EACH[EACH.length - 1],
    exit: Pt = [(left + right) / 2, top + 32],
    say = (text: string, x: number, y: number, color: string, size = 11, weight = 400) => {
      g.font = `${weight} ${size}px ${FONT}`
      g.fillStyle = color
      g.fillText(text, x, y)
    }
  if (!gates.length) return
  g.save()
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  say('场馆门口', left, top + 8, night.ink, 13, 600)
  const from = left + g.measureText('场馆门口').width
  g.textAlign = 'right'
  say(`一个点约 ${per} 人`, right, top + 8, night.label)
  // 中间放得下就写清楚每种颜色是谁
  g.textAlign = 'left'
  const keys = [
      ['走来', night.label],
      ['排队', night.lamp],
      ['候车', PALE],
      ['没赶上', night.lost],
    ],
    long = keys.map(([t]) => g.measureText(t).width + 9),
    room = right - g.measureText(`一个点约 ${per} 人`).width - from,
    pad = (room - long.reduce((a, x) => a + x, 0)) / (keys.length + 1)
  if (pad >= 5)
    keys.reduce((x, [t, c], k) => {
      g.fillStyle = c
      g.beginPath()
      g.arc(x + 2.5, top + 8, 2.5, 0, 7)
      g.fill()
      say(t, x + 9, top + 8, night.label)
      return x + long[k] + pad
    }, from + pad)
  g.textAlign = 'center'
  gates.forEach((x, a) => {
    const cx = left + wide * (a + 0.5),
      now = gateAt(flow, x, t),
      /** 第 j 个人站的地方：一排排往上堆，每排从中间往两边站 */
      spot = (j: number): Pt => {
        const k = j % row
        return [
          cx + ((k + 1) >> 1) * (k & 1 ? 1 : -1) * gap + (dice(j, a) - 0.5) * 1.2,
          floor - 5 - Math.floor(j / row) * gap,
        ]
      },
      ends = [now.lost, now.lost + now.platform, now.lost + now.platform + now.queue].map((n) => Math.round(n / per)),
      fill = (color: string, pts: Pt[]) => {
        g.fillStyle = color
        g.beginPath()
        for (const [px, py] of pts) {
          g.moveTo(px + 1.75, py)
          g.arc(px, py, 1.75, 0, 7)
        }
        g.fill()
      },
      stack = (from: number, to: number) => Array.from({ length: to - from }, (_, j) => spot(from + j))
    // 正走过来的：从场馆落到这一堆的顶上
    const walk: Pt[] = [],
      [, py] = spot(ends[2])
    for (let i = Math.max(0, Math.floor(t - flow.t0) - x.walk); i <= t - flow.t0; i++)
      for (let j = dots(x.out[i] ?? 0, per, i, a) - 1; j >= 0; j--) {
        const u = (t - flow.t0 - i - dice(j, i)) / x.walk
        if (u < 0 || u > 1) continue
        const side = (dice(i, j + 99) - 0.5) * (8 + u * wide * 0.5)
        walk.push([exit[0] + (cx - exit[0]) * u + side, exit[1] + 8 + (py - exit[1] - 8) * u])
      }
    fill(night.label, walk)
    fill(night.lost, stack(0, ends[0]))
    fill(PALE, stack(ends[0], ends[1]))
    fill(night.lamp, stack(ends[1], ends[2]))
    g.fillStyle = night.out
    g.fillRect(cx - wide / 2 + 5, floor, wide - 10, 1)
    // 刚开走的车从站台下面滑出去
    for (const { line, ago } of leaving(flow, net, x.station, t, 1.2)) {
      const u = ago / 1.2,
        left = cx - 10 + u * (wide / 2 - 4)
      g.save()
      g.globalAlpha = 1 - u * u
      g.strokeStyle = net.pack.lines[line].c
      g.lineWidth = 6
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(left, floor + 8)
      g.lineTo(left + 20, floor + 8)
      g.stroke()
      g.restore()
    }
    say(net.pack.stations[x.station].n, cx, floor + 23, night.ink, 12, 600)
    const wait = now.queue + now.platform
    if (wait >= 25) say(`在等 约 ${about(wait)}`, cx, floor + 38, night.label)
    if (now.lost >= 25) say(`没赶上 约 ${about(now.lost)}`, cx, floor + (wait >= 25 ? 52 : 38), night.lost)
  })
  g.fillStyle = night.land
  g.strokeStyle = night.ink
  g.lineWidth = 1.5
  g.beginPath()
  g.arc(exit[0], exit[1], 5, 0, 7)
  g.fill()
  g.stroke()
  g.textAlign = 'left'
  say(venue, exit[0] + 11, exit[1], night.ink, 12, 600)
  g.restore()
}
