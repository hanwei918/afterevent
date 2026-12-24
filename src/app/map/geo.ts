export type Pt = [number, number]
/** 经纬度 → 0..1 的墨卡托平面 */
export function world(lng: number, lat: number): Pt {
  const s = Math.sin((lat * Math.PI) / 180)
  return [lng / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]
}
export function unworld(x: number, y: number): Pt {
  const n = Math.PI - 2 * Math.PI * y
  return [(x - 0.5) * 360, (180 / Math.PI) * Math.atan(Math.sinh(n))]
}

export interface Poly {
  pts: Pt[]
  cum: number[]
  len: number
}
export function poly(pts: Pt[]): Poly {
  const cum = [0]
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  return { pts, cum, len: cum[cum.length - 1] }
}
export function along(p: Poly, f: number, reverse = false): Pt {
  const target = p.len * Math.min(1, Math.max(0, reverse ? 1 - f : f))
  let i = 1
  while (i < p.cum.length - 1 && p.cum[i] < target) i++
  const a = p.cum[i - 1],
    b = p.cum[i]
  const u = b > a ? (target - a) / (b - a) : 0
  return [p.pts[i - 1][0] + (p.pts[i][0] - p.pts[i - 1][0]) * u, p.pts[i - 1][1] + (p.pts[i][1] - p.pts[i - 1][1]) * u]
}
