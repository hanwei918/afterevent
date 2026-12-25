/** 接驳车绕开散场人流，一直做到司机手里：先看哪几条线要穿过人走的路，再请高德绕开算一次，
 *  最后在绕开的路上挑一个途经点，照「只带这一个点」的走法再问一遍，确认不穿人流，才写进导航链接。
 *  高德 URI 的驾车导航最多带一个途经点 */
import type { AmapRest, Drive, LngLat } from './rest.ts'
import { avoidAreas, meets } from './skirt.ts'

export interface Detour {
  stop: number
  was: Drive
  /** 绕开以后；高德没给就是空的 */ now: Drive | null
  /** 核过的途经点：带上它，平常的导航也不穿人流 */ via: LngLat | null
}
const KX = 111320 * Math.cos((39.95 * Math.PI) / 180),
  KY = 110574
const off = (p: LngLat, a: LngLat, b: LngLat): number => {
  const [px, py] = [(p[0] - a[0]) * KX, (p[1] - a[1]) * KY],
    [dx, dy] = [(b[0] - a[0]) * KX, (b[1] - a[1]) * KY],
    n = dx * dx + dy * dy,
    t = n ? Math.max(0, Math.min(1, (px * dx + py * dy) / n)) : 0
  return Math.hypot(px - t * dx, py - t * dy)
}
const away = (p: LngLat, road: LngLat[]) =>
  road.slice(1).reduce((m, b, i) => Math.min(m, off(p, road[i], b)), road.length ? Infinity : 0)

/** 绕行的路上，离原来那条最远的几个点，彼此隔开；离原路不到 60 米的挑了也拉不过去 */
export function viaPoints(was: LngLat[], now: LngLat[], most = 2): LngLat[] {
  const xs = now.map((p) => ({ p, d: away(p, was) })).filter((x) => x.d >= 60),
    out: LngLat[] = []
  xs.sort((a, b) => b.d - a.d)
  for (const { p } of xs) {
    if (out.length >= most) break
    if (out.every((q) => off(p, q, q) > 200)) out.push(p)
  }
  return out
}

/** ways 是人走的路，drives 是照平时的路查过的几条线 */
export async function detours(
  api: Pick<AmapRest, 'drive'>,
  from: LngLat,
  ways: LngLat[][],
  drives: Iterable<readonly [number, Drive]>,
  to: (stop: number) => LngLat,
  signal?: AbortSignal,
): Promise<Detour[]> {
  const areas = avoidAreas(ways),
    out: Detour[] = [],
    lost = (e: unknown) => {
      if (signal?.aborted) throw e
      return null
    }
  for (const [stop, was] of drives) {
    if (!meets(was.path, areas)) continue
    const now = await api.drive(from, to(stop), signal, false, areas).catch(lost)
    let via: LngLat | null = null
    for (const p of now ? viaPoints(was.path, now.path) : []) {
      const x = await api.drive(from, to(stop), signal, false, [], p).catch(lost)
      if (x && !meets(x.path, areas)) {
        via = p
        break
      }
    }
    out.push({ stop, was, now, via })
  }
  return out
}
