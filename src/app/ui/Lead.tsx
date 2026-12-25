/** 协调会单最上面：还没定下任何安排时，一个按钮把主办方自己能定的排进去，当场换成有安排的那张。
 *  三招还没比完、比下来都不管用的场次，不出这个按钮 */
import { batch, effect, signal } from '@preact/signals'
import { useEffect } from 'preact/hooks'
import { about, eventKey, hasLevers, movesOf, same, scenario, tab, targetOf, tiers, tiersNow } from '../state/store.ts'
import type { Scenario } from '../state/scenario.ts'
import { open } from '../state/layout.ts'
import { drivesFor } from '../live/live.ts'
import { bestOf } from '../analysis/tiers.ts'
import { BUSES, EARLY, ENOUGH, FEW, type Moves } from '../analysis/moves.ts'
import { adopt } from './Moves.tsx'
import { fallsShort } from './enough.ts'

const NAMES = { early: `早 ${EARLY} 分钟散`, bus: `${BUSES} 辆车` }
/** 「早 10 分钟散、20 辆车」。没有值得做的是空的 */
export const leadText = (m: Pick<Moves, 'mine' | 'base'>): string =>
  m.base < FEW ? '' : m.mine.map((id) => NAMES[id]).join('、')

/** 点开协调会单时还什么安排都没定：先照建议的那一套排好，开会的人第一眼看到的就是能签字的单子。
 *  这只是看：没点「采用这套」就离开单子，散场时刻和安排都退回原样 */
const wanted = signal(false)
/** 正在看的建议稿：plan 是排好的那一套，was 是点开以前的样子。没在看是 null */
export const draft = signal<{ was: Scenario; plan: Scenario } | null>(null)
/** 正在给建议稿找更好的一套 */
const seeking = signal(false)
/** 找的时候他自己定下来的是哪一套 */
let stood: Scenario | null = null
/** 哪几场说过「看不做安排的」。再点开时不替他排 */
const plainly = new Set<string>()
export function wantDraft() {
  const s = scenario.peek()
  if (!hasLevers(s) && !plainly.has(eventKey(s))) wanted.value = true
}
const bare = (s: Scenario) => ({ ...s, rev: undefined })
/** 换上去的时候记住原样 */
function show(was: Scenario) {
  const plan = scenario.peek()
  if (hasLevers(plan)) draft.value = { was, plan }
}
/** 不看了。中途又改过别的，就是他自己的了，不退 */
function leave() {
  const x = draft.peek()
  wanted.value = false
  if (!x) return
  draft.value = null
  if (same(bare(scenario.peek()), bare(x.plan))) scenario.value = { ...x.was, rev: scenario.peek().rev }
  if (seeking.peek()) stood = scenario.peek()
}
effect(() => {
  if (!(open.value && tab.value === 'sheet')) leave()
})
effect(() => {
  const x = draft.value
  if (x && !seeking.value && !same(bare(scenario.value), bare(x.plan))) draft.value = null
})

/** 先把建议的那一套摆上；不够的接着找更好的，找到当场换。找的时候他点了采用、离开了，就以他为准 */
async function take(m: Moves) {
  const was = scenario.peek()
  adopt(m, 'both')
  show(was)
  if (!fallsShort(was, m)) return
  const mine = draft.peek()
  seeking.value = true
  try {
    await tiersNow(ENOUGH, undefined, drivesFor)
  } finally {
    const now = scenario.peek(),
      kept = draft.peek()
    batch(() => {
      seeking.value = false
      if (kept && kept === mine) draft.value = { was, plan: now }
      else if (stood) scenario.value = { ...stood, rev: now.rev }
      stood = null
    })
  }
}
export function Lead() {
  const s = scenario.value,
    m = movesOf.value?.m,
    of = eventKey(s),
    what = m ? leadText(m) : '',
    x = draft.value,
    t = tiers.value?.of === of ? tiers.value.t : null,
    best = t && !t.doing && bestOf(t.tiers)
  useEffect(() => {
    if (!wanted.value || !m) return
    wanted.value = false
    if (what && !hasLevers(s)) void take(m)
  }, [m, what, wanted.value])
  if (!m || !what) return null
  if (x) {
    const mine = best && same(bare(best.scenario), bare(s)) ? best : null,
      left = mine ? mine.left : m.own
    return (
      <div class="doc-lead no-print" aria-live="polite">
        <button
          class="primary"
          onClick={() => {
            if (seeking.peek()) stood = s
            draft.value = null
          }}
        >
          采用这套
        </button>
        <p class="note">
          这是建议稿，还没采用：{mine ? mine.what : what}，剩约 {about(left)} 人。
          {seeking.value
            ? `不够，正在找更好的一套，已试 ${t?.doing?.tried ?? 0} 种，找到就换到这张单上。`
            : left > targetOf(s, ENOUGH) &&
              `没压到 5% 的目标（约 ${about(targetOf(s, ENOUGH))} 人），还要早散或者换个地方办。`}
          <button
            class="link"
            onClick={() => {
              plainly.add(of)
              leave()
            }}
          >
            看不做安排的那张
          </button>
        </p>
      </div>
    )
  }
  if (hasLevers(s)) return null
  return (
    <div class="doc-lead no-print">
      <button class="primary" onClick={() => void take(m)}>
        换成建议稿{fallsShort(s, m) ? '' : `（剩约 ${about(m.own)} 人）`}
      </button>
      <p class="note">这张是不做安排的单子。建议稿把车去哪、几点发、牌子怎么写都排好。</p>
    </div>
  )
}
