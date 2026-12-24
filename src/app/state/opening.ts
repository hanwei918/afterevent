/** 打开首页就是场馆边上的立体近景：街区到齐了，镜头从全城落下来，钟从散场走到队伍最长的那一刻，
 *  落稳以后再慢慢走不到一分钟，人和车一直在动。人一碰就停在眼前。网址里带了场次的，照网址来 */
import { isHome, near } from './layout.ts'
import { flowNow } from './store.ts'
import { roll } from '../ui/Gate.tsx'

/** 落稳以后走几秒，一秒走几分钟。一共不到一分钟：人和车在动，钟和站牌上的数还停在排队最长的那一分钟 */
const LAND = 2200,
  STAY = 14_000,
  SPEED = 0.06
const EVENTS = ['pointerdown', 'wheel', 'keydown', 'touchstart', 'hashchange'] as const

export function startOpening(hash: string) {
  if (!isHome(hash)) return
  near.value = true
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  let since = 0,
    last = 0,
    stopped = false
  const stop = () => {
    stopped = true
    for (const e of EVENTS) removeEventListener(e, stop, true)
  }
  const run = (t: number) => {
    if (stopped || !near.peek()) return stop()
    const ready = document.querySelector<HTMLElement>('.map')?.dataset.ready === 'true' && !!flowNow.peek()
    if (ready) since ||= t
    if (since && t - since > LAND + STAY) return stop()
    if (since && t - since > LAND) roll((Math.min(t - last, 100) / 1000) * SPEED)
    last = t
    requestAnimationFrame(run)
  }
  requestAnimationFrame(run)
  for (const e of EVENTS) addEventListener(e, stop, { capture: true, passive: true })
}
