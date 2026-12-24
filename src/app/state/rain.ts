/** 下雨比不下雨多多少人赶不上：同一场，只把步速换回平常的再算一遍 */
import { effect, signal } from '@preact/signals'
import { RAIN } from '../text/text.ts'
import { ask } from './client.ts'
import { DEFAULTS, type Scenario } from './scenario.ts'
import { hasLevers, packs, same, scenario } from './store.ts'
import type { View } from './view.ts'

/** of 是下雨的那一场，dry 是同一场不下雨剩多少人 */
export const dryNow = signal<{ of: Scenario; dry: number } | null>(null)
effect(() => {
  const s = scenario.value
  if (!packs.value || s.pace !== RAIN || hasLevers(s) || same(dryNow.peek()?.of, s)) return
  void ask<View | null>({ kind: 'solve', scenario: { ...s, pace: DEFAULTS.pace } }, 'dry').then(
    (v) => {
      if (v && same(scenario.peek(), s)) dryNow.value = { of: s, dry: v.totals.strandedAll }
    },
    () => {
      /* 没算成就不说这一句 */
    },
  )
})
