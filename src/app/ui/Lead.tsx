/** 协调会单最上面：还没定下任何安排时，一个按钮把主办方自己能定的排进去，当场换成有安排的那张。
 *  三招还没比完、比下来都不管用的场次，不出这个按钮 */
import { useState } from 'preact/hooks'
import { about, eventKey, hasLevers, movesOf, scenario } from '../state/store.ts'
import { BUSES, EARLY, FEW, type Moves } from '../analysis/moves.ts'
import { adopt } from './Moves.tsx'
import { fallsShort, findEnough } from './enough.ts'

const NAMES = { early: `早 ${EARLY} 分钟散`, bus: `${BUSES} 辆车` }
/** 「早 10 分钟散、20 辆车」。没有值得做的是空的 */
export const leadText = (m: Pick<Moves, 'mine' | 'base'>): string =>
  m.base < FEW ? '' : m.mine.map((id) => NAMES[id]).join('、')

export function Lead() {
  const s = scenario.value,
    m = movesOf.value?.m,
    of = eventKey(s),
    [did, setDid] = useState(''),
    what = m ? leadText(m) : ''
  if (!m || !what) return null
  if (!hasLevers(s))
    return (
      <div class="doc-lead no-print">
        <button
          class="primary"
          onClick={() => {
            adopt(m, 'both')
            setDid(of)
          }}
        >
          先把{what}排进去（剩约 {about(m.own)} 人）
        </button>
        <p class="note">
          {fallsShort(s, m) ? (
            <>
              排进去还剩不少人。
              <button class="link" onClick={findEnough}>
                先找一套够的
              </button>
            </>
          ) : (
            '现在这张单还没有安排。点一下，车去哪、几点发、牌子怎么写都会排好，随时能退回。'
          )}
        </p>
      </div>
    )
  return did === of ? (
    <p class="doc-lead note no-print" aria-live="polite">
      {what}已经排进这张单。
      <button
        class="link"
        onClick={() => {
          adopt(m, 'off')
          setDid('')
        }}
      >
        退回没有安排的那张
      </button>
    </p>
  ) : null
}
