/** 首屏先给的那一套（早 10 分钟、派 20 辆）够不够用。不够就直说，再替他配一套够的 */
import { drivesFor } from '../live/live.ts'
import { ENOUGH, type Moves } from '../analysis/moves.ts'
import type { Scenario } from '../state/scenario.ts'
import { page } from '../state/page.ts'
import { play } from '../state/playback.ts'
import { scenario, targetOf, tiering, tiersNow } from '../state/store.ts'
import { toPage } from './Finale.tsx'
import { landOn } from './PageSwitch.tsx'

/** 自己能定的都做了，剩下的还超过坐地铁人数的 5% */
export const fallsShort = (s: Scenario, m: Pick<Moves, 'own'>): boolean => m.own > targetOf(s, ENOUGH)

/** 翻到「怎么办」，当场配三档 */
export function findEnough() {
  toPage('how')
  if (!tiering.peek()) void tiersNow(ENOUGH, undefined, drivesFor)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => document.querySelector('#page .auto')?.scrollIntoView({ block: 'start' })),
  )
}
/** 哪套都压不下去：去全城页看换到哪里办 */
export function elsewhere() {
  play(false)
  page.value = 'city'
  landOn('city')
}
