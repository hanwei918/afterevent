/** 「怎么办」的第三步：定个目标，配出几档方案带去开会 */
import { useEffect, useRef, useState } from 'preact/hooks'
import { drivesFor } from '../live/live.ts'
import { small } from '../state/layout.ts'
import { busFee, planned, sooner, type Scenario } from '../state/scenario.ts'
import {
  about,
  adopt,
  adviceNote,
  eventKey,
  hasLevers,
  hm,
  same,
  scenario,
  tab,
  targetOf,
  tiering,
  tiers,
  tiersNow,
  unadopt,
} from '../state/store.ts'
import { wanOf } from '../analysis/moves.ts'
import { bestOf, titleOf, type Tier } from '../analysis/tiers.ts'
import { Row } from './Row.tsx'
import { elsewhere } from './enough.ts'

const STAGE = { sooner: '早散到够', own: '不另求地铁', one: '求地铁延一条线', all: '能求的都求' }
/** 一首歌按几分钟算 */
const SONG = 5
const bareRev = (s: Scenario) => ({ ...s, rev: 0 })

export function Tiers() {
  const [share, setShare] = useState(5),
    s = scenario.value,
    x = tiers.value?.of === eventKey(s) ? tiers.value.t : null,
    target = targetOf(s, share / 100),
    out = useRef<HTMLParagraphElement>(null),
    from = useRef<number | null>(null)
  // 算完把结果送到眼前：已经看得见、或者等的时候自己滚开了，就不动
  useEffect(() => {
    const h = out.current,
      was = from.current
    if (tiering.value) {
      from.current ??= scrolled()
      return
    }
    from.current = null
    if (was == null || !h || Math.abs(scrolled() - was) > 60) return
    if (
      h.getBoundingClientRect().bottom + 240 >
      (document.querySelector('.ask')?.getBoundingClientRect().top ?? innerHeight)
    )
      h.scrollIntoView({
        block: 'start',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
    h.focus({ preventScroll: true })
  }, [tiering.value])
  const doing = x?.doing
  return (
    <section class="auto">
      <h2>定个目标，配几档方案带去开会</h2>
      <p>
        原定 {hm(planned(s))} 散，把赶不上的人压到坐地铁人数的{' '}
        <select aria-label="目标比例" value={share} onChange={(e) => setShare(Number(e.currentTarget.value))}>
          {[1, 2, 5, 10, 20].map((n) => (
            <option key={n} value={n}>
              {n}%
            </option>
          ))}
        </select>{' '}
        以内，也就是 {about(target)} 人。
      </p>
      <button class="primary" disabled={tiering.value} onClick={() => void tiersNow(share / 100, undefined, drivesFor)}>
        {tiering.value
          ? x?.tiers.some((t) => t.reached)
            ? '先看这套，还在比别的'
            : '正在配……'
          : x
            ? '重新配'
            : '配方案'}
      </button>
      {hasLevers(s) && !tiering.value && (
        <button
          class="quiet"
          onClick={() => {
            unadopt()
            tiers.value = null
          }}
        >
          清掉对策
        </button>
      )}
      {doing && (
        <p class="note" aria-live="polite">
          正在配「{STAGE[doing.id]}」这一档，已试 {doing.tried} 种安排
          {doing.steps.length > 0 && `。已定下：${doing.steps.join('；')}`}。
        </p>
      )}
      {adviceNote.value && <p class="note strong">{adviceNote.value}</p>}
      {x && (!tiering.value || x.tiers.some((t) => t.reached)) && (
        <p class="tier-say" ref={out} tabIndex={-1}>
          {x.tiers.length ? lead(x.tiers, x.base) : x.notes[0]}
        </p>
      )}
      {x && !tiering.value && x.base > x.target && !x.tiers.some((t) => t.reached) && (
        <p class="note">
          这个时刻、这么多人，光靠排车和延时不够，要改早散场、减人数，或者换个地方办。{' '}
          <button class="link" onClick={elsewhere}>
            看全城哪里还来得及
          </button>
        </p>
      )}
      {x && x.tiers.length > 0 && (
        <ol class="rows">
          {x.tiers.map((t) => (
            <Row
              key={t.id}
              title={titleOf(t)}
              note={
                <>
                  <span class="row-what">{t.what}。</span>
                  {t.id === 'sooner' &&
                    `早 ${sooner(t.scenario)} 分钟，可以提前开演，也可以少唱约 ${sooner(t.scenario) / SONG} 首。`}
                  {t.buses > 0 && `包车约 ${wanOf(t.buses * busFee(s))} 万元。`}要{t.who.join('、')}点头。
                  {t.bare != null &&
                    t.bare - t.left >= 50 &&
                    `前提是地铁散场时照惯例加密，这件事也要先说定：一列不加，就剩约 ${about(t.bare)} 人${t.reached && t.bare > x.target ? '，过不了目标' : ''}。`}
                </>
              }
              left={t.left}
              base={x.base}
              goal={x.target}
              on={same(bareRev(t.scenario), bareRev(s))}
              toggle={() => (same(bareRev(t.scenario), bareRev(scenario.peek())) ? unadopt() : adopt(t.scenario))}
            >
              {!tiering.value && (
                <p class="note">
                  {!t.trial || t.trial.n < 48
                    ? `正在换 48 组假设重算，看稳不稳${t.trial ? `，已算 ${t.trial.n} 组` : ''}。`
                    : `换 48 组假设重算，${t.trial.ok === 48 ? '组组都压得到' : t.trial.ok ? `有 ${t.trial.ok} 组压得到` : '没有一组压得到'}目标，中间值约 ${about(t.trial.mid)} 人。`}
                </p>
              )}
            </Row>
          ))}
        </ol>
      )}
      {x && !tiering.value && x.tiers.length > 0 && (
        <>
          <p class="note">
            横条上的竖线是目标，约 {about(x.target)} 人。
            {x.worth &&
              (x.worth.buses
                ? `「${x.worth.text}」要多开 ${x.worth.trains} 列车；换成只派接驳车，约 ${x.worth.buses} 辆才抵得上，包车约 ${wanOf(x.worth.buses * busFee(s))} 万元。`
                : `「${x.worth.text}」要多开 ${x.worth.trains} 列车；只派接驳车，派满也抵不上。`)}
          </p>
          {x.notes.map((n) => (
            <p key={n} class="note strong">
              {n}
            </p>
          ))}
          <p class="note">
            {x.endOnly != null
              ? `如果只靠提前散场，要在 ${hm(x.endOnly)} 前结束。`
              : '只靠提前散场，提前两小时也做不到。'}
          </p>
          <button
            class="primary"
            onClick={() => {
              tab.value = 'sheet'
              if (small.peek())
                requestAnimationFrame(() => document.getElementById('page')?.scrollIntoView({ block: 'start' }))
            }}
          >
            看协调会单
          </button>
        </>
      )}
    </section>
  )
}

/** 右栏（手机上是整页）滚到哪了 */
const scrolled = () => scrollY + (document.getElementById('page')?.scrollTop ?? 0)
/** 配完先说一句结论 */
const lead = (ts: Tier[], base: number): string => {
  const ok = ts.filter((t) => t.reached),
    t = bestOf(ts)!
  if (!ok.length) return `约 ${about(base)} 人最多降到约 ${about(t.left)} 人，还到不了目标。`
  return `${ok.length > 1 ? `按默认假设，${ok.length} 套都能达标。` : ''}「${t.name}」把约 ${about(base)} 人降到约 ${about(t.left)} 人，在目标以内。`
}
