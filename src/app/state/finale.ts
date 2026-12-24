/** 放完以后往下接：一个按钮，把自己能定的几样都做了，再看这一夜还有多少人没坐上地铁。
 *  结果在播放的时候就先算好，点下去红点马上开始变 */
import { batch, computed, effect, signal } from '@preact/signals'
import { ask } from './client.ts'
import { FEW, LEAST, ownPatch, type Moves } from '../analysis/moves.ts'
import { done, overview, playing } from './playback.ts'
import { readyOf } from './ready.ts'
import { sooner, type Scenario } from './scenario.ts'
import { after, hasLevers, movesNow, movesOf, patched, plain, same, scenario, shown } from './store.ts'
import type { View } from './view.ts'

/** 红点变完用多久，毫秒 */
export const TURN = 1500
/** 自己能定的几样都做了，是哪一场。人本来就不多、做了也帮不上的，是 null */
export function easyOf(s: Scenario, m: Moves | null | undefined): Scenario | null {
  if (!m?.mine.length || m.base < FEW || m.base - m.own < LEAST) return null
  return patched(s, ownPatch(s, m))
}
/** 「早 10 分钟散，再派 20 辆车」 */
export const easyText = (s: Scenario): string =>
  [sooner(s) > 0 && `早 ${sooner(s)} 分钟散`, s.buses > 0 && `派 ${s.buses} 辆车`].filter(Boolean).join('，再')
export const easy = computed(() => {
  const s = scenario.value
  return hasLevers(s) ? null : easyOf(s, movesOf.value?.m ?? readyOf(plain(s))?.moves)
})
/** 刚用这个按钮做了哪几样 */
const sent = signal<Scenario | null>(null)
/** 这一行该说什么：end 是刚放完、什么都没做；home 是做了安排，看剩多少人；null 是平时那一行 */
export const finale = computed<'end' | 'home' | null>(() => {
  const v = shown.value,
    s = scenario.value
  if (!overview.value || !v) return null
  if (hasLevers(s)) return (done.value || same(sent.value, s)) && after.value ? 'home' : null
  return done.value ? 'end' : null
})

/** 提前算好的那一份 */
let early: View | null = null
const solve = async (s: Scenario): Promise<View | null> =>
  same(early?.scenario, s) ? early : (early = await ask<View | null>({ kind: 'solve', scenario: s }, 'finale'))
/** 又去播放、看某一刻了，下回放完重新说 */
effect(() => {
  if (!overview.value) sent.value = null
})
effect(() => {
  if (playing.value && !hasLevers(scenario.value)) void movesNow()
})
effect(() => {
  const s = easy.value
  if (s && (playing.value || done.value)) void solve(s).catch(() => {})
})

/** 下一份结果要一批一批地换上去：给地图看的，见 stage.ts 的 setView */
let due: Scenario | null = null
export function turnOf(v: View): number {
  if (!due || !same(due, v.scenario)) return 0
  due = null
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : TURN
}
/** 让他们回家 */
export async function bringHome() {
  const s = easy.peek()
  if (!s) return
  const v = await solve(s)
  // 等的时候改了别的，就不套了
  if (!v || !same(easy.peek(), s)) return
  batch(() => {
    due = s
    sent.value = s
    after.value = v
    scenario.value = s
  })
}
