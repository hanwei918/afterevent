/** 高德地图 JS API 2.0 作底图：地图归高德画，灯、列车和人流画在上面一层 */
import { model } from '../state/store.ts'
import { signal } from '@preact/signals'
import type { Stage } from './stage.ts'
import { wideOf, zoomOf } from './camera.ts'
import { unworld } from './geo.ts'
import type { AmapConfig } from '../../amap/config.ts'
import { loadAmap } from '../../amap/jsapi.ts'
import { AmapDown } from '../../amap/rest.ts'

/** slow：等了一阵还没画出来，点云先顶着，画好了随时换上 */
export const amapState = signal<{ on: 'off' | 'loading' | 'on' | 'error'; why?: string; slow?: boolean }>({ on: 'off' })
export const traffic = signal(false)
/** 底图看哪一张：高德的，还是自带的点云。高德没连上时只有点云 */
export const backdrop = signal<'amap' | 'dots'>('amap')
/** 两张底图换过去要多久 */
const FADE = 900
/** 高德底图等多久算慢，多久算没连上 */
const SLOW = 12e3,
  GIVE_UP = 60e3,
  /** 高德偶尔建好了地图却一块图都不去取，等多久都是空的，重建一张就好。画好前每隔这么久重建一次，最多两次 */
  AGAIN = 7e3,
  TRIES = 2

/** 深色样式或图块没取到时，高德照样报「画好了」，其实是一片白或者一片黑。
 *  把地图缩成小图看一眼：够暗、又有深浅，才算真的画出来了 */
export function painted(c: HTMLCanvasElement | null): boolean {
  if (!c?.width) return false
  const n = 48,
    t = document.createElement('canvas')
  t.width = t.height = n
  const g = t.getContext('2d', { willReadFrequently: true })!
  g.drawImage(c, 0, 0, n, n)
  const d = g.getImageData(0, 0, n, n).data,
    seen = new Set<number>()
  let sum = 0
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 250) return false
    sum += d[i] + d[i + 1] + d[i + 2]
    seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])
  }
  return sum / (n * n * 3) < 90 && seen.size > 12
}

