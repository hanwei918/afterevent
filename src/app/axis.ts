/** 时间轴的横轴。同一场里拖「散场」、返场加唱、配方案早散，横轴都不重排，原定的时刻留一条虚线，前后才比得了 */
import { effect, signal } from '@preact/signals'
import { planned, type Scenario } from './scenario.ts'
import { packs, scenario } from './store.ts'

const DAY = 24 * 60
/** 换了场馆、换了日子才算另一场 */
const showOf = (s: Scenario) => [s.venue, s.service, s.date ?? ''].join()
const first = (end: number) => (end >= DAY ? 23 * 60 : Math.min(end - 30, 22 * 60))

/** 横轴从几点到几点：照原定那一刻定。改得太早、过了零点，装不下了才往外接，只加不减 */
export function axisOf(plan: number, end: number): [number, number] {
  const t0 = first(plan),
    late = Math.max(plan, end) >= DAY
  return [end - 10 < t0 ? Math.floor((end - 10) / 30) * 30 : t0, late ? 25 * 60 + 20 : 24 * 60 + 50]
}

const pin = signal<{ of: string; end: number } | null>(null)
/** 从现在这个时刻重新记起：重放的那几场，换一种散场说法不算人改的 */
export const repin = () => {
  const s = scenario.peek()
  pin.value = { of: showOf(s), end: planned(s) }
}
effect(() => {
  const s = scenario.value
  // 网页刚打开、网址还没读进来时不记
  if (!packs.value) pin.value = null
  else if (pin.peek()?.of !== showOf(s)) repin()
})
/** 原定几点散 */
export const plannedEnd = () => pin.value?.end ?? planned(scenario.value)
