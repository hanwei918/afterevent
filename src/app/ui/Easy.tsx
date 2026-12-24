/** 「怎么办」里三招后面的一小节：只要开口的两样，请地铁把加密多撑一会儿、把最慢的站口放开。单列，不排名 */
import { useEffect } from 'preact/hooks'
import { computed, signal } from '@preact/signals'
import { ask } from '../state/client.ts'
import { easeName, flip, taken, thenSay, whenSay, whoSay, type Easy as Found } from '../analysis/easy.ts'
import { TIMES } from '../analysis/moves.ts'
import { sooner } from '../state/scenario.ts'
import { eventKey, failure, movesOf, scenario, set } from '../state/store.ts'
import { Row } from './Row.tsx'

const got = signal<{ of: string; x: Found } | null>(null)
/** 眼前这一场的；没算出来是 null */
export const easyOfNow = computed(() => (got.value?.of === eventKey(scenario.value) ? got.value.x : null))
/** 正在算哪一场：采用一样、退回一样都还是这一场，不用从头再算 */
const doing = signal('')
/** 头一回还没算出来：小表里那一行先占着地方 */
export const easyBusy = computed(() => doing.value === eventKey(scenario.value) && !easyOfNow.value)

async function easyNow() {
  const s = scenario.peek(),
    of = eventKey(s),
    m = movesOf.peek()?.m
  if (!m || doing.peek() === of || (got.peek()?.of === of && got.peek()!.x.n >= TIMES)) return
  const put = (x: Found | null) => {
    if (x && eventKey(scenario.peek()) === of) got.value = { of, x }
  }
  doing.value = of
  try {
    put(await ask<Found | null>({ kind: 'easy', scenario: s, mine: m.mine, n: TIMES }, 'easy', put))
  } catch (e) {
    failure.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (doing.peek() === of) doing.value = ''
  }
}

export function Easy() {
  const s = scenario.value,
    of = eventKey(s),
    m = movesOf.value?.m,
    x = got.value?.of === of ? got.value.x : null
  // 自己能定的是哪几样，要等三招那边先算出来
  useEffect(() => void easyNow(), [of, !m])
  if (!m || !x?.rows.length) return null
  const two = x.rows.length > 1,
    above = m.wait ? 3 : m.rows.length
  return (
    <details class="hand moves">
      <summary>还有{two ? '两' : '一'}样，开口就行</summary>
      <p>
        {two ? '这两样都' : '这一样'}只管站外排队，有没有用要看当晚的队伍，所以单列
        {above > 0 && `，不和上面${above > 1 ? `${above > 2 ? '三' : '两'}招` : '那一招'}排名`}。
        {two ? '只做其中一样' : '做了以后'}，还剩多少人：
      </p>
      <ol class="rows">
        {x.rows.map((r) => (
          <Row
            key={r.id}
            title={easeName(r)}
            note={whoSay(r, x, sooner(s))}
            left={r.left}
            base={x.base}
            on={taken(s, r)}
            toggle={() => set(flip(scenario.peek(), r))}
          >
            <p class="note strong">{whenSay(r, x)}</p>
            {x.mine.length > 0 && <p class="note">{thenSay(r, x)}</p>}
          </Row>
        ))}
      </ol>
    </details>
  )
}
