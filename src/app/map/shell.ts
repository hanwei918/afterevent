/** 点云底上的场馆：照它真实的形状，用暖色的点把檐口、屋架、墙上的斜撑和看台描出来，是画面上最亮的一处。
 *  点钉在场馆身上，转镜头时不会顺着线爬 */
import { night } from '../text/theme.ts'
import { frameOf, outline } from './blocks.ts'
import { lens, type Camera } from './camera.ts'
import type { Pt } from './geo.ts'
import { M } from './gate.ts'

type Spot = [east: number, south: number, up: number]
/** 要描的一条线 */
interface Rib {
  at: Spot[]
  /** 每个拐点离开头多远 */
  run: number[]
  /** 多亮，点多大 */
  glow: number
  size: number
  /** 在屋顶上、在开口里面，还是在墙上。墙上的只画朝着镜头的那几面 */
  on: 'roof' | 'in' | 'wall'
  /** 在第几面墙上；墙脚那一圈挨个数，不填 */
  wall?: number
}
interface Shell {
  /** 原点的世界坐标 */
  o: Pt
  foot: Spot[]
  eave: Spot[]
  /** 屋顶开口的一圈，没有开口时是空的 */
  hole: Spot[]
  ribs: Rib[]
}
/** 亮的檐口、开口，次一等的屋架，最暗的看台 */
const RIM = [1, 1.15],
  STEEL = [0.62, 0.9],
  SEAT = [0.32, 0.75]
const shells = new Map<string, Shell>()
function shellOf(venue: string): Shell | null {
  const had = shells.get(venue),
    d = had ? null : frameOf(venue)
  if (!d) return had ?? null
  const { skin, lines, lean, seats, pitch } = d,
    [foot, eave, ...roof] = skin,
    n = foot.length,
    ribs: Rib[] = [],
    add = (at: Spot[], on: Rib['on'], [glow, size]: number[], wall?: number) => {
      const run = [0]
      for (let i = 1; i < at.length; i++) run.push(run[i - 1] + Math.hypot(...at[i].map((v, e) => v - at[i - 1][e])))
      ribs.push({ at, run, glow, size, on, wall })
    },
    ring = (r: Spot[]) => [...r, r[0]]
  add(ring(foot), 'wall', STEEL)
  add(ring(eave), 'roof', RIM)
  roof.forEach((r, k) => add(ring(r), 'roof', k + 1 < roof.length ? STEEL : RIM))
  for (const l of lines) add(l, 'roof', STEEL)
  // 数据里没写屋架的，从檐口往里描一条条肋
  if (!lines.length) roof.forEach((r, k) => r.forEach((p, i) => i % 2 || add([skin[k + 1][i], p], 'roof', STEEL)))
  foot.forEach((p, i) => {
    const j = (i + 1) % n,
      panes = Math.max(1, Math.round(Math.hypot(foot[j][0] - p[0], foot[j][1] - p[1]) / 8)),
      part = (a: Spot, b: Spot, u: number) => a.map((v, e) => v + (b[e] - v) * u) as Spot
    // 鸟巢墙上是斜撑，往两边各错开几个点；别的馆是竖着的窗格，八米一道
    if (lean) i % lean || [lean, n - lean].forEach((e) => add([foot[(i + e) % n], eave[i]], 'wall', STEEL, i))
    else
      for (let k = 0; k < panes; k++)
        add([part(p, foot[j], k / panes), part(eave[i], eave[j], k / panes)], 'wall', STEEL, i)
  })
  for (const r of [...seats, pitch]) if (r.length) add(ring(r), 'in', SEAT)
  const s: Shell = { o: d.o, foot, eave, hole: seats.length ? skin[skin.length - 1] : [], ribs }
  shells.set(venue, s)
  return s
}

/** 画面上隔几像素一个点；凑近了也不密过两米一个 */
const GAP = 3.1
const LEAST = 2
export function drawShell(g: CanvasRenderingContext2D, c: Camera, venue: string): boolean {
  const s = shellOf(venue),
    body = outline(c, venue)
  if (!s || !body.length) return false
  const see = lens(c),
    on = ([x, y, up]: Spot) => see(s.o[0] + x * M, s.o[1] + y * M, up),
    trace = (r: number[][]) => {
      g.beginPath()
      r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
      g.closePath()
    },
    // 隔 2 的整数次方米一个点。拉远时先淡掉一半再撤，不会一下子少一半
    level = Math.max(Math.log2(LEAST), Math.log2(GAP / (c.k * M))),
    step = 2 ** Math.floor(level),
    spare = 1 - (level % 1),
    low = s.foot.map(on),
    high = s.eave.map(on),
    far = low.reduce((a, p) => a + p[2], 0) / low.length,
    facing = low.map(([x, y], i) => {
      const [u, v] = low[(i + 1) % low.length]
      return (u - x) * (high[i][1] - y) > (v - y) * (high[i][0] - x)
    }),
    full = g.globalAlpha,
    dots = (inside: boolean) => {
      // 一样亮的攒在一起画
      const pots = new Map<number, Path2D>()
      for (const { at, run, glow, size, on: part, wall } of s.ribs) {
        if ((part === 'in') !== inside || (wall != null && !facing[wall])) continue
        for (let k = 0, i = 1; k * step <= run[run.length - 1]; k++) {
          while (i < run.length - 1 && run[i] < k * step) i++
          if (part === 'wall' && wall == null && !facing[i - 1]) continue
          const u = (k * step - run[i - 1]) / (run[i] - run[i - 1] || 1),
            [x, y, f] = on(at[i].map((v, e) => at[i - 1][e] + (v - at[i - 1][e]) * u) as Spot),
            // 近的一侧亮，远的一侧暗，看得出前后
            key = Math.round(12 * glow * (k % 2 ? spare : 1) * Math.min(1, Math.max(0.35, 0.72 + (f / far - 1) * 3))),
            r = size * f ** 0.6
          if (!f || !key) continue
          if (!pots.has(key)) pots.set(key, new Path2D())
          pots.get(key)!.moveTo(x + r, y)
          pots.get(key)!.arc(x, y, r, 0, 7)
        }
      }
      g.fillStyle = night.lamp
      for (const [key, p] of pots) {
        g.globalAlpha = (full * key) / 12
        g.fill(p)
      }
    }
  // 先垫一块暗的，后面的楼不从点中间透出来
  g.fillStyle = night.land
  g.globalAlpha = full * 0.88
  trace(body)
  g.fill()
  if (s.hole.length) {
    g.save()
    trace(s.hole.map(on))
    g.clip()
    dots(true)
    g.restore()
  }
  dots(false)
  g.globalAlpha = full
  return true
}