export function attachAmap(el: HTMLElement, st: Stage, cfg: AmapConfig, repaint: () => void): () => void {
  if (!cfg.jsKey) {
    amapState.value = { on: 'off' }
    return () => {}
  }
  let map: any = null,
    gone = false,
    road: any = null,
    drawn = false,
    tries = 0,
    stop = () => {}
  amapState.value = { on: 'loading' }
  let late: ReturnType<typeof setTimeout> | undefined,
    look: ReturnType<typeof setTimeout> | undefined,
    redo: ReturnType<typeof setTimeout> | undefined,
    swap = 0
  /** 高德画好了、又选了看高德，自带的地面就慢慢褪掉，露出高德；换回来反过来 */
  const show = () => {
    const on = drawn && backdrop.peek() === 'amap'
    if (st.external === on) return
    st.external = on
    cancelAnimationFrame(swap)
    const from = st.veil,
      to = on ? 0 : 1,
      t0 = performance.now(),
      ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : FADE * Math.abs(to - from),
      step = (now: number) => {
        const u = ms ? Math.min(1, Math.max(0, now - t0) / ms) : 1
        st.veil = from + (to - from) * u
        if (u < 1) swap = requestAnimationFrame(step)
        repaint()
      }
    step(t0)
  }
  const unpick = backdrop.subscribe(show)
  /** 退回自带底图。数字和它无关，一个都不变 */
  const back = (why: string) => {
    if (gone) return
    clearTimeout(late)
    clearTimeout(look)
    clearTimeout(redo)
    stop()
    map?.destroy?.()
    map = null
    drawn = false
    show()
    st.follow = undefined
    el.classList.remove('is-on')
    amapState.value = { on: 'error', why }
    repaint()
  }
  loadAmap(cfg)
    .then((AMap) => {
      if (gone) return
      // 没有显卡加速（还有 Linux 桌面）时，高德改用浅色的图片底图，深色样式不起作用，上面的浅色字就看不清了
      if (AMap.Browser?.isWebGL === false)
        throw new AmapDown('这个浏览器画不了高德的深色底图，先用自带的线网图，查询不受影响')
      el.classList.add('is-on')
      let good = { zoom: 11, center: [116.4, 39.92], pitch: 0, rotation: 0 }
      /** 地图框比画面大几倍，再缩小显示，见 camera.ts */
      const view = () => {
        const { x, y, k, pitch, rot, w, h } = st.cam,
          wide = wideOf(w, h)
        el.style.setProperty('--wide', String(wide))
        const now = { zoom: zoomOf(k) + Math.log2(wide), center: unworld(x, y), pitch, rotation: rot }
        // 高德收到一次不是数的缩放，就再也不取图块了：镜头没算好时，还用上一次的
        if ([now.zoom, ...now.center, pitch, rot].every(Number.isFinite)) good = now
        return good
      }
      // 场馆周边的三维楼换亮一档：深色样式自带的楼太暗，落到站口几乎看不见
      const lit = model.packs.venues.map((v) => ({
        visible: true,
        rejectTexture: true,
        color1: 'ff4d5b62',
        color2: 'ff27333a',
        path: [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([a, b]) => [v.lng + a * 0.026, v.lat + b * 0.02]),
      }))
      const build = () => {
        map = new AMap.Map(el, {
          ...view(),
          viewMode: '3D',
          mapStyle: 'amap://styles/dark',
          // 天边的颜色。它自己会在地平线那头提亮一点，取这个数，那里正好和地面一样暗
          skyColor: '#0e0e0e',
          zooms: [8, 20],
          pitchs: [0, 70],
          features: ['bg', 'road'],
          showLabel: false,
          // 拖动、缩放、转动都由我们接，见 MapView.tsx：地图和上面的人用的是同一个镜头。
          // zoomEnable 不能关，关了连 setZoom 都不管用
          dragEnable: false,
          scrollWheel: false,
          touchZoom: false,
          doubleClickZoom: false,
          keyboardEnable: false,
          rotateEnable: false,
          pitchEnable: false,
          jogEnable: false,
          animateEnable: false,
          // 画完还能读出来，下面要看一眼画成了没有
          WebGLParams: { preserveDrawingBuffer: true },
        })
        const towers = new AMap.Buildings({ zooms: [14, 20], zIndex: 5, heightFactor: 1 })
        towers.setStyle({
          hideWithoutStyle: false,
          areas: lit,
        })
        towers.setMap(map)
        map.on('complete', ready)
        redo = setTimeout(again, AGAIN)
      }
      // 脚本来得比第一场推演还快时，城还没有取过景：先建着，取完景马上跟过去
      st.follow = () => {
        const v = view()
        map.setZoomAndCenter(v.zoom, v.center, true)
        map.setPitch(v.pitch, true)
        map.setRotation(v.rotation, true)
      }
      // 底图的域名不通、Key 不对时，complete 一直不来，或者来了却没画出东西。电脑慢、网慢的也会晚：
      // 先说一声，点云接着看，画好了再换上；一分钟还没有，才退回自带底图
      late = setTimeout(() => {
        amapState.value = { on: 'loading', slow: true }
        late = setTimeout(() => back('高德底图迟迟没有画出来'), GIVE_UP - SLOW)
      }, SLOW)
      const ready = () => {
        if (gone || !map) return
        if (!painted(el.querySelector('canvas'))) {
          clearTimeout(look)
          look = setTimeout(ready, 250)
          return
        }
        clearTimeout(late)
        clearTimeout(redo)
        drawn = true
        amapState.value = { on: 'on' }
        show()
      }
      /** 还没画出来就重建。页面在后台时高德本来就不画，等回到前台再算 */
      const again = () => {
        if (gone || !map || drawn) return
        if (document.hidden) {
          redo = setTimeout(again, 1e3)
          return
        }
        if (tries++ >= TRIES) return
        clearTimeout(look)
        road?.setMap(null)
        map.destroy()
        build()
        road?.setMap(map)
      }
      build()
      stop = traffic.subscribe((on) => {
        if (on && !road) {
          road = new AMap.TileLayer.Traffic({ autoRefresh: true, interval: 180, zIndex: 10, opacity: 0.7 })
          road.setMap(map)
        } else if (!on && road) {
          road.setMap(null)
          road = null
        }
      })
    })
    .catch((e) => back(e.message))
  return () => {
    gone = true
    clearTimeout(late)
    clearTimeout(look)
    clearTimeout(redo)
    stop()
    unpick()
    drawn = false
    show()
    st.follow = undefined
    el.classList.remove('is-on')
    map?.destroy?.()
    amapState.value = { on: 'off' }
    repaint()
  }
}

/** 全城页底下也垫高德：正上方往下看，跟着上面那张画布走。
 *  没连上、画不出来时什么都不发生，画布自己画地面和河湖 */
export function underCity(
  el: HTMLElement,
  cfg: AmapConfig,
  view: () => { k: number; x: number; y: number },
  ready: () => void,
): { follow(): void; stop(): void } {
  let map: any = null,
    gone = false,
    look: ReturnType<typeof setTimeout> | undefined
  const at = () => {
    const { k, x, y } = view()
    return { zoom: zoomOf(k), center: unworld(x, y) }
  }
  const stop = () => {
    gone = true
    clearTimeout(look)
    map?.destroy?.()
    map = null
    el.classList.remove('is-on')
  }
  if (cfg.jsKey)
    loadAmap(cfg)
      .then((AMap) => {
        if (gone || AMap.Browser?.isWebGL === false) return
        map = new AMap.Map(el, {
          ...at(),
          viewMode: '2D',
          mapStyle: 'amap://styles/dark',
          zooms: [6, 20],
          features: ['bg', 'road'],
          showLabel: false,
          dragEnable: false,
          scrollWheel: false,
          touchZoom: false,
          doubleClickZoom: false,
          keyboardEnable: false,
          jogEnable: false,
          animateEnable: false,
          WebGLParams: { preserveDrawingBuffer: true },
        })
        let left = 60
        const check = () => {
          if (gone) return
          if (painted(el.querySelector('canvas'))) {
            el.classList.add('is-on')
            ready()
          } else if (left--) look = setTimeout(check, 250)
          else stop()
        }
        map.on('complete', check)
      })
      .catch(() => {})
  return {
    follow: () => {
      if (!map) return
      const v = at()
      map.setZoomAndCenter(v.zoom, v.center, true)
    },
    stop,
  }
}
