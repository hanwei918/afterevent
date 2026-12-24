import { useEffect, useRef } from 'preact/hooks'
import { effect, signal } from '@preact/signals'
import { clock } from '../../engine/network.ts'
import { bandOf, lastOf, lastText, nearest, type AtlasData } from '../analysis/atlas.ts'
import { called, pickOf } from '../state/city.ts'
import { small } from '../state/layout.ts'
import { city } from '../state/page.ts'
import { packs } from '../state/store.ts'
import { night } from '../text/theme.ts'
import {
  cellsOf,
  DARK,
  drawCell,
  drawGround,
  drawLamps,
  drawLines,
  drawNames,
  gridOf,
  groundOf,
  LAMPS,
  LIT,
  MARKS,
  snapTo,
  WAVES,
  type Grid,
  type Mark,
} from '../map/atlas.ts'
import { underCity } from '../map/amap.ts'
import { config } from '../live/live.ts'
import { unworld, world, type Pt } from '../map/geo.ts'
import { railPaths, type Box, type Frame } from '../map/rails.ts'
import type { MapData } from '../map/stage.ts'

/** 墨卡托平面是 0 到 1，乘 k 再挪到画面上 */
interface Viewport {
  k: number
  tx: number
  ty: number
  w: number
  h: number
}

/** 图例上指着哪一档：只留这一档亮着 */
export const only = signal<number | null>(null)
/** 鼠标指着的站和它在图上的位置；station 是 null 时，说附近没有地铁站 */
const tip = signal<{ x: number; y: number; station: number | null } | null>(null)
/** 地图被拖开或放大过：标题和图例底下可能有灯，要垫一块底色 */
export const strayed = signal(false)

/** 一盏灯从旧颜色变到新颜色要多久，前后几拨错开多久 */
const FADE = 170,
  LAG = 34
const mixed = new Map<string, string>()
const mix = (a: string, b: string, p: number): string => {
  const key = `${a}${b}${p}`
  let c = mixed.get(key)
  if (!c) {
    const [x, y] = [a, b].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))
    c = `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * p)).join()})`
    mixed.set(key, c)
  }
  return c
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** 选了站，让右边（手机上是下面）的那一段露出来 */
export const showPick = () =>
  requestAnimationFrame(() =>
    requestAnimationFrame(() =>
      document.querySelector('.city-pick')?.scrollIntoView({
        // 手机上那一段常比地图下面剩的地方还高，对齐底边的话，标题就藏到地图底下去了
        block: small.peek() ? 'start' : 'nearest',
        behavior: calm() ? 'auto' : 'smooth',
      }),
    ),
  )

