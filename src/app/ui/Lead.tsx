/** 协调会单最上面：还没定下任何安排时，一个按钮把主办方自己能定的排进去，当场换成有安排的那张。
 *  三招还没比完、比下来都不管用的场次，不出这个按钮 */
import { signal } from '@preact/signals'
import { useEffect, useState } from 'preact/hooks'
import { about, eventKey, hasLevers, movesOf, scenario } from '../state/store.ts'
import { BUSES, EARLY, FEW, type Moves } from '../analysis/moves.ts'
import { adopt } from './Moves.tsx'
import { fallsShort, findEnough } from './enough.ts'

const NAMES = { early: `早 ${EARLY} 分钟散`, bus: `${BUSES} 辆车` }
/** 「早 10 分钟散、20 辆车」。没有值得做的是空的 */
export const leadText = (m: Pick<Moves, 'mine' | 'base'>): string =>
  m.base < FEW ? '' : m.mine.map((id) => NAMES[id]).join('、')

/** 点开协调会单时还什么安排都没定：先照建议的那一套排好，开会的人第一眼看到的就是能签字的单子 */
const wanted = signal(false)
/** 哪几场已经替他排过一次。退回去以后再点开，不再自己排 */
const given = new Set<string>()
export function wantDraft() {
  const s = scenario.peek()
  if (!hasLevers(s) && !given.has(eventKey(s))) wanted.value = true
}

export function Lead() {
  const s = scenario.value,
    m = movesOf.value?.m,
    of = eventKey(s),
    [did, setDid] = useState(''),
    what = m ? leadText(m) : ''
  const take = () => {
    given.add(of)
    adopt(m!, 'both')
    setDid(of)
  }
  useEffect(() => {
    if (!wanted.value || !m) return
    wanted.value = false
    if (what && !hasLevers(s)) take()
  }, [m, what, wanted.value])
  if (!m || !what) return null
  const short = fallsShort(s, m) && (
    <>
      还剩不少人，
      <button class="link" onClick={findEnough}>
        找一套够的
      </button>
      。
    </>
  )
  if (!hasLevers(s))
    return (
      <div class="doc-lead no-print">
        <button class="primary" onClick={take}>
          换成建议稿（剩约 {about(m.own)} 人）
        </button>
        <p class="note">
          这张是不做安排的单子。建议稿是{what}，车去哪、几点发、牌子怎么写都排好了。{short}
        </p>
      </div>
    )
  return did === of ? (
    <p class="doc-lead note no-print" aria-live="polite">
      这是建议稿：{what}，剩约 {about(m.own)} 人，每一样都能改。{short}
      <button
        class="link"
        onClick={() => {
          adopt(m, 'off')
          setDid('')
        }}
      >
        看不做安排的那张
      </button>
    </p>
  ) : null
}
