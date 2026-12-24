/** 单子上头的内容变长变短时，让这一节留在眼前：尽量不动，下面露不全就往上挪，挪到顶为止 */
import { small } from '../state/layout.ts'

const FOR = 8000
let stop = () => {}
export function hold(el: HTMLElement) {
  stop()
  const page = small.peek() ? null : el.closest<HTMLElement>('.page'),
    want = el.getBoundingClientRect().top,
    until = performance.now() + FOR,
    hands = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
  let frame = 0
  const step = () => {
    if (performance.now() > until || !el.isConnected) return stop()
    const box = el.getBoundingClientRect(),
      // 上沿让开手机顶上的结论和页签，下沿让开问答栏
      top = page ? page.getBoundingClientRect().top + 20 : parseFloat(getComputedStyle(el).scrollMarginTop) || 20,
      ask = document.querySelector('.ask')?.getBoundingClientRect(),
      low = Math.min(innerHeight, ask && ask.top > innerHeight / 2 ? ask.top : innerHeight) - 16,
      by = box.top - Math.max(top, Math.min(want, low - box.height))
    if (Math.abs(by) >= 1) (page ?? document.scrollingElement!).scrollTop += by
    frame = requestAnimationFrame(step)
  }
  // 人一动手就放开
  const off = () => stop()
  stop = () => {
    cancelAnimationFrame(frame)
    for (const h of hands) removeEventListener(h, off, true)
    stop = () => {}
  }
  frame = requestAnimationFrame(() => {
    for (const h of hands) addEventListener(h, off, { capture: true, passive: true })
    step()
  })
}
