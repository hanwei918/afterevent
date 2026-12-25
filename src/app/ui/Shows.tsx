/** 「我的场次」：上面填自己的一场，下面是存过的，每一场的几种安排并排比 */
import '../styles/shows.css'
import { useRef, useState } from 'preact/hooks'
import { readRows, type Pasted } from '../state/paste.ts'
import { batch } from '@preact/signals'
import { wanOf } from '../analysis/moves.ts'
import { caseOn } from '../analysis/cases.ts'
import { cnNumber } from '../../agent/local.ts'
import { NAME_MAX } from '../state/link.ts'
import { bestOf, firstText, overOf, sorted, tableOf, type By } from '../analysis/season.ts'
import { layout, WRITTEN } from '../analysis/ahead.ts'
import { asStep } from '../state/address.ts'
import { onDate } from '../state/event.ts'
import { moveTo } from '../state/move.ts'
import { page } from '../state/page.ts'
import { filledOf } from '../state/refill.ts'
import { hasMoves, planned, roomOf } from '../state/scenario.ts'
import {
  addRows,
  callIt,
  counting,
  drop,
  dropPlan,
  keep,
  keepWithPlan,
  keptNow,
  linkTo,
  planSay,
  refused,
  savedAs,
  shows,
  type Plan,
  type Show,
} from '../state/shows.ts'
import { about, clock, hm, packs, scenario, set, told } from '../state/store.ts'
import { dateText } from '../text/text.ts'
import { copyText } from './copy.ts'
import { Dots, dotOf } from './Dots.tsx'
import { landOn, TopLine } from './PageSwitch.tsx'

const TIMES = Array.from({ length: 41 }, (_, i) => 21 * 60 + i * 5)

/** 打开存着的一场。看图就落在场馆门口，看单子就翻到那一页 */
const go = (hash: string, seen: string) => {
  location.hash = [hash, seen].filter(Boolean).join('&')
}
const back = () => {
  page.value = 'show'
  landOn('show')
}

export function Shows() {
  const [by, setBy] = useState<By>('people'),
    many = shows.value.length > 2,
    // 还在一场一场算的时候按日期排，免得一行行跳来跳去
    xs = sorted(shows.value, many && !counting.value.size ? by : 'date'),
    most = Math.max(1, ...xs.map((x) => x.base.left ?? 0))
  return (
    <main class="mine">
      <header class="mine-head">
        <TopLine />
        <h1>我的场次</h1>
        <p>填好自己的一场，存下来。几种安排并排比，散场后填上实际的数，下一场接着用。</p>
      </header>
      <Now />
      <Paste />
      <section class="mine-list" aria-label="存过的场次">
        {many && <Season xs={xs} by={by} to={setBy} />}
        {xs.length ? xs.map((x) => <One key={x.id} x={x} many={many} most={most} />) : <Samples />}
      </section>
      <p class="mine-foot">
        {refused.value
          ? '这个浏览器不让网页存东西，关掉就没了。请用「复制链接」留一份。'
          : '只存在这台电脑的这个浏览器里，不上传，也不用注册。换电脑、发同事，用「复制链接」。'}
        人数都是仿真估算。
      </p>
    </main>
  )
}

/** 三场以上：先说先谈哪一场，再给两种排法、一张能贴回表格的表 */
function Season({ xs, by, to }: { xs: Show[]; by: By; to: (x: By) => void }) {
  const [copied, setCopied] = useState(false),
    left = counting.value.size
  return (
    <header class="season">
      <h2 aria-live="polite">
        {left
          ? `正在一场一场算，还剩 ${left} 场`
          : (firstText(xs).match(/[^，：]+[，：]?/g) ?? []).map((x) => <span class="bit">{x}</span>)}
      </h2>
      <div>
        <div class="season-by" role="group" aria-label="怎么排">
          {(
            [
              ['people', '按人数'],
              ['date', '按日期'],
            ] as const
          ).map(([k, n]) => (
            <button key={k} type="button" aria-pressed={by === k} onClick={() => to(k)}>
              {n}
            </button>
          ))}
        </div>
        <button
          type="button"
          class="quiet"
          disabled={left > 0}
          onClick={() => {
            void copyText(tableOf(xs))
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          }}
        >
          {copied ? '已复制' : '复制成表格'}
        </button>
      </div>
    </header>
  )
}

