/** 「怎么办」的前两步：先比三招，哪一样最管用；再看自己能定的都做了，还值不值得去求地铁 */
import '../styles/how.css'
import type { ComponentChildren } from 'preact'
import { useEffect } from 'preact/hooks'
import {
  askSay,
  BUSES,
  busesOf,
  dropSay,
  EARLY,
  FEW,
  LEAST,
  rankSay,
  SOONEST,
  wanOf,
  type Move,
  type Moves as Compared,
} from '../analysis/moves.ts'
import { bareOf, busFee, endEarly, hasMoves, planned, sooner, withLine, type Scenario } from '../state/scenario.ts'
import { denseSay, matters, TEN } from '../analysis/dense.ts'
import { gap } from '../text/text.ts'
import { easeName, taken } from '../analysis/easy.ts'
import {
  about,
  denseNow,
  hasLevers,
  hm,
  model,
  movesNow,
  movesOf,
  moving,
  num,
  same,
  scenario,
  set,
  shown,
  tab,
  targetOf,
} from '../state/store.ts'
import { checkNow, replanned } from '../live/recheck.ts'
import { small } from '../state/layout.ts'
import { readyOf } from '../state/ready.ts'
import { easyBusy, easyOfNow } from './Easy.tsx'
import { CheckLine } from './Check.tsx'
import { Dots, dotOf } from './Dots.tsx'
import { Row } from './Row.tsx'
import { Steady, sureWord, Swap } from './Worth.tsx'

const nameOf = (id: 'early' | 'bus', m: Pick<Compared, 'buses'> | null | undefined) =>
  id === 'early' ? `早 ${EARLY} 分钟散` : `派 ${busesOf(m)} 辆接驳车`

/** 主办方自己能定的、管用的那几样一起采用；line 是连地铁那条一起，off 是都退回去 */
export const adopt = (m: Pick<Compared, 'mine' | 'ask' | 'buses'>, what: 'both' | 'line' | 'off') =>
  set({
    ...endEarly(scenario.peek(), what === 'off' || !m.mine.includes('early') ? 0 : EARLY),
    buses: what === 'off' || !m.mine.includes('bus') ? 0 : busesOf(m),
    extend: {},
    oneWay: {},
    specials: 0,
    ...(what === 'line' && m.ask!.set),
  })
/** 「早 10 分钟散，再派 20 辆接驳车」 */
export const mineText = (m: Pick<Compared, 'mine' | 'buses'>): string => m.mine.map((id) => nameOf(id, m)).join('，再')

/** 这一样现在采用了没有 */
const isOn = (id: Move['id'], now: Scenario, line: Compared['line'], x?: Move): boolean =>
  id === 'early'
    ? sooner(now) === EARLY
    : id === 'bus'
      ? now.buses === (x?.set.buses ?? BUSES)
      : !!line && now.extend[line.name] === line.minutes && now.oneWay?.[line.name] === x?.set.oneWay?.[line.name]

