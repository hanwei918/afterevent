/** 地图上几样公用的东西：每段轨道的走向、一帧画面、不打架的字 */
import type { NetworkPack } from '../../engine/network.ts'
import { segments } from '../analysis/flow.ts'
import { poly, world, type Poly, type Pt } from './geo.ts'

/** 往哪画、怎么投影。project 收 world() 的坐标，回屏幕像素；z 是线宽和字的倍数，和 stage.ts 的算法一样取 k / 330000 */
export interface Frame {
  g: CanvasRenderingContext2D
  project: (p: Pt) => Pt
  z: number
  w: number
  h: number
}
export const FONT = '"AE Num","AE Sans","PingFang SC","Microsoft YaHei",sans-serif'

/** 每段轨道的走向，顺序同 flow.ts 的 segments()。tracks 是 data/geo/tracks.json 的 seg */
export function railPaths(pack: NetworkPack, tracks: Record<string, [number, number][]>): Poly[] {
  const S = pack.stations
  return segments(pack).map(({ line, a, b }) => {
    const raw = tracks[`${pack.lines[line].n}|${S[a].n}|${S[b].n}`]
    return poly(
      (raw?.length > 1 ? raw : [a, b].map((i) => [S[i].x ?? 116.4, S[i].y ?? 39.9] as Pt)).map(([x, y]) => world(x, y)),
    )
  })
}
/** 照着折线走一遍，接下来 stroke 或 fill 由调用的人定 */
export function follow(f: Frame, pts: Pt[]) {
  pts.forEach((p, i) => {
    const [x, y] = f.project(p)
    i ? f.g.lineTo(x, y) : f.g.moveTo(x, y)
  })
}

export type Box = [left: number, top: number, right: number, bottom: number]
/** 摆字：右、左、上、下挨个试，哪边不压着别的字就放哪边，都不行就不写。先写要紧的。keep 是已经占着的地方 */
export function labeler({ g, w, h }: Frame, halo: string, keep: Box[] = []) {
  const taken = [...keep]
  return (text: string, x: number, y: number, o: { size: number; weight?: number; color: string; gap?: number }) => {
    g.font = `${o.weight ?? 600} ${o.size}px ${FONT}`
    const wide = g.measureText(text).width,
      tall = o.size * 1.25,
      gap = o.gap ?? 8
    for (const [ax, ay] of [
      [x + gap, y],
      [x - gap - wide, y],
      [x - wide / 2, y - gap - tall / 2],
      [x - wide / 2, y + gap + tall / 2],
    ]) {
      const b: Box = [ax - 3, ay - tall / 2, ax + wide + 3, ay + tall / 2]
      if (b[0] < 4 || b[1] < 4 || b[2] > w - 4 || b[3] > h - 4) continue
      if (taken.some((c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1])) continue
      taken.push(b)
      g.textBaseline = 'middle'
      g.lineJoin = 'round'
      g.strokeStyle = halo
      g.lineWidth = 4.5
      g.globalAlpha = 0.9
      g.strokeText(text, ax, ay)
      g.globalAlpha = 1
      g.fillStyle = o.color
      g.fillText(text, ax, ay)
      return true
    }
    return false
  }
}