/** 眼前这一场：五格填完就是一场新的 */
function Now() {
  const s = scenario.value,
    all = packs.value!.venues,
    v = all.find((x) => x.id === s.venue)!,
    t = told.value,
    [people, setPeople] = useState<string | null>(null),
    had = savedAs.value,
    end = planned(s),
    times = TIMES.includes(end) ? TIMES : [...TIMES, end].sort((a, b) => a - b)
  const commit = () => {
    const n = people == null ? null : cnNumber(people.replace(/[,，人\s]/g, '').replace(/[wW]$/, '万'))
    setPeople(null)
    if (n != null && Number.isFinite(n)) set({ attendance: Math.min(roomOf(v), Math.max(500, Math.round(n))) })
  }
  return (
    <section class="mine-now" aria-label="填一场">
      <div class="mine-form">
        <label class="is-name">
          <span>叫什么</span>
          <input
            value={s.name ?? ''}
            maxLength={NAME_MAX}
            placeholder="比如 某某巡演北京首场"
            onChange={(e) => {
              callIt(e.currentTarget.value)
              e.currentTarget.value = scenario.peek().name ?? ''
              if (savedAs.peek()) keep()
            }}
          />
        </label>
        <label class="is-day">
          <span>哪一天</span>
          {/* 浏览器自己的日期框跟着系统语言走。字由我们写，框盖在上面只管点 */}
          <b>{s.date ? `${s.date.slice(0, 4)} 年 ${dateText(s.date).split(' 周')[0]}` : '选日期'}</b>
          <input
            type="date"
            value={s.date ?? ''}
            onChange={(e) => set(onDate(scenario.peek(), e.currentTarget.value || undefined))}
          />
        </label>
        <label>
          <span>在哪办</span>
          <select
            value={s.venue}
            onChange={(e) => {
              const { name } = scenario.peek()
              batch(() => {
                moveTo(e.currentTarget.value)
                set({ name })
              })
            }}
          >
            {all
              .filter((x) => !x.auto || x === v)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          <span>多少人</span>
          <input
            class="is-num"
            inputMode="numeric"
            value={people ?? s.attendance.toLocaleString('zh-CN')}
            onFocus={(e) => {
              setPeople(String(s.attendance))
              const box = e.currentTarget
              requestAnimationFrame(() => box.select())
            }}
            onInput={(e) => setPeople(e.currentTarget.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && !e.isComposing && e.currentTarget.blur()}
          />
        </label>
        <label>
          <span>几点散</span>
          <select
            class="is-num"
            value={String(end)}
            onChange={(e) => {
              const x = Number(e.currentTarget.value)
              batch(() => {
                set({ end: x })
                clock.value = x
              })
            }}
          >
            {times.map((x) => (
              <option key={x} value={String(x)}>
                {hm(x)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div class="mine-sum">
        <p aria-live="polite">
          {t ? (
            <>
              <b>约 {about(t.before)} 人</b>赶不上回家的地铁
              {hasMoves(s) && (
                <span>
                  {planSay(s)}，剩约 {about(t.now)} 人
                </span>
              )}
            </>
          ) : (
            '正在算……'
          )}
        </p>
        <button class="primary" disabled={!t || keptNow.value} onClick={() => keepWithPlan()}>
          {keptNow.value ? '已存' : had ? (hasMoves(s) ? '把这种安排加进去比' : '更新这一场') : '存下这一场'}
        </button>
        <button class="quiet" onClick={back}>
          看这一晚
        </button>
      </div>
    </section>
  )
}

/** 一场都没存时，先摆三场示例：开演前写下的那三场预测 */
function Samples() {
  const { day, shows: xs } = layout(WRITTEN),
    most = Math.max(...xs.map((x) => x.looks[0].left))
  return (
    <article class="show is-sample">
      <header>
        <h2>还没有存过，先看三场示例</h2>
        <p>都是近期的真实场次。人数和散场时刻是假设，{day}算的。</p>
      </header>
      <ol class="show-plans">
        {xs.map((x) => (
          <li key={x.id}>
            <h3>
              {x.name}，{dateText(x.date)}
            </h3>
            <p class="show-n">
              约 <b>{about(x.looks[0].left)}</b> 人赶不上
            </p>
            <Dots left={x.looks[0].left} base={most} />
            <p class="show-s">
              按 {x.given.attendance!.toLocaleString('zh-CN')} 人、{hm(x.looks[0].end)} 散
            </p>
            <div>
              <button
                class="quiet"
                onClick={() =>
                  asStep(() => {
                    moveTo(x.given.venue, x.given)
                    page.value = 'show'
                  })
                }
              >
                打开
              </button>
            </div>
          </li>
        ))}
      </ol>
      <p class="dots-key">
        一格约 {dotOf(most)} 人。
        <i class="is-red" /> 赶不上末班地铁的
      </p>
    </article>
  )
}

/** 一整月的排期从表格里贴进来 */
function Paste() {
  const [text, setText] = useState(''),
    [bad, setBad] = useState<Pasted['bad']>([]),
    [said, setSaid] = useState(''),
    box = useRef<HTMLDetailsElement>(null),
    left = counting.value.size
  const go = () => {
    const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10),
      got = readRows(text, packs.value!, today)
    setBad(got.bad)
    // 一模一样的几行只算一场
    const n = new Set(got.rows.map((x) => JSON.stringify(x.s))).size,
      twice = got.rows.length - n
    setSaid(
      !n
        ? '一场也没认出来'
        : `认出 ${n} 场，已经排在下面${twice ? `；另有 ${twice} 行重复` : ''}${got.bad.length ? `，还有 ${got.bad.length} 行要改` : ''}`,
    )
    // 没认出来的留在框里，改好了再点一次
    setText(got.bad.map((x) => x.line).join('\n'))
    if (got.rows.length && !got.bad.length) box.current!.open = false
    void addRows(got.rows)
  }
  return (
    <details class="mine-paste" ref={box}>
      <summary>
        一次贴一整月的排期
        <span aria-live="polite">{left ? `正在算，还剩 ${left} 场` : said}</span>
      </summary>
      <p>
        从 Excel
        里把几列一起复制过来，一行一场：日期、场馆、人数、几点散、叫什么。先后不论，表头一起复制更准。缺的先按平常的算，会写明。
      </p>
      <textarea
        aria-label="排期，一行一场"
        rows={bad.length ? Math.min(6, bad.length + 1) : 6}
        value={text}
        placeholder={
          '2027-05-15　鸟巢　6万　22:00　某某巡演北京首场\n2027-05-16　鸟巢　6万　22:15　某某巡演北京次场\n5月22日　工体　5.5万　22:00　联赛第十二轮'
        }
        onInput={(e) => setText(e.currentTarget.value)}
      />
      {bad.length > 0 && (
        <ul role="alert">
          {bad.map((x, i) => (
            <li key={i}>
              「{x.line}」{x.why}
            </li>
          ))}
        </ul>
      )}
      <button class="primary" disabled={!text.trim() || left > 0} onClick={go}>
        排进来
      </button>
    </details>
  )
}

function One({ x, many, most }: { x: Show; many: boolean; most: number }) {
  const [copied, setCopied] = useState(false),
    [sure, setSure] = useState(false),
    filled = filledOf({ venue: x.venueId, date: x.date, service: x.service, attendance: x.people }),
    last = x.plans[x.plans.length - 1] ?? x.base,
    busy = counting.value.has(x.id),
    [open, setOpen] = useState(false),
    wide = !many || open,
    best = bestOf(x),
    over = many && overOf(x),
    past = x.date ? caseOn({ date: x.date, venue: x.venueId }) : undefined
  return (
    <article class={wide ? 'show' : 'show is-row'}>
      <header>
        <h2>
          {x.name ?? past?.name ?? `${x.venue} ${hm(x.end)} 散`}
          {over && <em title="能做的都做了，赶不上的还超过坐地铁的 5%">要再早散</em>}
        </h2>
        {many && (
          <button class="show-sum" aria-expanded={open} onClick={() => setOpen(!open)}>
            {x.base.left == null ? (
              <span>{busy ? '正在算……' : '打开再算'}</span>
            ) : (
              <>
                <span>
                  约 <b class="is-red">{about(x.base.left)}</b> 人赶不上
                </span>
                <span>
                  {best?.left != null ? (
                    <>
                      能降到 <b>{about(best.left)}</b>
                    </>
                  ) : busy ? (
                    '正在配安排'
                  ) : (
                    '还没配安排'
                  )}
                </span>
              </>
            )}
            <i aria-hidden="true" />
            {x.base.left != null && (
              <u aria-hidden="true">
                <s style={{ width: `${(x.base.left / most) * 100}%` }} />
                <s class="is-red" style={{ width: `${((best?.left ?? x.base.left) / most) * 100}%` }} />
              </u>
            )}
          </button>
        )}
        <p>
          {x.date ? dateText(x.date) : x.service === 'weekend' ? '周末，日期待定' : '工作日，日期待定'}，{x.venue}，
          {x.people.toLocaleString('zh-CN')} 人，{hm(x.end)} 散{x.notes && <small>{x.notes.join('；')}</small>}
        </p>
        <div class="show-do">
          <button class="link" onClick={() => go(last.hash, 'tab=sheet')}>
            协调会单
          </button>
          {wide && (
            <>
              <button class="link" onClick={() => go(last.hash, 'tab=sheet')} title="在协调会单那一页的最下面">
                {filled ? `已回填 ${filled} 格` : '散场后回填'}
              </button>
              <button
                class="link"
                onClick={() => {
                  void copyText(linkTo(last.hash))
                  setCopied(true)
                  setTimeout(() => setCopied(false), 2000)
                }}
              >
                {copied ? '已复制' : '复制链接'}
              </button>
              <button class="link" onBlur={() => setSure(false)} onClick={() => (sure ? drop(x.id) : setSure(true))}>
                {sure ? '再点一下就删' : '删除'}
              </button>
            </>
          )}
        </div>
      </header>
      {wide && (
        <ol class="show-plans">
          <Col p={x.base} x={x} />
          {x.plans.map((p) => (
            <Col key={p.hash} p={p} x={x} />
          ))}
          {!x.plans.length && (
            <li class="is-add">
              <p>还没有配安排。打开这一场，在「怎么办」里采用一种，再存一次，就在这里并排比。</p>
              <button class="quiet" onClick={() => go(x.base.hash, 'tab=how&look=gate')}>
                去配安排
              </button>
            </li>
          )}
        </ol>
      )}
      {wide && x.base.left != null && x.base.left >= 1 && (
        <p class="dots-key">
          一格约 {dotOf(x.base.left)} 人。
          <i class="is-red" /> 还是赶不上 <i /> 这样安排能到家
        </p>
      )}
    </article>
  )
}

function Col({ p, x }: { p: Plan; x: Show }) {
  const bare = p === x.base,
    was = x.base.left
  return (
    <li>
      <h3>{p.say}</h3>
      {p.left == null ? (
        <p class="show-n">{counting.value.has(x.id) ? '正在算……' : '打开再算'}</p>
      ) : (
        <>
          <p class="show-n">
            约 <b>{about(p.left)}</b> 人赶不上
          </p>
          <Dots left={p.left} base={Math.max(was ?? p.left, 1)} />
        </>
      )}
      <p class="show-s">
        {bare ? `${hm(x.end)} 散，不花钱` : p.yuan > 0 ? `包车约 ${wanOf(p.yuan)} 万元` : '不花包车钱'}
      </p>
      <div>
        <button class="quiet" onClick={() => go(p.hash, 'look=gate')}>
          打开
        </button>
        {!bare && (
          <button class="link" onClick={() => dropPlan(x.id, p.hash)}>
            去掉
          </button>
        )}
      </div>
    </li>
  )
}
