/** 高德静态地图：真实道路上画出接驳路线和上客点。每次现取，图只在内存里，不存盘，也不随协调会单打印 */
import type { LngLat } from './rest.ts'

export interface Still {
  size: [number, number]
  /** 高德最多收 4 条 */
  paths: LngLat[][]
  /** 起点这类要一眼找到的点：红色大头针，里面一个字 */
  marks: { text: string; at: LngLat }[]
  /** 地名，最多 10 个，每个 15 个字以内。main 是上客点，用红底，和车站分开 */
  labels: { text: string; at: LngLat; main?: boolean }[]
}
export const MAX_PATHS = 4

/** 一条路线几百个拐点，全写进网址会太长：去掉几乎在一条直线上的点，直到不超过 max 个 */
export function thin(path: LngLat[], max = 60): LngLat[] {
  if (path.length <= max) return path
  const k = Math.cos((path[0][1] * Math.PI) / 180),
    keep = (eps: number): LngLat[] => {
      const on = new Uint8Array(path.length)
      on[0] = on[path.length - 1] = 1
      const todo: [number, number][] = [[0, path.length - 1]]
      while (todo.length) {
        const [a, b] = todo.pop()!,
          [x0, y0] = path[a],
          dx = (path[b][0] - x0) * k,
          dy = path[b][1] - y0,
          len = Math.hypot(dx, dy)
        let far = 0,
          at = -1
        for (let i = a + 1; i < b; i++) {
          const px = (path[i][0] - x0) * k,
            py = path[i][1] - y0,
            d = len ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py)
          if (d > far) {
            far = d
            at = i
          }
        }
        if (far > eps) {
          on[at] = 1
          todo.push([a, at], [at, b])
        }
      }
      return path.filter((_, i) => on[i])
    }
  for (let eps = 0.0001; ; eps *= 1.6) {
    const x = keep(eps)
    if (x.length <= max) return x
  }
}

const at = (p: LngLat) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`
/** 逗号、冒号、分号、竖线是高德用来分隔的，地名里不能有 */
const word = (t: string) => t.replace(/[,:;|，：；｜\s]/g, '').slice(0, 15)
/** 图按 2 倍像素取，在网页里只有约 360 像素宽：线宽和字号都要写大一倍，不然看不清 */
export function stillQuery(x: Still): Record<string, string> {
  const paths = x.paths
    .filter((p) => p.length > 1)
    .slice(0, MAX_PATHS)
    .map((p) => `8,0x1a49c8,1,,:${thin(p).map(at).join(';')}`)
  return {
    size: x.size.join('*'),
    scale: '2',
    traffic: '1',
    ...(x.marks.length
      ? {
          markers: x.marks
            .slice(0, 10)
            .map((m) => `large,0xc8372d,${[...m.text][0]}:${at(m.at)}`)
            .join('|'),
        }
      : {}),
    ...(x.labels.length
      ? {
          labels: x.labels
            .slice(0, 10)
            .map((m) => `${word(m.text)},0,1,22,0xffffff,${m.main ? '0xc8372d' : '0x1a49c8'}:${at(m.at)}`)
            .join('|'),
        }
      : {}),
    ...(paths.length ? { paths: paths.join('|') } : {}),
  }
}
