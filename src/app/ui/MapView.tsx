import { useEffect, useRef } from 'preact/hooks'
import { drawn, drawnFlow, loose, seenOn, showSeen } from '../state/seen.ts'
import { effect, signal } from '@preact/signals'
import { Stage, type MapData } from '../map/stage.ts'
import { aim, distAt, flight, ground, pace, scaleOf, zoomOf, type Camera } from '../map/camera.ts'
import { world, type Pt } from '../map/geo.ts'
import type { Box } from '../map/angle.ts'
import {
  bare,
  clock,
  flowNow,
  hasLevers,
  hover,
  model,
  overview,
  playing,
  scenario,
  selected,
  shown,
} from '../state/store.ts'
import { turnOf } from '../state/finale.ts'
import { lastOf } from '../analysis/last.ts'
import { whole } from '../state/playback.ts'
import { atCrest } from './Timeline.tsx'
import { down as landed, open, SHEET, small, touring } from '../state/layout.ts'
import { home as living, liveAt, songsOn, stays } from '../state/home.ts'
import { songText } from '../analysis/songs.ts'
import type { Scenario } from '../state/scenario.ts'
import { attachAmap } from '../map/amap.ts'
import { Cloud } from '../map/cloud.ts'
import { config, replanned, roads, routes, walkPaths } from '../live/live.ts'
import { arrive, Gate, say } from './Gate.tsx'
import { lateNow, roomFor, solo } from '../state/road.ts'
import { frame as fitTo } from '../map/road.ts'
import { talking } from './Ask.tsx'

export let stage: Stage | null = null
/** 点云的画布借去画了别的，照现在的画面重画一遍 */
export let repaint = () => {}
/** 地图被拖开或放大过 */
export const strayed = signal(false)
/** 换了场次或设定才算变；高德量回来的路程、行车时间不算 */
const sameAs = (s: Scenario) => JSON.stringify({ ...s, rev: 0, walks: 0 })
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** 手机上标题底下、按钮上面剩的那一块 */
function seenRoom(el: HTMLElement) {
  if (!small.peek()) return { l: el.clientWidth * 0.49, t: 180, r: 400, b: 60 }
  const b = el.getBoundingClientRect(),
    low = document.querySelector('.head .live-line')?.getBoundingClientRect().bottom ?? b.top + b.height * 0.4
  return { l: 70, t: low - b.top + 76, r: 70, b: 40 }
}
/** 从全城落到场馆，毫秒 */
const FALL = 1600
/** 开场：点从场馆往外铺，几毫秒铺到几米外 */
const RISE = 2300,
  FAR = 78000
/** 能放大、缩小到几级：全城，近景 */
const RANGE = { city: [scaleOf(8), scaleOf(14.5)], near: [scaleOf(15), scaleOf(19)] }

