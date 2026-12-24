import { useRef } from 'preact/hooks'
import { asStep } from '../state/address.ts'
import { repin } from '../state/axis.ts'
import { CASES, caseScenario, isCase, type Case } from '../analysis/cases.ts'
import { moveTo } from '../state/move.ts'
import { about, eventKey, hm, scenario, unnoticed } from '../state/store.ts'
import { lineText } from '../text/text.ts'
import { hold } from './hold.ts'

/** 每一场都从头摆起，上一场的对策不带过来；按返回能退回刚才那一场 */
const open = (c: Case, end?: number) =>
  asStep(() => {
    moveTo(c.set.venue!, caseScenario(c, end))
    repin()
  })
/** 零点以后写 0:10，和说明里的写法一样 */
const short = (t: number) => hm(t).replace(/^0/, '')

export function Cases() {
  const box = useRef<HTMLElement>(null)
  // 换一场，上面的片区表会长会短：点中的那一行、散场时刻和出处留在眼前
  const go = (c: Case, end?: number) => {
    hold(box.current!)
    open(c, end)
  }
  const s = scenario.value,
    on = CASES.find((c) => isCase(c, s)),
    was = unnoticed.value?.of === eventKey(s) ? unnoticed.value.stranded : null
  return (
    <section class="cases" ref={box}>
      <h2>按公告和报道重放</h2>
      <div class="case-row">
        {CASES.map((c) => (
          <button key={c.id} aria-pressed={on === c} onClick={() => go(c)}>
            <span>{c.date.replace(/-/g, '.')}</span>
            <b>{c.name}</b>
          </button>
        ))}
      </div>
      {on?.ends && (
        <div class="case-ends" role="group" aria-label="按几点散场算">
          {on.ends.map(([t, why]) => (
            <button key={t} aria-pressed={s.end === t} onClick={() => go(on, t)}>
              <b>{short(t)} 散场</b>
              <span>{why}</span>
            </button>
          ))}
        </div>
      )}
      {on && (
        <p class="note">
          {on.say}{' '}
          {on.src.map(([n, u], i) => (
            <>
              {i > 0 && '；'}
              <a href={u} target="_blank" rel="noreferrer">
                {n}
              </a>
            </>
          ))}
        </p>
      )}
      {(s.notice?.length ?? 0) > 0 && (
        <p class="note strong">
          已按公布的延时算：
          {s
            .notice!.map((n) => `${lineText(n.line)}${n.station}站${n.to ? `往${n.to}方向` : ''}延到 ${hm(n.until)}`)
            .join('；')}
          。{was != null && `不延的话，约 ${about(was)} 人赶不上。`}
        </p>
      )}
    </section>
  )
}
