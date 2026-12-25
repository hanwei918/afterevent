/** 「怎么办」里的一块：要稳，得早散多少、派多少车。早散每多 10 分钟省下的包车费，就是那 10 分钟值多少钱 */
import '../styles/worth.css'
import { computed, signal } from '@preact/signals'
import { useEffect } from 'preact/hooks'
import { ask } from '../state/client.ts'
import { readyOf } from '../state/ready.ts'
import { bareOf, busFee, endEarly, planned, sooner, type Scenario } from '../state/scenario.ts'
import { about, adopt, eventKey, hm, scenario, targetOf, unadopt } from '../state/store.ts'
import { BUSES, EARLY, SOONEST, wanOf } from '../analysis/moves.ts'
import { gap } from '../text/text.ts'
import type { View } from '../state/view.ts'
import { Dots } from './Dots.tsx'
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

/** 稳不稳只用三个说法，和「算稳」那条线一致：八成假设下达标是稳，过半是平常够用，再少就是看运气 */
export const sureWord = (ok: number, n: number = TIMES): string =>
  ok >= Math.ceil(0.8 * n) ? '稳' : ok * 2 >= n ? '平常够用' : '看运气'

const swapped = signal<{ of: string; r: { buses: number; left: number } | null } | null>(null)
/** 眼前这一场，再早 10 分钟、少派车的那一套；没算过、省不了车是 null */
export const swapNow = computed((): { plan: Scenario; left: number } | null => {
  const s = scenario.value,
    x = swapped.value
  return x?.r && x.of.startsWith(`${eventKey(s)}|`)
    ? { plan: { ...bareOf(s), ...endEarly(s, 2 * EARLY), buses: x.r.buses }, left: x.r.left }
    : null
})
/** 再多早散 10 分钟，车少派几辆也不比推荐的那一套差：钱省了，代价是更难请人点头。省不了车就不列 */
export function Swap({ base, own, buses }: { base: number; own: number; buses: number }) {
  const s = scenario.value,
    of = `${eventKey(s)}|${buses}|${Math.round(own)}`,
    early = 2 * EARLY,
    can = planned(s) - early >= SOONEST
  useEffect(() => {
    if (!can || swapped.peek()?.of === of) return
    let gone = false
    const run = async () => {
      let r: { buses: number; left: number } | null = null
      for (let n = 0; n < buses && !r && !gone; n += 5) {
        const v = await ask<View>(
          { kind: 'solve', scenario: { ...bareOf(s), ...endEarly(s, early), buses: n } },
          'swap',
        )
        if (v.totals.strandedAll <= own) r = { buses: n, left: v.totals.strandedAll }
      }
      if (!gone) swapped.value = { of, r }
    }
    void run().catch(() => {})
    return () => {
      gone = true
    }
  }, [of])
  const r = can && swapped.value?.of === of ? swapped.value.r : null
  if (!r) return null
  const plan: Scenario = { ...bareOf(s), ...endEarly(s, early), buses: r.buses },
    on = sooner(s) === early && s.buses === r.buses && !s.specials && !Object.values(s.extend).some((m) => m > 0),
    fee = busFee(s)
  return (
    <li class={on ? 'is-on' : ''}>
      <b>
        早 {early} 分钟散，{r.buses ? `车只派 ${r.buses} 辆` : '不派车'}
      </b>
      <span class="plans-n">
        约 <b>{about(r.left)}</b> 人赶不上，<em>少约 {gap(r.left, base).toLocaleString('zh-CN')}</em>
      </span>
      <Dots left={r.left} base={base} />
      <small>
        包车少花约 {wanOf((buses - r.buses) * fee)} 万元。再早 {EARLY} 分钟，艺人和票务更难点头，所以没当首选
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
        {sureWord(r.ok, x.n)}：{x.n} 组假设 {r.ok} 组达标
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