export function MapView({ data }: { data: MapData }) {
  const reset = useRef<() => void>(() => {})
  const box = useRef<HTMLDivElement>(null),
    amapBox = useRef<HTMLDivElement>(null),
    dots = useRef<HTMLCanvasElement>(null),
    back = useRef<HTMLCanvasElement>(null),
    live = useRef<HTMLCanvasElement>(null),
    gate = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const el = box.current!
    const st = (stage = new Stage(back.current!, live.current!, data))
    let fitted = '',
      frame = 0,
      slide = 0,
      backDirty = true,
      seen: Camera | null = null,
      // 对准的时候镜头在哪；之后偏开了，才给「回到全图」
      home: Camera | null = null,
      /** 镜头几点落定 */
      until = 0,
      /** 画面大小变了，下一帧重新对准，给它几毫秒 */
      due: number | null = null,
      /** 近景的角度是照什么找的，见 basis；那时候标题、图例占了哪里 */
      aimed = '',
      held = '',
      /** 该在近景里，但新场馆的结果、人流、街区还没齐：先停在全城 */
      waiting = false,
      late: ReturnType<typeof setTimeout> | undefined,
      /** 落下去的一路上拨钟，见 arrive */
      run: ReturnType<typeof arrive>
    /** 找近景的角度要看人流流水和高德的走法。没到齐时先照手上有的找，到了再对一次 */
    const basis = () => [scenario.peek().venue, !!flowNow.peek(), walkPaths.peek().length].join()
    const words = document.createRange()
    /** 标题、图例、高德的标志各占着地图的哪一块。标题一行一行地量，右边空着的地方还能用 */
    const blocked = () => {
      const o = el.getBoundingClientRect(),
        box = (x: DOMRect, more = 0): Box[] =>
          x.width && x.bottom > o.top && x.top < o.bottom
            ? [[x.left - o.left - more, x.top - o.top - more, x.right - o.left + more, x.bottom - o.top + more]]
            : [],
        boxes = (q: string) => [...document.querySelectorAll(q)].flatMap((x) => box(x.getBoundingClientRect()))
      st.marks = st.external ? boxes('.amap-logo, .amap-copyright') : []
      st.keepOut = [
        ...[...document.querySelectorAll('.head > *')].flatMap((x) => {
          if (getComputedStyle(x).visibility === 'hidden') return []
          words.selectNodeContents(x)
          return box(words.getBoundingClientRect(), 6)
        }),
        ...boxes('.asked, .legend, .area, .ask-bar, .ask-list, .map-reset'),
        ...st.marks,
      ]
    }
    /** 开场只放一次：点云从场馆往外铺开，灯跟着一圈圈亮。两样取来的先后不一定，各记各的起点，空的是还没来。
     *  动一下地图、换了场次、直接打开近景、系统设了少动画，都不放或者马上放完 */
    let rise: { city?: number; lamps?: number; of?: string } | null = null
    const skip = () => {
      if (!rise) return
      rise = null
      st.reveal = st.wave = undefined
      redraw()
    }
    const rising = () => {
      if (!rise) return
      const now = performance.now(),
        far = (from?: number) => {
          const u = from == null ? 0 : Math.min(1, Math.max(0, now - from) / RISE)
          return FAR * u * u * (1.6 - 0.6 * u)
        }
      st.reveal = far(rise.city)
      st.wave = far(rise.lamps)
      if (Math.min(st.reveal, st.wave) >= FAR) skip()
      else redraw()
    }
    const paint = () => {
      frame = 0
      rising()
      blocked()
      if (due != null) refit(due, false)
      again(false)
      if (st.cam !== seen) {
        seen = st.cam
        backDirty = true
        st.follow?.()
      }
      st.drawLive()
      if (backDirty) {
        st.drawBack()
        backDirty = false
      }
      // 点云还没画上时，中间留一句话，不让人对着一片黑
      if (!cloud.ok || cloud.drawn) el.dataset.drawn = ''
      if (st.tag && gate.current) gate.current.style.transform = `translate(${st.tag[0]}px, ${st.tag[1]}px)`
      say(st.signs, st.stay)
      // 画面齐了没有：录像和检查脚本照这个等
      if (st.turning) redraw()
      el.dataset.ready = String(!rise && !st.moving && !st.turning && !!shown.peek() && (!cloud.ok || cloud.full))
    }
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const redraw = () => {
      backDirty = true
      ask()
    }
    const cloud = new Cloud(dots.current!)
    if (cloud.ok) {
      st.cloud = cloud
      cloud.onReady = redraw
      if (!still() && !landed.peek()) rise = {}
      void cloud.city().then(() => {
        if (rise) rise.city = performance.now()
        redraw()
      })
    }
    const pad = () => {
      const { w, h } = st.cam,
        head = document.querySelector('.head')?.getBoundingClientRect().height ?? 120,
        // 有高德底图时，左下角是它的标志和版权，下边多让一行，别拿灯盖住
        mark = config.peek().jsKey ? 1 : 0
      // 手机横过来：标题在左，城整个放右边
      if (small.peek() && w > h * 1.4) return { l: w * 0.42, t: 18, r: 44, b: 18 + 10 * mark }
      if (small.peek()) {
        // 答案摊开时从底下往上盖，城挪到标题和答案中间
        const ask = talking.peek() ? document.querySelector('.ask')?.getBoundingClientRect().top : undefined,
          over = ask == null ? 0 : el.getBoundingClientRect().bottom - ask,
          t = Math.min(h * 0.5, head + 26)
        return { l: 14, t, r: 14, b: Math.max(20 + 14 * mark, Math.min(over + 8, h - t - 120)) }
      }
      // 单子抽出来，图例横在底下：城只能画到图例的上沿，别把城南盖住
      const key = open.peek() ? document.querySelector('.legend')?.getBoundingClientRect() : undefined,
        low = key && key.width > w * 0.4 ? Math.max(60, el.getBoundingClientRect().bottom - key.top + 14) : 60
      // 单子抽出来，标题又有三行，或者是小屏笔记本：底下剩不了多少，城整个放到标题右边
      if (open.peek() && (head > h * 0.68 || h < 400)) {
        const to = [...document.querySelectorAll('.head > *')].map((x) => {
          words.selectNodeContents(x)
          return words.getBoundingClientRect().right
        })
        return {
          l: Math.min(w * 0.55, Math.max(0, ...to) - el.getBoundingClientRect().left + 20),
          t: 40,
          r: 30,
          b: low,
        }
      }
      // 标题底下压扁了，还不如放在大标题右边：哪边画得大放哪边
      if (open.peek()) {
        const box = el.getBoundingClientRect(),
          set = document.querySelector('.head-set')?.getBoundingClientRect().bottom ?? 0,
          l =
            Math.max(
              0,
              ...[...document.querySelectorAll('.head > *')].map((x) => {
                words.selectNodeContents(x)
                const q = words.getBoundingClientRect()
                return q.top >= set - 4 ? q.right : 0
              }),
            ) -
            box.left +
            24,
          top = set - box.top + 22,
          /** 城大约比高宽一成半 */
          size = (sw: number, sh: number) => Math.min(sw / 1.15, sh)
        if (size(w - l - 30, h - top - low) > size(w - 72, h - Math.min(h * 0.4, head + 34) - low) * 1.1)
          return { l, t: top, r: 30, b: low }
      }
      // 单子抽出来，城就挪到剩下的地方；标题在左上角，城往右让一点
      return open.peek()
        ? { l: 36, t: Math.min(h * 0.4, head + 34), r: 36, b: low }
        : { l: Math.min(360, w * 0.24), t: 46, r: 112, b: Math.max(w < 1180 ? 64 : 34, 48 * mark) }
    }

    /** 镜头挪过去。ms 是 0 就直接到 */
    const glide = (to: Camera, low: number, ms: number) => {
      cancelAnimationFrame(slide)
      home = to
      strayed.value = false
      const from = st.cam,
        was = st.low,
        t0 = performance.now()
      until = t0 + ms
      const step = (now: number) => {
        // 主线程忙的时候，这一帧的时间会比 t0 还早几毫秒，别让它变成负数
        const u = ms ? Math.min(1, Math.max(0, now - t0) / ms) : 1
        // 走到一半画面变了大小（时间轴多了一行字），用现在的高和宽，不然牌子会挂到画面外面去
        const { w, h } = st.cam,
          next = u < 1 ? flight(from, to, st.venuePoint, u) : to
        st.cam = next.h === h && next.w === w ? next : { ...next, w, h, dist: distAt(w, h, zoomOf(next.k)) }
        st.low = was + (low - was) * pace(u)
        st.moving = u < 1
        run?.(pace(u))
        if (u < 1) slide = requestAnimationFrame(step)
        else run = undefined
        redraw()
      }
      step(t0)
    }
    /** 地图框还没有大小时错过的那次对准，要不要拨时钟 */
    let owed = false
    /** 照现在的画面大小重新对准。peak：正看着整夜的话，顺便把时钟拨到排得最长的那一刻 */
    const refit = (ms: number, peak = true) => {
      // 页面在后台打开时地图框还没有大小，算出来的镜头是错的：等有了大小，下面的 ResizeObserver 会再对准
      if (el.clientWidth < 2 || el.clientHeight < 2) {
        owed ||= peak
        return
      }
      peak ||= owed
      owed = false
      due = null
      aimed = basis()
      blocked()
      if (!landed.peek() || waiting) {
        run = undefined
        // 单看一条接驳路线：整条放进画面
        const only = solo.peek()
        if (only) return glide(fitTo(st.cam, only.all, roomFor(el), only.most), 0, still() ? 0 : ms)
        // 手机上答案盖着下半边，剩下的地方只够看清这一趟
        const one = small.peek() && talking.peek() ? st.trip(pad()) : null
        return glide(one ?? st.city(pad()), 0, still() ? 0 : ms)
      }
      // 对照千舆：四个圈都要装得下，镜头拉高
      if (showSeen.peek() && seenOn.peek()) {
        const v = shown.peek()!,
          at = [...v.gates.map((g) => st.spot(g.station)), st.venuePoint]
        run = undefined
        return glide(fitTo(st.cam, at, seenRoom(el), 15), 1, still() ? 0 : ms)
      }
      const { cam, doors } = st.close()
      if (peak || run) run = arrive(doors)
      glide(cam, 1, still() ? 0 : ms)
    }
    /** 近景要的齐了，落下去 */
    const land = () => {
      clearTimeout(late)
      late = undefined
      waiting = false
      refit(FALL)
    }
    /** 打开网址就是近景，或者在近景里换了场馆：先看一眼全城，等人流和街区到了再落下去。
     *  新场馆的结果出来以后最多再等两秒半，没有它不能落，不然拨到的是上一个场馆排队最长的时刻 */
    const wait = () => {
      const s = scenario.peek().venue
      if (!waiting || shown.peek()?.scenario.venue !== s) return
      if (flowNow.peek()?.scenario.venue === s && st.grounded) land()
      else late ??= setTimeout(land, 2500)
    }
    /** 近景的角度过时了就重新找；正在落的，接着落，按时到 */
    const again = (peak = true) => {
      if (waiting) return wait()
      if (!landed.peek() || strayed.peek() || flowNow.peek()?.scenario.venue !== scenario.peek().venue) return
      if (aimed !== basis() || (held !== JSON.stringify(st.keepOut) && !st.clear))
        refit(st.moving ? Math.max(300, until - performance.now()) : st.low ? 900 : FALL, peak)
      held = JSON.stringify(st.keepOut)
    }
    reset.current = () => refit(420)
    const size = () =>
      st.resize(el.clientWidth, el.clientHeight, el.clientWidth - (open.peek() && !small.peek() ? SHEET : 0))

    repaint = () => {
      size()
      redraw()
    }
    const stopSync = effect(() => {
      const s = scenario.value,
        v = drawn.value
      if (!v) return
      st.setNetwork(model.network(v.scenario))
      const place = model.venue(s.venue)
      st.setVenue(place, () => {
        again()
        redraw()
      })
      void st.cloud?.venue(s.venue, world(place.lng, place.lat))
      st.setView(v, turnOf(v))
      if (rise && !rise.lamps) Object.assign(rise, { lamps: performance.now(), of: sameAs(s) })
      else if (rise?.of !== sameAs(s)) skip()
      if (fitted !== s.venue) {
        clearTimeout(late)
        late = undefined
        waiting = landed.peek()
        refit(fitted && !waiting ? 420 : 0)
        fitted = s.venue
      }
      wait()
      ask()
    })
    const stopFlow = effect(() => {
      if (drawnFlow.value) st.setFlow(drawnFlow.value)
      again()
      ask()
    })
    let was1 = landed.peek()
    const stopNear = effect(() => {
      const now = landed.value
      if (now === was1) return
      was1 = now
      skip()
      selected.value = -1
      hover.value = -1
      clearTimeout(late)
      late = undefined
      waiting = now && shown.peek()?.scenario.venue !== scenario.peek().venue
      // 图例换了字，等它排好再找角度
      if (shown.peek()) requestAnimationFrame(() => refit(FALL))
    })
    // 改了场次或设定，回到整夜的结果
    let was = sameAs(scenario.peek()),
      helped = hasLevers(scenario.peek())
    const stopWhole = effect(() => {
      const s = scenario.value,
        now = sameAs(s)
      if (now !== was) {
        was = now
        showSeen.value = false
        // 采用、退回对策时，路线卡先收起来，别挡着标题上变了的数
        if (hasLevers(s) || helped) selected.value = -1
        helped = hasLevers(s)
        whole()
      }
    })
    const stopClock = effect(() => {
      st.clock = clock.value
      st.whole = overview.value
      st.hush = !st.whole && !!shown.value && atCrest(shown.value)
      st.seen = seenOn.value
      st.loose = loose.value
      st.four = showSeen.value
      st.hover = hover.value
      st.selected = selected.value
      const v = shown.value,
        x = stays.value,
        // 看返场时，路线是去住的那一站的
        h = x && living.value,
        to = h ? h.d : st.selected
      st.songs = x && { tiers: x.tiers, say: (d) => (x.stays[d] ? songText(x.stays[d]) : '') }
      st.home = h ? h.d : -1
      st.setRoute(v && to >= 0 && v.demand[to] > 0 ? (lastOf(model, v, to).plan?.legs ?? []) : [])
      ask()
    })
    let was0 = open.peek()
    const stopOpen = effect(() => {
      const now = open.value
      if (now === was0) return
      was0 = now
      size()
      if (!small.peek() && !strayed.peek() && shown.peek()) refit(420)
      else redraw()
    })
    // 手机上答案一摊开、一收起、换了一处，城跟着让一让
    let over = ''
    const cover = () => {
      if (!small.peek() || !shown.peek() || landed.peek()) return
      const now = talking.peek() ? `${document.querySelector('.ask')?.clientHeight}|${selected.peek()}` : ''
      if (now === over) return
      over = now
      refit(420)
    }
    const ao = new ResizeObserver(cover)
    const asks = document.querySelector('.ask')
    if (asks) ao.observe(asks)
    const stopTalk = effect(() => {
      if (selected.value >= -1 && talking.value) requestAnimationFrame(cover)
    })
    const ro = new ResizeObserver(() => {
      size()
      if (shown.peek() && !strayed.peek()) {
        const ms = st.moving ? Math.max(0, until - performance.now()) : 0
        // 近景要等图例、标题也排好了再找角度；全城马上对准，时间轴长高时地图跟着滑，见 unfold.ts
        if (landed.peek()) due = ms
        else refit(ms)
      }
      redraw()
    })
    ro.observe(el)
    // 标题从一行变成三行，城给它让出地方
    const title = document.querySelector('.head')
    let tallest = 0
    const ho = new ResizeObserver(() => {
      // 标题底下后来才算出来的那几行、答案框，牌子都要让开
      redraw()
      if (landed.peek()) again(false)
      const now = title!.getBoundingClientRect().height
      if (bare.peek() || Math.abs(now - tallest) < 24 || title!.querySelector('.head-find')) return
      tallest = now
      if (shown.peek() && !landed.peek() && !strayed.peek())
        refit(st.moving ? Math.max(420, until - performance.now()) : 420)
    })
    if (title) ho.observe(title)
    if (asks) ho.observe(asks)
    // 图例变高变矮，城也跟着让
    const legend = document.querySelector('.legend')
    let edge = 0
    const lo = new ResizeObserver(() => {
      const top = Math.round(el.getBoundingClientRect().bottom - legend!.getBoundingClientRect().top)
      if (!open.peek() || small.peek() || Math.abs(top - edge) < 8) return
      edge = top
      if (shown.peek() && !landed.peek() && !strayed.peek())
        refit(st.moving ? Math.max(420, until - performance.now()) : 420)
    })
    if (legend) lo.observe(legend)
    void document.fonts?.ready.then(ask)

    // 高德底图：有 Key 才加载；没有或加载失败就用自带底图
    let detach = () => {},
      attached = ''
    const stopAmap = effect(() => {
      const c = config.value,
        key = `${c.jsKey ?? ''}|${c.jsCode ?? ''}|${c.serviceHost ?? ''}`
      if (key === attached) return
      attached = key
      detach()
      detach = attachAmap(amapBox.current!, st, c, () => {
        seen = null
        redraw()
      })
    })
    const stopRoutes = effect(() => {
      st.setRoutes(routes.value, roads.value)
      st.setWalks(walkPaths.value)
      again()
      ask()
    })
    // 单看哪条接驳路线、哪几条接不上末班，见 road.ts。等说明那张卡排好再对准
    let circled = showSeen.peek()
    const stopSeen = effect(() => {
      // 播放起来、回到全城，圈就收掉
      if (playing.value || !landed.value) showSeen.value = false
      const on = showSeen.value
      if (on === circled) return
      circled = on
      if (shown.peek() && landed.peek()) requestAnimationFrame(() => refit(700))
    })
    let had = false
    const stopSolo = effect(() => {
      st.solo = solo.value
      st.late = lateNow.value
      st.redone = !!replanned.value
      ask()
      if (!st.solo && !had) return
      had = !!st.solo
      if (shown.peek() && !landed.peek()) requestAnimationFrame(() => refit(700))
    })

    // 拖动、滚轮、双指都由我们接，高德的底图跟着同一个镜头走
    const range = () => (landed.peek() ? RANGE.near : RANGE.city)
    /** 挪开了多少，决定给不给「回到全图」。镜头自己在飞的那一两秒，手不接管 */
    const moved = (c: Camera) => {
      skip()
      if (st.moving) return
      st.cam = c
      strayed.value =
        !!home &&
        (Math.hypot(c.x - home.x, c.y - home.y) * c.k > 14 || Math.abs(c.k / home.k - 1) > 0.04 || c.rot !== home.rot)
      redraw()
    }
    const zoomed = (c: Camera, x: number, y: number, f: number): Camera => {
      const [lo, hi] = range(),
        k = Math.min(hi, Math.max(lo, c.k * f)),
        p = ground(c, x, y)
      return p ? aim({ ...c, k, dist: distAt(c.w, c.h, zoomOf(k)) }, p, x, y) : c
    }
    const dragged = (c: Camera, a: [number, number], b: [number, number]): Camera => {
      const p = ground(c, ...a)
      return p && ground(c, ...b) ? aim(c, p, ...b) : c
    }
    const turned = (c: Camera, dx: number, dy: number): Camera => {
      const p: Pt = st.venuePoint
      return aim(
        { ...c, rot: c.rot + dx * 0.35, pitch: Math.min(66, Math.max(0, c.pitch - dy * 0.25)) },
        p,
        c.w / 2,
        c.h * 0.55,
      )
    }
    const pts = new Map<number, [number, number]>()
    let start: { x: number; y: number } | null = null
    const at = (e: PointerEvent | WheelEvent): [number, number] => {
      const r = el.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }
    // 触摸：竖着划归页面滚动，横着划才移动地图，双指缩放。鼠标左键拖，右键（或按住 Ctrl）在近景里转方向
    let pan = false,
      turn = false,
      before = st.cam
    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('button, a, input')) return
      if (!pts.size) {
        start = { x: e.clientX, y: e.clientY }
        pan = e.pointerType === 'mouse'
        turn = landed.peek() && (e.button === 2 || e.ctrlKey)
        before = st.cam
      } else {
        start = null
        pan = true
      }
      if (e.pointerType === 'mouse') el.setPointerCapture(e.pointerId)
      pts.set(e.pointerId, at(e))
    }
    const move = (e: PointerEvent) => {
      const p = at(e)
      if (pts.has(e.pointerId)) {
        const prev = pts.get(e.pointerId)!
        if (!pan && start && Math.abs(e.clientX - start.x) > 8) pan = true
        if (!pan) return
        if (pts.size === 1) moved(turn ? turned(st.cam, p[0] - prev[0], p[1] - prev[1]) : dragged(st.cam, prev, p))
        else {
          const other = [...pts.entries()].find(([id]) => id !== e.pointerId)![1]
          const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]),
            d1 = Math.hypot(p[0] - other[0], p[1] - other[1])
          if (d0 > 0) moved(zoomed(st.cam, (p[0] + other[0]) / 2, (p[1] + other[1]) / 2, d1 / d0))
        }
        pts.set(e.pointerId, p)
      } else if (e.pointerType === 'mouse') hover.value = st.pick(p[0], p[1])
    }
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId)
      if (start && !pts.size && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) {
        const p = at(e)
        const d = st.pick(p[0], p[1], 24)
        // 看返场时，点哪一站就是住哪一站
        if (!songsOn.peek()) selected.value = d
        else if (d >= 0) liveAt(model.packs.networks[shown.peek()!.scenario.service].stations[d].n)
      }
      if (!pts.size) start = null
    }
    // 浏览器接管了竖滚：不当成点击，已经挪动的一点也退回去
    const cancel = (e: PointerEvent) => {
      if (pts.size === 1 && pts.has(e.pointerId) && pan) moved({ ...before, w: st.cam.w, h: st.cam.h })
      pts.delete(e.pointerId)
      start = null
    }
    const two = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault()
    }
    // 滚一格分几帧走完，不一跳一跳的
    let zooming = 0,
      left = 0
    const wheel = (e: WheelEvent) => {
      // 上下排的时候滚轮归整页；按住 Ctrl 或双指捏才缩放地图
      if (small.peek() && !e.ctrlKey) return
      e.preventDefault()
      const [x, y] = at(e)
      left += -e.deltaY * (e.ctrlKey ? 0.008 : 0.0015)
      const go = () => {
        const part = Math.abs(left) < 0.004 || still() ? left : left * 0.28
        left -= part
        moved(zoomed(st.cam, x, y, Math.exp(part)))
        if (left) zooming = requestAnimationFrame(go)
      }
      cancelAnimationFrame(zooming)
      go()
    }
    const leave = () => {
      hover.value = -1
    }
    const menu = (e: Event) => {
      if (landed.peek()) e.preventDefault()
    }
    const about = (e: Event) => {
      if (e.target === gate.current) st.warm()
    }
    el.addEventListener('pointerdown', down, true)
    el.addEventListener('pointermove', move, true)
    el.addEventListener('pointerup', up, true)
    el.addEventListener('pointercancel', cancel, true)
    el.addEventListener('touchstart', two, { passive: false })
    el.addEventListener('touchmove', two, { passive: false })
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerleave', leave)
    el.addEventListener('contextmenu', menu)
    el.addEventListener('pointerover', about)
    el.addEventListener('focusin', about)
    return () => {
      for (const f of [
        stopSync,
        stopFlow,
        stopNear,
        stopWhole,
        stopOpen,
        stopClock,
        stopAmap,
        stopRoutes,
        stopSolo,
        stopSeen,
        stopTalk,
      ])
        f()
      ro.disconnect()
      ho.disconnect()
      lo.disconnect()
      ao.disconnect()
      detach()
      cloud.dispose()
      clearTimeout(late)
      for (const f of [frame, slide, zooming]) cancelAnimationFrame(f)
    }
  }, [])

  return (
    <div
      class={`map${landed.value ? ' is-near' : ''}${touring.value ? ' is-tour' : ''}`}
      ref={box}
      role="application"
      aria-label={
        landed.value
          ? '场馆近景：白的是还在看台上、路上和排队的人，红的是没走成的人'
          : songsOn.value
            ? '北京夜间地图：灯越亮，住在那里还能听的返场越多；红的是一首也听不了'
            : '北京夜间地图：亮的灯是到得了的家，红的是赶不上的人'
      }
    >
      <div class="map-amap" ref={amapBox} />
      <canvas ref={dots} class="map-dots" />
      <canvas ref={back} class="map-canvas" />
      <canvas ref={live} class="map-canvas" />
      <Gate at={gate} />
      {strayed.value && !playing.value && (
        <button class="map-reset" onClick={() => reset.current()}>
          {landed.value ? '回到原来的角度' : '回到全图'}
        </button>
      )}
    </div>
  )
}