/** 从 b 降到 a，少几个人：和写出来的两个数对得上 */
const less = (a: number, b: number) => gap(a, b).toLocaleString('zh-CN')
/** children 排在三张方案卡后面、「拆开看」前面 */
export function Moves({ children }: { children?: ComponentChildren }) {
  const s = scenario.value,
    x = movesOf.value
  // 场次一变就重新比；还在拖的时候先等等
  useEffect(() => {
    if (x) return void movesNow()
    const t = setTimeout(() => void movesNow(), moving.peek() ? 700 : 0)
    return () => clearTimeout(t)
  }, [x?.of, s])
  const m = x?.m,
    was = x?.s ?? s,
    /** 没采用什么对策时，才说「不做安排」这个数靠什么 */
    bareOn = !hasMoves(s) && matters(denseNow.value) ? denseNow.value : null,
    end = hm(planned(was))
  if (m && !m.wait && (m.base < FEW || !m.rows.length))
    return (
      <>
        <section class="moves">
          <h2>这一场不用大动</h2>
          {m.base < 20 ? (
            <p>{end} 散，几乎人人都赶得上末班地铁。想看人数从什么时候开始变多，拖动时间轴上的散场时刻。</p>
          ) : (
            <>
              <p>
                {end} 散，约 {about(m.base)} 人赶不上末班地铁，散在很多方向
                {m.base < FEW
                  ? '，凑不满几辆车。'
                  : `。早散、派车、给一条线延时都试算过，各做一样都少不到 ${LEAST} 人。`}
                不用派接驳车，也不用求地铁延时。
              </p>
              <p>
                散场前把这几个方向最晚几点走打上大屏，剩下的人帮他们约车就行。
                <button class="link" onClick={() => (tab.value = 'who')}>
                  看是哪几个方向
                </button>
              </p>
            </>
          )}
        </section>
        {children}
      </>
    )
  const line = m?.line,
    ask = m?.ask,
    wayOf = (x: typeof line) => (x ? model.extendName({ ...was, ...x.set }, x.name) : ''),
    way = wayOf(line),
    name = (id: Move['id']) => (id === 'line' ? `${way}延时 ${line!.minutes} 分钟` : nameOf(id, m)),
    who = (id: Move['id']) => (id === 'line' ? '要地铁公司答应' : '主办方自己能定'),
    note = (id: Move['id']) =>
      id === 'early'
        ? '提前开演要改票面，删返场要艺人点头'
        : id === 'bus'
          ? `包车约 ${wanOf(busesOf(m) * busFee(s))} 万元${eachBus()}`
          : `多开 ${line!.trains} 列车`,
    /** 48 组假设都换完了，才写八成情形。大数一律是采用以后标题会少的那个数 */
    sure = !!m && m.n >= 48 && m.rows.every((r) => r.cut),
    // 和首屏、方案文档同一组假设，剩得少的在前
    rows = m ? [...m.rows].sort((a, b) => a.left - b.left) : []
  /** 多送走一个人合多少钱 */
  const eachBus = () => {
    const r = m?.rows.find((x) => x.id === 'bus'),
      x = r && m && m.base - r.left >= 20 ? Math.round((busesOf(m) * busFee(s)) / (m.base - r.left)) : 0
    return x > 100 ? `，单做的话多送走一人要约 ${x} 元，先和打车补贴比价` : ''
  }
  const toggle = (r: Move) => {
    const on = isOn(r.id, scenario.peek(), line ?? null, r)
    if (r.id === 'early') set(endEarly(scenario.peek(), on ? 0 : EARLY))
    else if (r.id === 'bus') set({ buses: on ? 0 : busesOf(m) })
    else set(withLine(scenario.peek(), line!.name, on ? 0 : line!.minutes, r.set.oneWay?.[line!.name]))
  }
  /** 主办方自己能定的、管用的那几样 */
  const mine = m?.mine ?? [],
    /** 这一套换 48 组假设，几组压得到坐地铁的 5% */
    sure48 = readyOf(bareOf(s))?.own?.ok,
    done =
      mine.length > 0 &&
      mine.every((id) =>
        isOn(
          id,
          s,
          null,
          m!.rows.find((x) => x.id === id),
        ),
      ),
    say = m && askSay(m, wayOf(ask)),
    /** 两样都做了以后，地铁那条也加上了没有 */
    all = done && !!ask && s.extend[ask.name] === ask.minutes && s.oneWay?.[ask.name] === ask.set.oneWay?.[ask.name],
    longer = taken(s, { id: 'rush' }),
    rush = easyOfNow.value?.rows.find((r) => r.id === 'rush'),
    take = (what: 'both' | 'line' | 'off') => adopt(m!, what),
    v = shown.value,
    /** 已经按高德路况重排过：卡片写重排以后的人数 */
    redone = done && !all && !longer && replanned.value && v && same(v.scenario, s) ? v.totals.strandedAll : null,
    /** 三样都用了，延时又没多送几个人 */
    drop = m && !m.wait && v && same(v.scenario, s) ? dropSay(m, s, v.totals.strandedAll) : null
  return (
    <>
      {m && mine.length > 0 && (
        <section class="moves">
          <h2>自己能定的先做，再看用不用求地铁延末班</h2>
          {hasLevers(s) && s.buses > 0 && !small.value && checkNow.value && <CheckLine />}
          <ol class="plans">
            <li class={!hasLevers(s) ? 'is-on' : ''}>
              <b>不做安排</b>
              <span class="plans-n">
                约 <b>{about(m.base)}</b> 人赶不上
              </span>
              <Dots left={m.base} base={m.base} />
              <small>{end} 散，不花钱</small>
              {hasLevers(s) ? (
                <button class="quiet" onClick={() => (take('off'), set({ rushMore: undefined }))}>
                  退回
                </button>
              ) : (
                <i>现在这样</i>
              )}
            </li>
            {/* 自己配的一套，和下面推荐的几档都对不上：也摆一张，和它们比得着。下面有一张亮着，这张就不出，见 how.css */}
            {hasLevers(s) && !done && v && same(v.scenario, s) && (
              <li class="is-now">
                <b>
                  {[
                    sooner(s) > 0 && `早 ${sooner(s)} 分钟散`,
                    s.buses > 0 && `派 ${s.buses} 辆接驳车`,
                    Object.values(s.extend).some((x) => x > 0) && '地铁延时',
                  ]
                    .filter(Boolean)
                    .join('，') || '自己配的这一套'}
                </b>
                <span class="plans-n">
                  约 <b>{about(v.totals.strandedAll)}</b> 人赶不上，<em>少约 {less(v.totals.strandedAll, m.base)}</em>
                </span>
                <Dots left={v.totals.strandedAll} base={m.base} />
                <small>
                  {s.buses > 0
                    ? `包车约 ${wanOf(s.buses * busFee(s))} 万元${s.pickup ? '' : `，按车队能出 ${s.buses} 辆算`}`
                    : '不花包车钱'}
                </small>
                <i>现在这样</i>
              </li>
            )}
            <li class={done && !all && !longer ? 'is-on' : ''}>
              <b>{mineText(m)}</b>
              <span class="plans-n">
                约 <b>{about(redone ?? m.own)}</b> 人赶不上，<em>少约 {less(redone ?? m.own, m.base)}</em>
              </span>
              <Dots left={redone ?? m.own} base={m.base} />
              <small>
                {sure48 != null && `${sureWord(sure48)}：48 组假设 ${sure48} 组达标。`}
                主办方自己能定
                {mine.includes('bus') ? `，包车约 ${wanOf(busesOf(m) * busFee(s))} 万元` : '，不花包车钱'}
                {redone != null && `。按高德 ${hm(replanned.value!.at)} 的路况重排过，原来约 ${about(m.own)} 人`}
              </small>
              {done && !all && !longer ? (
                <i>已采用</i>
              ) : (
                <button class="primary" onClick={() => (take('both'), set({ rushMore: undefined }))}>
                  采用
                </button>
              )}
            </li>
            {mine.includes('early') && mine.includes('bus') && <Swap base={m.base} own={m.own} buses={busesOf(m)} />}
            {easyBusy.value && (
              <li class="is-wait">
                <b>再请地铁把加密多撑 {TEN} 分钟</b>
                <span class="plans-n">正在算</span>
                {/* 先按现在这套画着，算完了卡片不变高 */}
                <Dots left={m.own} base={m.base} />
                <small>要地铁公司点头，站外还有人排队时才有用</small>
                <i />
              </li>
            )}
            {rush && m.own - rush.own >= 50 && (
              <li class={done && longer ? 'is-on' : ''}>
                <b>再{easeName(rush)}</b>
                <span class="plans-n">
                  约 <b>{about(rush.own)}</b> 人赶不上，<em>再少约 {less(rush.own, m.own)}</em>
                </span>
                <Dots left={rush.own} base={m.base} />
                <small>要地铁公司点头，站外还有人排队时才有用</small>
                {done && longer ? (
                  <i>已采用</i>
                ) : (
                  <button class="quiet" onClick={() => (take('both'), set({ rushMore: TEN }))}>
                    采用
                  </button>
                )}
              </li>
            )}
            <Steady early={mine.includes('early') ? EARLY : 0} />
          </ol>
          <p class="dots-key">
            一格约 {dotOf(m.base)} 人。
            <i class="is-red" /> 还是赶不上 <i /> 这样安排能到家
            {sure48 != null && `。达标是压到约 ${about(targetOf(s, 0.05))} 人以内。`}
          </p>
          {m.bare != null && m.bare - m.own >= 50 && (
            <p class="note">前提是地铁散场时照惯例加密，要先说定：一列不加，还剩约 {about(m.bare)} 人。</p>
          )}
          <p class={`verdict${!m.wait && say!.go ? ` is-${say!.go}` : ''}`} aria-live="polite">
            {m.wait ? '再求地铁延末班还有没有用，等几条线试完就知道。' : `${say!.text}${say!.why}`}
          </p>
          {drop && (
            <p class="fall is-drop">
              {drop}
              <button class="primary" onClick={() => take('both')}>
                去掉延时
              </button>
            </p>
          )}
          {done && (
            <button class="primary" onClick={() => (tab.value = 'sheet')}>
              看协调会单
            </button>
          )}
          {ask && say!.go !== 'no' && !drop && (
            <button class="quiet" aria-pressed={all} onClick={() => take(all ? 'both' : 'line')}>
              {all ? '地铁延时也采用了，点这里去掉' : '连地铁延时一起采用'}
            </button>
          )}
        </section>
      )}
      {children}
      <section class="moves">
        <h2>
          {!m || m.wait || m.rows.length > 1
            ? mine.length
              ? '拆开看，单做哪一样更管用'
              : '先比一比，单做哪一样更管用'
            : '这一场，管用的只有一招'}
        </h2>
        <p>
          原定 {end} 散，{m ? <>约 {about(m.base)} 人赶不上</> : '正在算有多少人赶不上'}。只做一样，能少：
        </p>
        {m && m.rows.length > 0 && (
          <ol class="rows">
            {rows.map((r) => (
              <Row
                key={r.id}
                title={name(r.id)}
                note={
                  <>
                    <span class="moves-who">{who(r.id)}</span>
                    {note(r.id)}
                    {r.cut && sure && (
                      <span class="moves-oft">
                        换 48 组假设，八成少 {about(Math.max(0, r.cut.low))} 到 {about(r.cut.high)} 人，正中间{' '}
                        {about(Math.max(0, r.cut.mid))}
                      </span>
                    )}
                  </>
                }
                less={{ mid: m.base - r.left, ...(sure && { low: r.cut!.low, high: r.cut!.high }) }}
                left={r.left}
                base={m.base}
                on={isOn(r.id, s, line ?? null, r)}
                toggle={() => toggle(r)}
              />
            ))}
          </ol>
        )}
        {(!m || m.wait) && (
          <p class="wait" aria-live="polite">
            第三招是请地铁延时。正在把 28 条线逐条试一遍，找最管用的那条……
          </p>
        )}
        {m && !m.wait && m.rows.length < 3 && (
          <p class="note">
            {[
              !m.rows.some((r) => r.id === 'early') && (planned(was) - EARLY >= SOONEST ? nameOf('early', m) : ''),
              !m.rows.some((r) => r.id === 'bus') && nameOf('bus', m),
              !m.rows.some((r) => r.id === 'line') && '给一条线延时',
            ]
              .filter(Boolean)
              .join('、')}
            也试算过，少不到 {LEAST} 人，不列。
          </p>
        )}
      </section>
      {mine.includes('early') && sooner(s) > 0 && (
        <p class="note">
          现在按提前到 {hm(s.end)} 散来算，「不做安排」仍是原定的 {end}。
          <button class="link" onClick={() => set({ end: s.end })}>
            就定在 {hm(s.end)}，重新比
          </button>
        </p>
      )}
      <details class="more">
        <summary>这些数怎么来的</summary>
        <p class="note">
          每个数都是把安排放回去、整场重新仿真得到的，不是把各项效果相加。包车按每辆 {num(busFee(s))} 元
          {s.busYuan != null ? '，是你填的价' : '估'}。
        </p>
        {m && !m.wait && <p class="note">{rankSay(m, name)}</p>}
        {sure && (
          <p class="note">大数和首屏 {about(m!.base)} 人用同一组假设。换了假设，效果多半小一些，报预算照正中间估。</p>
        )}
        {bareOn && <p class="note">{denseSay(bareOn)}</p>}
        {m && mine.length > 0 && (
          <>
            {m.rows.some((r) => r.id !== 'line' && !mine.includes(r.id as 'early' | 'bus')) && (
              <p class="note">
                做了这一样，再{mine.includes('early') ? nameOf('bus', m) : nameOf('early', m)}也少不到 {LEAST}{' '}
                人，不用做。
              </p>
            )}
          </>
        )}
      </details>
    </>
  )
}
