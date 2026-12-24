/** 散场后回填的数放在哪：这台浏览器里，按场次分开存；网址里也写一份，见 address.ts。不上传。
 *  键里不放几点散和各项假设：套用了改动，填过的数还在 */
import { computed, signal } from '@preact/signals'
import { readReal, realText, stationIn } from './link.ts'
import type { Real } from '../sheet/review.ts'
import type { Scenario } from './scenario.ts'
import { model, scenario } from './store.ts'

const STORE = 'afterevent.real'
/** 填了日期就按日期认，人数改成实际的也还是那一场；没填的，按时刻表和人数认 */
export const showKey = (s: Scenario): string => [s.venue, ...(s.date ? [s.date] : [s.service, s.attendance])].join('|')

const all = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {}
  } catch {
    return {} /* 隐私模式下读不到，就当没有 */
  }
}
/** 这次打开以来填的、从网址读来的 */
const filled = signal<Record<string, Real>>({})
/** 现在这一场填了什么。网址里的先用，再看本机存的 */
export const real = computed<Real>(() => {
  const k = showKey(scenario.value)
  return filled.value[k] ?? readReal(String(all()[k] ?? ''), stationIn(model.packs))
})
/** 从网址读来的，只在这次用，不盖掉本机存的 */
export const takeReal = (x: Real) => {
  filled.value = { ...filled.peek(), [showKey(scenario.peek())]: x }
}
/** 人改了一格；n 是空的就是清掉 */
export function fill(key: string, n: number | null) {
  const { [key]: _, ...rest } = real.peek()
  keep(n == null ? rest : { ...rest, [key]: n })
}
export const wipe = () => keep({})
function keep(x: Real) {
  takeReal(x)
  const k = showKey(scenario.peek()),
    { [k]: _, ...rest } = all()
  try {
    localStorage.setItem(STORE, JSON.stringify(Object.keys(x).length ? { ...rest, [k]: realText(x) } : rest))
  } catch {
    /* 不让存就算了，网址里还有 */
  }
}
/** 存着的某一场回填了几格 */
export const filledOf = (s: Pick<Scenario, 'venue' | 'date' | 'service' | 'attendance'>): number => (
  filled.value,
  (all()[showKey(s as Scenario)] ?? '').split(',').filter(Boolean).length
)
