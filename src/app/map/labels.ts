/** 全城图上的字写在哪：不出画面，不压标题、图例、看台和别的字，再挑底下最空的一边 */
import { hit, type Box } from './angle.ts'
import type { Pt } from './geo.ts'

const CELL = 8
/** 灯和要看清楚的路，落在画面的哪些格子里 */
export class Litter {
  private w = 0
  private h = 0
  private on = new Uint8Array()
  clear(w: number, h: number) {
    this.w = Math.ceil(w / CELL)
    this.h = Math.ceil(h / CELL)
    if (this.on.length === this.w * this.h) this.on.fill(0)
    else this.on = new Uint8Array(this.w * this.h)
  }
  add(x: number, y: number) {
    const i = Math.floor(x / CELL),
      j = Math.floor(y / CELL)
    if (i >= 0 && j >= 0 && i < this.w && j < this.h) this.on[j * this.w + i] = 1
  }
  line([x0, y0]: number[], [x1, y1]: number[]) {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (CELL * 0.7)) || 1
    for (let i = 0; i <= n; i++) this.add(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n)
  }
  /** 这一块底下，几成的格子里有东西 */
  under([l, t, r, b]: Box): number {
    let n = 0,
      all = 0
    for (let j = Math.floor(t / CELL); j <= Math.floor(b / CELL); j++)
      for (let i = Math.floor(l / CELL); i <= Math.floor(r / CELL); i++) {
        all++
        if (i >= 0 && j >= 0 && i < this.w && j < this.h) n += this.on[j * this.w + i]
      }
    return n / all
  }
}

/** 一行字：指着哪一点，离它多远，多宽多高 */
export interface Line {
  at: Pt
  gap: number
  w: number
  h: number
}
/** 右、左、上、下四个地方挑一个，回第几个和占的框。last 是上次写在哪，差不多就不动，免得播放时来回跳。
 *  must：再挤也得写，实在让不开就压着。写不下回 null */
export function spotFor(
  { at: [x, y], gap, w, h }: Line,
  [W, H]: [number, number],
  taken: Box[],
  under: (b: Box) => number,
  last = -1,
  must = false,
): { i: number; box: Box } | null {
  let best: { i: number; box: Box; cost: number } | null = null
  for (const [i, [l, m]] of [
    [x + gap, y],
    [x - gap - w, y],
    [x - w / 2, y - gap - h / 2 + 2],
    [x - w / 2, y + gap + h / 2 - 2],
  ].entries()) {
    const box: Box = [l - 4, m - h / 2, l + w + 4, m + h / 2]
    if (box[0] < 6 || box[2] > W - 6 || box[1] < 6 || box[3] > H - 6) continue
    const bad = taken.some((q) => hit(box, q)),
      share = under(box)
    // 底下密密的都是灯，写了也看不清
    if (!must && (bad || share > 0.8)) continue
    const cost = i * 0.12 + share + (bad ? 10 : 0) - (i === last ? 0.25 : 0)
    if (!best || cost < best.cost) best = { i, box, cost }
  }
  return best
}
