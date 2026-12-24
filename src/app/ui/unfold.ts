/** 时间轴长高、收起。版面一次到位，地图只重新对准一次；看见的动作全靠位移，不逐帧排版，也不逐帧重画 */
import { signal } from '@preact/signals'
import { small, tall } from '../state/layout.ts'
import { stage } from './MapView.tsx'

const TIME = 420,
  EASE = 'cubic-bezier(.2, .8, .2, 1)'
/** 正在收起：运行图还留着，跟着面板一起滑下去再撤 */
export const folding = signal(false)
/** 正在动的一批，和垫在地图上的旧样子；没停稳又点一下，就从眼前的位置接着走 */
let running: Animation[] = [],
  under: HTMLElement | null = null,
  watch: ResizeObserver | undefined,
  end: ReturnType<typeof setTimeout> | undefined
function tidy() {
  watch?.disconnect()
  clearTimeout(end)
  for (const a of running) a.cancel()
  running = []
  if (under) under.parentElement!.style.overflow = ''
  under?.remove()
  under = null
}

const find = (q: string) => document.querySelector<HTMLElement>(q)
const topOf = (el: HTMLElement | null) => el?.getBoundingClientRect().top ?? 0
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** 手机上整页能滚：等版面定了，把这一块滚进来 */
export function bring(q: string, block: 'start' | 'nearest') {
  requestAnimationFrame(() => find(q)?.scrollIntoView({ block, behavior: calm() ? 'auto' : 'smooth' }))
}

export function unfold(on: boolean) {
  const panel = find('.tl'),
    map = find('.map'),
    legend = find('.legend'),
    gate = find('.map-gate')
  if (!panel || !map || small.peek() || calm()) {
    tall.value = on
    if (on && small.peek()) bring('.tl-box', 'nearest')
    return
  }
  const was = { panel: topOf(panel), legend: topOf(legend), gate: gate && getComputedStyle(gate).transform },
    seen = lookingAt(map),
    shot = copyOf(map)
  tidy()
  folding.value = !on
  tall.value = on
  // 新建的观察器排在地图自己那个后面：等它把新视野定下来，赶在画出来之前接上
  watch = new ResizeObserver(() => {
    watch!.disconnect()
    const go = (el: Element, ...steps: Keyframe[]) =>
      running.push(
        el.animate(
          steps.map((x) => ({ ...x, transformOrigin: '0 0' })),
          { duration: TIME, easing: EASE },
        ),
      )
    const slide = (el: HTMLElement | null, from: number) =>
      el && go(el, { transform: `translateY(${from - topOf(el)}px)` }, { transform: 'none' })
    slide(legend, was.legend)
    const to = lookOf()
    if (to && seen) {
      for (const c of map.querySelectorAll('.map-canvas')) go(c, { transform: place(to, seen) }, { transform: 'none' })
      // 跟着场馆走的按钮，地图画完会自己摆到新地方：只给起点，两边走的是同一条直线
      if (gate) go(gate, { transform: was.gate!, offset: 0 })
      if (shot) {
        map.append((under = shot.el))
        // 地图先变矮了，旧样子还要露在外面，等面板盖上来
        map.style.overflow = 'visible'
        go(under, { transform: place(shot.own, seen), opacity: 1 }, { transform: place(shot.own, to), opacity: 0 })
      }
    }
    slide(panel, was.panel)
    // 收尾看钟，不等动画自己报完：录屏时动画是一格一格拨的，报不出来
    end = setTimeout(() => {
      tidy()
      folding.value = false
    }, TIME + 40)
  })
  watch.observe(map)
}

/** 地图的视野：放大多少，世界的原点落在屏幕哪里 */
interface Look {
  k: number
  x: number
  y: number
}
/** 地图画出来是什么视野。高德自己换视野，跟着挪反而会错开，不管它；近景是斜着看的，挪平移不准，也不管 */
function lookOf(): Look | null {
  if (!stage || stage.external || stage.low) return null
  const { x, y, k, w, h } = stage.cam
  return { k, x: w / 2 - x * k, y: h / 2 - y * k }
}
/** 照视野 own 画出来的一层，摆成视野 at 的样子 */
function place(own: Look, at: Look): string {
  const s = at.k / own.k
  return `matrix(${s}, 0, 0, ${s}, ${at.x - s * own.x}, ${at.y - s * own.y})`
}
/** 眼前看见的视野：上一次还没滑完时，不是画的时候那个 */
function lookingAt(map: HTMLElement): Look | null {
  const own = lookOf(),
    c = map.querySelector('.map-canvas')
  if (!own || !c) return null
  const m = new DOMMatrix(getComputedStyle(c).transform)
  return { k: own.k * m.a, x: own.x * m.a + m.e, y: own.y * m.a + m.f }
}
/** 改尺寸时画布会清空，隔一帧才重画：把原来的样子垫在上面淡出去，中间不闪 */
function copyOf(map: HTMLElement): { el: HTMLCanvasElement; own: Look } | null {
  const own = lookOf(),
    all = [...map.querySelectorAll<HTMLCanvasElement>('.map-canvas')]
  if (!own || !all.length || !all[0].width) return null
  const el = document.createElement('canvas'),
    g = el.getContext('2d')
  if (!g) return null
  el.width = all[0].width
  el.height = all[0].height
  Object.assign(el.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    width: `${all[0].offsetWidth}px`,
    height: `${all[0].offsetHeight}px`,
    pointerEvents: 'none',
    opacity: '0',
  })
  for (const c of all) g.drawImage(c, 0, 0)
  return { el, own }
}
