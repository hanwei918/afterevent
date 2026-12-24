/** 先写下来，等那一晚过去再对：开演以前写下的三场，写下以后不改 */
import '../styles/ahead.css'
import { asStep } from '../state/address.ts'
import { CHECKS, layout, rowsOf, shortOf, WRITTEN, type Show, type Written } from '../analysis/ahead.ts'
import { Fold } from './Fold.tsx'
import { repin } from '../state/axis.ts'
import { moveTo } from '../state/move.ts'

/** 照写下的那份设定打开，不看案例后来有没有改过 */
const open = (x: Show) =>
  asStep(() => {
    moveTo(x.given.venue, x.given)
    repin()
  })

/** all 平时就是写下的那份；测试里换成改过一次的，看新数会不会混进前面 */
export function Ahead({ all = WRITTEN }: { all?: Written[] }) {
  const { day, shows, later } = layout(all)
  return (
    <Fold id="ahead" class="ah" title={`三场还没开演的预测，${day}写下`} say="数写下以后不改，等那一晚过去再对。">
      <p>这几个数写下以后不改，等那一晚过去再对。都是仿真估算。</p>
      <p>
        1 万人和散场时刻是假设。那一晚的人数、时刻不一样，不能直接拿这几个数去比，<b>要先换成真的，再算一遍</b>。
      </p>
      <div class="ah-list">
        <Shows xs={shows} />
        <details class="bs-item">
          <summary>
            <b>事后拿什么来对，对不上说明什么</b>
            <span>有多少人没赶上末班，没有公开数，只能对它前面的几步。</span>
          </summary>
          <Rows xs={CHECKS.map(([what, from, means]) => [what, `${from}${means}`])} />
          <p class="note">几步都对得上，也只说明这几步像。赶不上的人数还是仿真估算。</p>
        </details>
      </div>
      {later.map((x) => (
        <div key={x.title}>
          <h3>{x.title}</h3>
          <p>上面 {day}写的没有动，下面是改了以后重算的。</p>
          <div class="ah-list">
            <Shows xs={x.shows} />
          </div>
        </div>
      ))}
    </Fold>
  )
}

const Shows = ({ xs }: { xs: Show[] }) => (
  <>
    {xs.map((x) => {
      const [what, n, sub] = shortOf(x)
      return (
        <details key={x.id} class="bs-item">
          <summary>
            <b>
              {what}
              <br />
              {n}
            </b>
            <span>{sub}</span>
          </summary>
          <Rows xs={rowsOf(x)} />
          <button class="quiet" onClick={() => open(x)}>
            打开这一场
          </button>
        </details>
      )
    })}
  </>
)

const Rows = ({ xs }: { xs: [string, string][] }) => (
  <dl class="src">
    {xs.map(([k, x]) => (
      <div key={k}>
        <dt>{k}</dt>
        <dd>{x}</dd>
      </div>
    ))}
  </dl>
)
