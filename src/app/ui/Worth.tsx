/** 「怎么办」里的一块：要稳，得早散多少、派多少车。早散每多 10 分钟省下的包车费，就是那 10 分钟值多少钱 */
import '../styles/worth.css'
import { signal } from '@preact/signals'
import { ask } from '../state/client.ts'
import { readyOf } from '../state/ready.ts'
import { bareOf, endEarly, planned, sooner, type Scenario } from '../state/scenario.ts'
import { adopt, eventKey, hm, scenario, targetOf, unadopt } from '../state/store.ts'
import { BUSES } from '../analysis/moves.ts'
import { sureSay, type Sure, type SureRow } from '../analysis/sure.ts'

/** 目标和「配几档方案」一开始那个一样：坐地铁的 5% */
const SHARE = 0.05,
  TIMES = 48,
  MOST = 100
const got = signal<{ of: string; x: Sure | null; busy: boolean } | null>(null)
/** 换了场次，手上那份就不是它的了 */
const mine = (s: Scenario) => {
  const x = readyOf(bareOf(s))?.sure
  if (x) return { x, busy: false }
  return got.value?.of === eventKey(s) ? got.value : null
}
async function count() {
  const s = scenario.peek(),
    of = eventKey(s),
    put = (x: Sure | null, busy: boolean) => {
      if (got.peek()?.of === of) got.value = { of, x: x ?? got.peek()!.x, busy }
    }
  got.value = { of, x: null, busy: true }
  try {
    put(
      await ask<Sure | null>({ kind: 'sure', scenario: s, target: targetOf(s, SHARE), n: TIMES }, 'sure', (x) =>
        put(x, true),
      ),
      false,
    )
  } catch {
    if (got.peek()?.of === of) got.value = null
  }
}

export function Worth() {
  const s = scenario.value,
    now = mine(s),
    x = now?.x,
    need = Math.ceil(0.8 * TIMES),
    top = Math.round(targetOf(s, SHARE) / 10) * 10
  // 不做安排就稳的场次，没有可换的
  if (x && !now?.busy && x.rows[0]?.buses === 0) return null
  return (
    <section class="moves worth">
      <h2>早散 10 分钟，值多少包车费</h2>
      <p>
        只按默认假设达标，不算稳。换 {TIMES} 组假设，至少 {need} 组能压到 {top.toLocaleString('zh-CN')}{' '}
        人以内，才算稳。要稳，几点散、派几辆车可以互相换：
      </p>
      {x && x.rows.length > 0 && (
        <ol>
          {x.rows.map((r) => (
            <Line key={r.early} r={r} n={x.n} s={s} />
          ))}
        </ol>
      )}
      {now?.busy && (
        <p class="wait" aria-live="polite">
          正在一档一档地试，每一档都要换 {TIMES} 组假设重算，大约要半分钟……
        </p>
      )}
      {!now && (
        <button class="quiet" onClick={() => void count()}>
          算这一场
        </button>
      )}
      {x && !now?.busy && <p class="verdict">{sureSay(x, s)}</p>}
    </section>
  )
}

/** 「怎么办」头几档的最后一档：同样早散，要稳得派几辆。算好了才有 */
export function Steady({ early }: { early: number }) {
  const s = scenario.value,
    x = mine(s)?.x,
    r = x?.rows.find((y) => y.early === early)
  if (!x || !r?.buses || r.buses <= BUSES) return null
  const plan: Scenario = { ...bareOf(s), ...endEarly(s, r.early), buses: r.buses },
    on = sooner(s) === r.early && s.buses === r.buses && !s.specials && !Object.values(s.extend).some((m) => m > 0)
  return (
    <li class={on ? 'is-on' : ''}>
      <b>
        求稳：{r.early ? `早 ${r.early} 分钟散、` : ''}
        {r.buses} 辆车
      </b>
      <span class="plans-n is-word">
        {x.n} 组假设里 {r.ok} 组能压到约 {(Math.round(targetOf(s, SHARE) / 10) * 10).toLocaleString('zh-CN')} 人以内
      </span>
      <small>
        包车约 {Number((r.yuan! / 1e4).toFixed(1))} 万元
        {r.used != null && r.used < r.buses && `，平常用 ${r.used} 辆，其余备着`}
      </small>
      {on ? (
        <i>已采用</i>
      ) : (
        <button class="quiet" onClick={() => adopt(plan)}>
          采用
        </button>
      )}
    </li>
  )
}

function Line({ r, n, s }: { r: SureRow; n: number; s: Scenario }) {
  // 别的对策都不带，免得和表里数的不是同一套
  const plan: Scenario = { ...bareOf(s), ...endEarly(s, r.early), buses: r.buses ?? 0 },
    on =
      r.buses != null &&
      r.early + r.buses > 0 &&
      sooner(s) === r.early &&
      s.buses === r.buses &&
      !s.specials &&
      !Object.values(s.extend).some((m) => m > 0),
    what = `${r.early ? `早 ${r.early} 分钟散` : '照原定散'}，${r.buses ? `派 ${r.buses} 辆车` : '不派车'}`
  return (
    <li class={r.buses == null ? 'is-no' : on ? 'is-on' : ''}>
      <b>
        {hm(planned(s) - r.early)}
        <small>{r.early ? `早 ${r.early} 分钟` : '原定'}</small>
      </b>
      <span class="worth-n">
        {r.buses == null ? (
          <>
            派 {MOST} 辆也不够
            <small>
              {n} 组里只有 {r.ok} 组做得到
            </small>
          </>
        ) : r.buses ? (
          <>
            {r.buses} 辆车
            <small>
              约 {Number((r.yuan! / 1e4).toFixed(1))} 万元
              {r.used != null && r.used < r.buses && `，平常用 ${r.used} 辆，其余备着`}
            </small>
          </>
        ) : (
          '不用派车'
        )}
      </span>
      {r.buses != null && (
        <button
          class="quiet"
          aria-pressed={on}
          aria-label={`${on ? '撤掉' : '采用'}：${what}`}
          onClick={() => (on ? unadopt() : adopt(plan))}
        >
          {on ? '已采用' : '采用'}
        </button>
      )}
      <span class="worth-bar" style={{ '--k': (r.buses ?? MOST) / MOST }}>
        <i />
      </span>
    </li>
  )
}
