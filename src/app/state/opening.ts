/** 头一次打开、谁也没动手：地图画齐了，自己落到站口看一眼队伍，再回到全城。
 *  人一碰就停：正在站口就留在站口。带了场次的网址、少动画的系统、这个标签页放过一次的，都不放 */
import { near, open, small } from './layout.ts'
import { overview, playing } from './playback.ts'
import { flowNow, selected } from './store.ts'
import { look, roll } from '../ui/Gate.tsx'

/** 画齐以后先让人看清标题，再动；在站口停多久。毫秒 */
const WAIT = 3500,
  STAY = 8500,
  /** 落稳以后钟再走，一秒走几分钟 */
  LAND = 2000,
  SPEED = 0.8
const KEY = 'afterevent-opened'
const EVENTS = ['pointerdown', 'wheel', 'keydown', 'touchstart', 'hashchange'] as const

export function startOpening(hash: string) {
  if (hash.length > 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  try {
    if (sessionStorage.getItem(KEY)) return
    sessionStorage.setItem(KEY, '1')
  } catch {
    return
  }
  const born = performance.now()
  let since = 0,
    there = false
  /** 停在站口那几秒，画面跟着钟动 */
  let last = 0
  const run = (t: number) => {
    if (!there || stopped) return
    if (last && since && performance.now() - since > LAND) roll((Math.min(t - last, 100) / 1000) * SPEED)
    last = t
    requestAnimationFrame(run)
  }
  let stopped = false
  const stop = () => {
    stopped = true
    clearInterval(timer)
    for (const e of EVENTS) removeEventListener(e, stop, true)
  }
  const ready = () => document.querySelector<HTMLElement>('.map')?.dataset.ready === 'true'
  const timer = setInterval(() => {
    // 一分钟还没画齐，人早就自己看起来了
    if (performance.now() - born > 60_000 || document.hidden) return stop()
    if (
      !there &&
      (near.peek() || playing.peek() || !overview.peek() || selected.peek() >= 0 || (open.peek() && !small.peek()))
    )
      return stop()
    if (there && !near.peek()) return stop()
    if (!ready() || !flowNow.peek()) {
      since = 0
      return
    }
    since ||= performance.now()
    if (performance.now() - since < (there ? STAY : WAIT)) return
    since = 0
    if (there) {
      stop()
      look(false)
    } else {
      there = true
      look(true)
      requestAnimationFrame(run)
    }
  }, 200)
  for (const e of EVENTS) addEventListener(e, stop, { capture: true, passive: true })
}
