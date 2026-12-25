/** 大地图上单看一条接驳路线，或者从检票口走到上客点的几条路：镜头怎么摆，两头的点和路怎么画 */
import { night } from '../text/theme.ts'
import { aim, distAt, scaleOf, zoomOf, type Camera, type Seen } from './camera.ts'
import type { Pt } from './geo.ts'

/** 单看时要写名字的一头 */
export interface End {
  name: string
  /** 接在名字后面的几分钟 */ count: string
  at: Pt
}
export interface Solo {
  /** 只亮哪一条接驳路线，写去处的站号；-1 是看走路 */ stop: number
  ends: End[]
  /** 走路的几条；guess 是按直线估的，画成虚线 */ walks: { pts: Pt[]; guess: boolean }[]
  /** 散场的人走的几条路，画成一条宽带 */ crowd?: Pt[][]
  /** 绕开人流的接驳路线 */ around?: Pt[][]
  /** 都要放进画面的点 */ all: Pt[]
  /** 最多放大到几级，不写就是看得见半个城 */ most?: number
}
export interface Pad {
  l: number
  t: number
  r: number
  b: number
}

/** 正上方往下看，把这几个点都放进画面。most 是最多放大到几级，再大就看不出在城里哪儿了 */
export function frame(cam: Camera, pts: Pt[], pad: Pad, most = 14.2): Camera {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  const { w, h } = cam,
    k = Math.min(
      scaleOf(most),
      Math.max(60, w - pad.l - pad.r) / Math.max(1e-9, x1 - x0),
      Math.max(60, h - pad.t - pad.b) / Math.max(1e-9, y1 - y0),
    )
  return aim(
    { ...cam, k, pitch: 0, rot: 0, dist: distAt(w, h, zoomOf(k)) },
    [(x0 + x1) / 2, (y0 + y1) / 2],
    (pad.l + w - pad.r) / 2,
    (pad.t + h - pad.b) / 2,
  )
}

/** 走路的几条和两头的圈。接驳路线本身由 stage.ts 画 */
export function drawSolo(g: CanvasRenderingContext2D, x: Solo, see: (x: number, y: number) => Seen, z: number) {
  const draw = (pts: Pt[], color: string, wide: number, alpha = 1) => {
    g.strokeStyle = color
    g.lineWidth = wide * Math.min(1.3, z)
    g.globalAlpha = alpha
    g.beginPath()
    pts.forEach((p, i) => {
      const [a, b] = see(p[0], p[1])
      i ? g.lineTo(a, b) : g.moveTo(a, b)
    })
    g.stroke()
  }
  for (const p of x.crowd ?? []) draw(p, night.lost, 16, 0.3)
  for (const p of x.crowd ?? []) draw(p, night.lost, 3, 0.9)
  for (const p of x.around ?? []) draw(p, night.land, 9)
  for (const p of x.around ?? []) draw(p, night.bus, 5)
  g.globalAlpha = 1
  for (const w of x.walks)
    for (const [color, wide] of [
      [night.land, 6],
      [night.ink, 2.5],
    ] as const) {
      g.strokeStyle = color
      g.lineWidth = wide * Math.min(1.3, z)
      g.setLineDash(w.guess && color === night.ink ? [7, 7] : [])
      g.beginPath()
      w.pts.forEach((p, i) => {
        const [a, b] = see(p[0], p[1])
        i ? g.lineTo(a, b) : g.moveTo(a, b)
      })
      g.stroke()
    }
  g.setLineDash([])
  g.lineWidth = 3
  for (const e of x.ends) {
    const [a, b] = see(e.at[0], e.at[1])
    g.fillStyle = night.land
    g.strokeStyle = night.ink
    g.beginPath()
    g.arc(a, b, 6.5, 0, 7)
    g.fill()
    g.stroke()
  }
}
