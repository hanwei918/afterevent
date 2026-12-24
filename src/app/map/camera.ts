/** 斜着看地面的镜头。算法和高德 JS API 三维视图一致（2026-12-24 用 lngLatToContainer 逐点对过，差不到 0.1 像素），
 *  所以接了高德时，人和楼能严丝合缝地站在它的地图上；没接高德时，用同一个镜头看自带的街区。
 *  全城视图是俯仰为 0 的同一个镜头，从全城推到站口，一路都是它 */
import type { Pt } from './geo.ts'
import { KM } from './people.ts'

export interface Camera {
  /** 画面中心对着哪里，世界坐标（见 geo.ts 的 world） */
  x: number
  y: number
  /** 世界坐标一个单位多少像素，等于 256 × 2 的缩放级次方 */
  k: number
  /** 俯仰：0 是正上方往下看，单位度 */
  pitch: number
  /** 转了多少度，和高德的 rotation 同号 */
  rot: number
  /** 镜头离画面中心多远，像素。平时用 distAt 算，接上高德再用 distOf 量一遍 */
  dist: number
  /** 画面多大。单子抽出来时，画面只算没被盖住的那一块 */
  w: number
  h: number
}

const RAD = Math.PI / 180
/** 缩放级，和高德的同一把尺 */
export const zoomOf = (k: number) => Math.log2(k / 256)
export const scaleOf = (zoom: number) => 256 * 2 ** zoom
/** 画面这么小，一次只摆得下场馆和一个站 */
export const cramped = (w: number, h: number) => w < 640 || h < 480
/** 高德的地图框放大几倍、再缩小显示：它要到 16.8 级才把楼立起来，这样在相当于 16 级的范围里也看得到楼。
 *  1440×900 上要 2.2 倍，场馆南北两个站才一起进画面；手机上画面小，要站得更远才装得下，放得更多 */
export const wideOf = (w: number, h: number) => (cramped(w, h) ? 2.7 : 2.2)
/** 镜头有多远。高德的视角随缩放级收窄，每大一级收一度，17 级是 39 度（2026-12-24 在 11 到 18 级、三种画面高度下量过，差不到千分之一）。
 *  画面放大过，要按放大后的那一级算；正上方看时远近不影响画面 */
export const distAt = (w: number, h: number, zoom: number) =>
  h / 2 / Math.tan(((56 - zoom - Math.log2(wideOf(w, h))) / 2) * RAD)
/** 屏幕坐标，和那一点上一像素被放大了几倍；在镜头后面的回 0 */
export type Seen = [sx: number, sy: number, scale: number]
/** 把世界坐标投到屏幕上。up 是离地高度，单位米 */
export function lens(c: Camera): (x: number, y: number, up?: number) => Seen {
  const cr = Math.cos(c.rot * RAD),
    sr = Math.sin(c.rot * RAD),
    cp = Math.cos(c.pitch * RAD),
    sp = Math.sin(c.pitch * RAD),
    meter = (KM / 1000) * c.k,
    { x: x0, y: y0, k, dist: D } = c,
    mx = c.w / 2,
    my = c.h / 2
  return (x, y, up = 0) => {
    const dx = (x - x0) * k,
      dy = (y - y0) * k,
      X = dx * cr - dy * sr,
      Y = dx * sr + dy * cr,
      Z = up * meter,
      near = D - Y * sp - Z * cp
    if (near < D * 0.05) return [0, 0, 0]
    const f = D / near
    return [mx + X * f, my + (Y * cp - Z * sp) * f, f]
  }
}
/** 屏幕上这一点对着地面哪里；在地平线以上回 null */
export function ground(c: Camera, sx: number, sy: number): [number, number] | null {
  const cr = Math.cos(c.rot * RAD),
    sr = Math.sin(c.rot * RAD),
    cp = Math.cos(c.pitch * RAD),
    sp = Math.sin(c.pitch * RAD),
    u = sx - c.w / 2,
    v = sy - c.h / 2,
    // v = Y cp D / (D - Y sp)
    Y = (v * c.dist) / (cp * c.dist + v * sp)
  if (!(cp * c.dist + v * sp > c.dist * 0.05)) return null
  const X = (u * (c.dist - Y * sp)) / c.dist,
    dx = X * cr + Y * sr,
    dy = -X * sr + Y * cr
  return [c.x + dx / c.k, c.y + dy / c.k]
}
/** 从画面中心正南（转过去以后是正下方）一点量出镜头有多远：off 是没斜之前离中心几像素，seen 是斜过以后几像素 */
export function distOf(off: number, seen: number, pitch: number): number {
  const s = off * Math.sin(pitch * RAD),
    r = seen / (off * Math.cos(pitch * RAD))
  return (r * s) / (r - 1)
}

/** 挪动镜头，让地面上的 p 正好落在屏幕的 (sx, sy)。拖动、缩放、推近，都靠它把手底下的那一点按住 */
export function aim(c: Camera, p: Pt, sx: number, sy: number): Camera {
  const g = ground({ ...c, x: 0, y: 0 }, sx, sy)
  return g ? { ...c, x: p[0] - g[0], y: p[1] - g[1] } : c
}

const smooth = (u: number) => {
  const x = Math.min(1, Math.max(0, u))
  return x * x * (3 - 2 * x)
}
/** 起步和落定都慢，中间快 */
export const pace = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2)
/** 从 a 飞到 b 的途中，u 从 0 到 1。p 是盯着看的地方：它在屏幕上走一条直线，城从它四周退开。
 *  先落下来，再把镜头放斜，免得半空里看见天边 */
export function flight(a: Camera, b: Camera, p: Pt, u: number): Camera {
  if (u <= 0) return a
  if (u >= 1) return b
  const e = pace(u),
    /** 离地近的那一头 */
    low = b.k > a.k ? e : 1 - e,
    tip = smooth((low - 0.3) / 0.7),
    [up, down] = b.k > a.k ? [a, b] : [b, a],
    turn = ((((down.rot - up.rot) % 360) + 540) % 360) - 180,
    k = a.k * (b.k / a.k) ** e,
    [x0, y0] = lens(a)(...p),
    [x1, y1] = lens(b)(...p),
    c = {
      ...b,
      k,
      pitch: up.pitch + (down.pitch - up.pitch) * tip,
      rot: up.rot + turn * tip,
      dist: distAt(b.w, b.h, zoomOf(k)),
    }
  return aim(c, p, x0 + (x1 - x0) * e, y0 + (y1 - y0) * e)
}