export function CityMap({ data, d, onPick }: { data: MapData; d: AtlasData; onPick: (name: string) => void }) {
  const box = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    base = useRef<HTMLDivElement>(null),
    pick = useRef(onPick),
    act = useRef({ reset: () => {}, zoom: (_: number) => {} })
  const net = packs.value!.networks.weekend
  pick.current = onPick

  useEffect(() => {
    const el = box.current!,
      cv = canvas.current!,
      g = cv.getContext('2d')!,
      cells = cellsOf(net),
      ground = groundOf(data.basemap.features),
      rails = railPaths(net, data.tracks),
      far = net.stations.findIndex((s) => s.n === '大兴机场'),
      /** 地方小：手机，和矮的电脑屏 */
      tight = () => small.peek() || el.clientHeight < 460,
      /** 整张图的四边。地方小时，单独一块的大兴机场先不管，免得城被压小 */
      span = () => {
        const all = cells.flatMap((x, i) => (tight() && i === far ? [] : x))
        return [0, 1].map((k) => [Math.min(...all.map((p) => p[k])), Math.max(...all.map((p) => p[k]))])
      }
    let vp: Viewport = { k: 1, tx: 0, ty: 0, w: 0, h: 0 },
      dpr = 1,
      home = 1,
      moved = false,
      frame = 0,
      grid: Grid | null = null,
      onAmap = false,
      amapUnder: ReturnType<typeof underCity> | null = null
    // 每个站的灯：从什么颜色，变到什么颜色，什么时候开始变
    const n = net.stations.length,
      from = Array<string>(n).fill(DARK),
      to = Array<string>(n).fill(DARK),
      since = new Float64Array(n)
    let first = true,
      until = 0

    /** 灯该是什么颜色变了：从眼下的颜色接着变，不从头来 */
    const relight = () => {
      const c = city.value,
        row = lastOf(d, pickOf(d, c)),
        // 拖到某一刻时只分亮和灭，图例上留住的那一档不作数
        band = c.at == null ? only.value : null,
        now = performance.now(),
        quick = calm()
      row.forEach((v, i) => {
        const b = bandOf(v),
          want = band != null ? (b === band ? LAMPS[b] : DARK) : c.at == null ? LAMPS[b] : v >= c.at ? LIT : DARK
        if (want === to[i]) return
        from[i] = now - since[i] < FADE / 2 ? from[i] : to[i]
        to[i] = want
        // 刚打开时从最晚的一档亮起，一档一档往早里亮，正好把图例念一遍
        since[i] = quick ? -1e9 : first && c.at == null ? now + (LAMPS.length - 1 - b) * 110 : now
        until = Math.max(until, since[i] + FADE + LAG * WAVES)
      })
      first = false
      ask()
    }
    const paint = () => {
      frame = 0
      const { w, h, k, tx, ty } = vp,
        now = performance.now(),
        c = city.peek(),
        row = lastOf(d, pickOf(d, c)),
        z = k / 330000
      if (!w || !h) return
      const project = ([x, y]: Pt): Pt => [x * k + tx, y * k + ty],
        f: Frame = { g, project, z, w, h }
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (onAmap) {
        // 底下是高德：地面让给它，灯透一点，路从灯底下看得见
        g.clearRect(0, 0, w, h)
        g.globalAlpha = 0.9
      } else drawGround(f, ground)
      const step = Math.round((small.peek() ? 4 : z > 2.4 ? 6 : 5) * dpr)
      grid ??= gridOf(
        cells,
        (p) => project(p).map((v) => v * dpr) as Pt,
        w * dpr,
        h * dpr,
        step,
        step - Math.max(1, Math.round(1.25 * dpr)),
      )
      g.setTransform(1, 0, 0, 1, 0, 0)
      drawLamps(g, grid, (i, wave) => {
        const u = Math.min(1, Math.max(0, (now - since[i] - wave * LAG) / FADE))
        return u >= 1 ? to[i] : u <= 0 ? from[i] : mix(from[i], to[i], Math.round(u * 6) / 6)
      })
      g.globalAlpha = 1
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawLines(f, rails)
      const at = tip.peek()?.station,
        chosen = c.stations.map((x) => d.stations.indexOf(x)).filter((i) => i >= 0)
      if (at != null && !chosen.includes(at)) drawCell(f, cells[at], night.label, 1.5)
      // 地块太小，描出来是一截碎线，只画点外面那个方框
      const wide = (cell: Pt[]) =>
        [0, 1].every((a) => {
          const v = cell.map((q) => q[a] * k)
          return Math.max(...v) - Math.min(...v) > 44
        })
      for (const i of chosen) if (wide(cells[i])) drawCell(f, cells[i], night.ink, 2.5)
      const o = el.getBoundingClientRect(),
        // 手机上标题和图例在地图外面，翻页时从地图底下过，不算占着
        keep = [
          ...document.querySelectorAll(
            small.peek()
              ? '.city-zoom, .city-amap.is-on .amap-logo, .city-amap.is-on .amap-copyright'
              : strayed.peek()
                ? '.city-head, .city-key, .city-zoom, .city-amap.is-on > [class^=amap-]:not(.amap-maps)'
                : '.city-head > :not(.city-set), .city-set > *, .city-key, .city-zoom, .city-amap.is-on > [class^=amap-]:not(.amap-maps)',
          ),
        ].flatMap((x): Box[] => {
          const r = x.getBoundingClientRect()
          return r.width ? [[r.left - o.left - 6, r.top - o.top - 4, r.right - o.left + 6, r.bottom - o.top + 4]] : []
        })
      const picked = chosen.map((i): Mark & { strong: boolean } => ({
          station: d.stations[i],
          as: called(d.stations[i]),
          strong: true,
        })),
        rest = MARKS.filter((m) => !c.stations.includes(m.station) && !(m.wide && w < 620 && k < home * 1.6)),
        had = new Set([...c.stations, ...rest.map((m) => m.station)]),
        // 放大以后，挤得下的站都写上名字
        all = k > home * 2.2 ? d.stations.filter((x) => !had.has(x)).map((station) => ({ station })) : []
      drawNames(f, net, [...picked, ...rest, ...all], (i) => lastText(d, row[i]), {
        keep,
        snap: snapTo(grid, dpr),
        out: (i) => c.at != null && row[i] < c.at,
      })
      if (now < until) ask()
    }
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const put = (v: Viewport) => {
      // 落在整像素上，灯的边才利落
      const r = (x: number) => Math.round(x * dpr) / dpr
      vp = { ...v, tx: r(v.tx), ty: r(v.ty) }
      grid = null
      amapUnder?.follow()
      ask()
    }
    const fit = () => {
      const { w, h } = vp,
        pad = small.peek() ? { l: 10, t: 12, r: 10, b: 14 } : { l: 24, t: 22, r: 28, b: 22 },
        [[x0, x1], [y0, y1]] = span()
      const k = Math.min((w - pad.l - pad.r) / (x1 - x0), (h - pad.t - pad.b) / (y1 - y0))
      home = k
      // 标题在左上角，城往右让
      const lean = small.peek() ? 0.5 : w < 860 || tight() ? 1 : 0.86
      moved = strayed.value = false
      put({
        w,
        h,
        k,
        tx: pad.l + (w - pad.l - pad.r - (x1 - x0) * k) * lean - x0 * k,
        ty: pad.t + (h - pad.t - pad.b - (y1 - y0) * k) / 2 - y0 * k,
      })
    }
    const stray = () => {
      moved = strayed.value = true
      tip.value = null
    }
    const zoomAt = (x: number, y: number, by: number) => {
      const k = Math.min(home * 14, Math.max(home * 0.8, vp.k * by)),
        r = k / vp.k
      stray()
      put({ ...vp, k, tx: x - (x - vp.tx) * r, ty: y - (y - vp.ty) * r })
    }
    /** 按「＋」「－」时朝哪里放：先是选中的站，还没动过就朝国贸，动过就朝标题和图例之外那块空处的中间 */
    const aim = (): [number, number] => {
      const on = (name: string): [number, number] => {
          const s = net.stations.find((x) => x.n === name)!,
            [x, y] = world(s.x!, s.y!)
          return [x * vp.k + vp.tx, y * vp.k + vp.ty]
        },
        p = city
          .peek()
          .stations.filter((x) => d.stations.includes(x))
          .map(on),
        [x, y] = p.length ? p[0].map((v, a) => (v + p[p.length - 1][a]) / 2) : moved ? [-1, -1] : on('国贸')
      return x > 0 && y > 0 && x < vp.w && y < vp.h ? [x, y] : [vp.w * (small.peek() ? 0.5 : 0.62), vp.h * 0.55]
    }
    act.current = { reset: fit, zoom: (by) => zoomAt(...aim(), by) }

    const under = (x: number, y: number) => {
      const [lng, lat] = unworld((x - vp.tx) / vp.k, (y - vp.ty) / vp.k)
      return nearest(net, lng, lat)
    }
    const at = (e: { clientX: number; clientY: number }): [number, number] => {
      const r = el.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }
    // 触摸和主图一个脾气：竖着划归页面滚动，横着划才移动地图，双指缩放；鼠标随便拖
    const pts = new Map<number, [number, number]>()
    let start: [number, number] | null = null,
      pan = false,
      before = vp
    const down = (e: PointerEvent) => {
      if (e.button || (e.target instanceof Element && e.target.closest('button, a'))) return
      if (!pts.size) {
        start = [e.clientX, e.clientY]
        pan = false
        before = vp
      } else {
        start = null
        pan = true
      }
      if (e.pointerType === 'mouse') el.setPointerCapture(e.pointerId)
      pts.set(e.pointerId, at(e))
    }
    const move = (e: PointerEvent) => {
      const p = at(e),
        was = pts.get(e.pointerId)
      if (!was) {
        if (e.pointerType === 'mouse') point(p, false)
        return
      }
      if (!pan && start) {
        const [dx, dy] = [e.clientX - start[0], e.clientY - start[1]]
        pan = e.pointerType === 'mouse' ? Math.hypot(dx, dy) > 4 : Math.abs(dx) > 8
      }
      if (!pan) return
      if (pts.size === 1) {
        stray()
        put({ ...vp, tx: vp.tx + p[0] - was[0], ty: vp.ty + p[1] - was[1] })
      } else {
        const other = [...pts].find(([id]) => id !== e.pointerId)![1],
          d0 = Math.hypot(was[0] - other[0], was[1] - other[1]),
          d1 = Math.hypot(p[0] - other[0], p[1] - other[1])
        // 两指一起挪，地图跟着走；一开一合，绕着两指中间放大缩小
        vp = { ...vp, tx: vp.tx + (p[0] - was[0]) / 2, ty: vp.ty + (p[1] - was[1]) / 2 }
        if (d0 > 0) zoomAt((p[0] + other[0]) / 2, (p[1] + other[1]) / 2, d1 / d0)
      }
      pts.set(e.pointerId, p)
    }
    let gone: ReturnType<typeof setTimeout> | undefined
    /** 指到哪：有站就圈出来；点了却没有站，说一声 */
    const point = (p: [number, number], tapped: boolean) => {
      const i = under(...p)
      clearTimeout(gone)
      tip.value = i == null && !tapped ? null : { x: p[0], y: p[1], station: i }
      if (tapped && (i == null || small.peek())) gone = setTimeout(() => (tip.value = null), i == null ? 2600 : 0)
      return i
    }
    const up = (e: PointerEvent) => {
      const was = pts.delete(e.pointerId)
      if (was && start && !pan && !pts.size) {
        const i = point(at(e), true)
        if (i != null) pick.current(d.stations[i])
      }
      if (!pts.size) start = null
    }
    const cancel = (e: PointerEvent) => {
      // 浏览器接管了竖滚：已经挪动的一点退回去
      if (pts.size === 1 && pan) put({ ...before, w: vp.w, h: vp.h })
      pts.delete(e.pointerId)
      start = null
    }
    const two = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault()
    }
    const wheel = (e: WheelEvent) => {
      if (small.peek() && !e.ctrlKey) return
      e.preventDefault()
      zoomAt(...at(e), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))
    }
    const leave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !pts.size) tip.value = null
    }
    const keys = (e: KeyboardEvent) => {
      if (e.target !== el) return
      const go = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]
      if (go) {
        stray()
        put({ ...vp, tx: vp.tx + go[0], ty: vp.ty + go[1] })
      } else if (e.key === '+' || e.key === '=') act.current.zoom(1.5)
      else if (e.key === '-') act.current.zoom(1 / 1.5)
      else return
      e.preventDefault()
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('touchstart', two, { passive: false })
    el.addEventListener('touchmove', two, { passive: false })
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('keydown', keys)

    const ro = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = el
      dpr = Math.min(3, devicePixelRatio || 1)
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      // 拉窗口、转手机：原来画面中间的还在中间；宽窄变得太多，就回到全图
      const same = vp.w && Math.abs(w / vp.w - 1) < 0.3
      if (moved && same) put({ ...vp, w, h, tx: vp.tx + (w - vp.w) / 2, ty: vp.ty + (h - vp.h) / 2 })
      else {
        vp = { ...vp, w, h }
        fit()
      }
      cancelAnimationFrame(frame)
      paint()
    })
    ro.observe(el)
    // 等画布量好尺寸再请高德，免得它先画一张错的
    const unhook = effect(() => {
      const c = config.value
      amapUnder?.stop()
      onAmap = false
      amapUnder = underCity(
        base.current!,
        c,
        () => ({ k: vp.k, x: (vp.w / 2 - vp.tx) / vp.k, y: (vp.h / 2 - vp.ty) / vp.k }),
        () => {
          onAmap = true
          amapUnder?.follow()
          ask()
        },
      )
    })
    void document.fonts?.ready.then(ask)
    const stops = [effect(relight), effect(() => (tip.value, city.value.stations, ask()))]
    return () => {
      stops.forEach((f) => f())
      unhook()
      amapUnder?.stop()
      ro.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(gone)
      tip.value = null
    }
  }, [d])

  const c = city.value,
    row = lastOf(d, pickOf(d, c)),
    over = tip.value,
    // 选中的站图上已经写着名字和时刻，牌子再说一遍反而盖住它
    t = over?.station != null && c.stations.includes(d.stations[over.station]) ? null : over
  return (
    <div
      class="city-map"
      ref={box}
      tabIndex={0}
      role="application"
      aria-label="全城散场时刻图。方向键移动，加减号放大缩小；要看某个站，用旁边的「找一个站」"
    >
      <div class="city-amap" ref={base} />
      <canvas ref={canvas} />
      <div class="city-zoom">
        {strayed.value && (
          <button
            onClick={() => {
              act.current.reset()
              // 这个按钮按完就没了，焦点交给地图
              box.current?.focus({ preventScroll: true })
            }}
          >
            回到全图
          </button>
        )}
        <button aria-label="放大" onClick={() => act.current.zoom(1.7)}>
          ＋
        </button>
        <button aria-label="缩小" onClick={() => act.current.zoom(1 / 1.7)}>
          －
        </button>
      </div>
      {t && (
        <p
          class="city-tip"
          role="status"
          style={{
            left: `${t.x}px`,
            top: `${t.y}px`,
            '--side': t.x > (box.current?.clientWidth ?? 0) - 190 ? 1 : 0,
            '--down': t.y < 48 ? 1 : 0,
          }}
        >
          {t.station == null ? (
            '附近 2.5 公里没有地铁站'
          ) : (
            <>
              {called(d.stations[t.station])} 最晚 <b>{lastText(d, row[t.station])}</b>
              {c.at != null && row[t.station] < c.at && `，${clock(c.at)} 散来不及`}
            </>
          )}
        </p>
      )}
    </div>
  )
}
