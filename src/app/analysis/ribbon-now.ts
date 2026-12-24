/** 眼前这一场的那条带：有提前算好的直接用；没有的，等别的都算完、图还开着，才在后台慢慢补 */
import { computed, effect, signal } from '@preact/signals'
import { ask } from '../state/client.ts'
import { readyOf } from '../state/ready.ts'
import { whole, type Ribbon } from './ribbon.ts'
import { curveBase, curveNow, plain, same, scenario, spread } from '../state/store.ts'

/** 跟原定几点散、做不做对策都没有关系，比对是不是同一场时抹平 */
const keyOf = () => JSON.stringify({ ...plain(scenario.value), end: 0, orig: undefined })
const got = signal<{ of: string; r: Ribbon } | null>(null)
/** 还没开始算是 null；算到一半只有一截 */
export const ribbonNow = computed<Ribbon | null>(() => {
  const x = got.value
  return readyOf(plain(scenario.value))?.ribbon ?? (x && x.of === keyOf() ? x.r : null)
})
/** 曲线和误差范围都算完了，这时再算不挡着谁 */
const free = computed(
  () =>
    curveBase.value.length > 0 &&
    ![...curveBase.value, ...curveNow.value].some((p) => p.rough) &&
    same(spread.value?.of, scenario.value),
)

/** 图开着时调用，返回的函数在图关掉时调用。中途改了设定就停下让路，空下来接着没算完的几档往下算 */
export function fillRibbon(): () => void {
  let on = false
  const stop = () => {
    if (on) void ask({ kind: 'ribbon', scenario: null, n: 0 }, 'ribbon').catch(() => {})
    on = false
  }
  const off = effect(() => {
    if (!free.value) return stop()
    const s = plain(scenario.value),
      of = keyOf(),
      had = got.peek()?.of === of ? got.peek()!.r : null
    if (on || readyOf(s)?.ribbon || (had && whole(had))) return
    on = true
    const put = (r: Ribbon | null) => {
      if (r) got.value = { of, r }
    }
    // 算不出来就还是一条线，不打扰人
    ask<Ribbon | null>({ kind: 'ribbon', scenario: s, n: 48, had: had?.rungs }, 'ribbon', put).then(put, () => {})
  })
  return () => {
    off()
    stop()
  }
}
