import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import {
  about,
  bare,
  clock,
  curveNow,
  denseNow,
  facing,
  hasLevers,
  hm,
  nextTen,
  nextTwenty,
  packs,
  same,
  scenario,
  set,
  shown,
  told,
  type Told,
  valueAt,
  tab,
} from '../state/store.ts'
import { matters } from '../analysis/dense.ts'
import { DEFAULTS, planned, roomOf, sooner, type Notice, type Service, type Venue } from '../state/scenario.ts'
import { dearest, encore } from '../analysis/encore.ts'
import { cnNumber } from '../../agent/local.ts'
import { DOUBTS } from '../analysis/doubt.ts'
import { cut, dateText, gap, lineText, RAIN, tenShort, tenText, whyText, worse } from '../text/text.ts'
import { onDate, serviceOf } from '../state/event.ts'
import { open, small } from '../state/layout.ts'
import { canKeep, dropCarried, keepCrowd, kept, moveTo, tooMany, type Carried } from '../state/move.ts'
import { canQuery } from '../../amap/config.ts'
import { config } from '../live/amap.ts'
import { fieldSay } from '../live/field.ts'
import { autoNote, shortName } from '../state/spot.ts'
import { Finder } from './Finder.tsx'
import { loose } from '../state/seen.ts'
import { Leads } from './Leads.tsx'
import { Why } from './Why.tsx'
import { ByWalk, LiveLine } from './LiveLine.tsx'
import { SongsHead, SongsRow } from './Songs.tsx'
import { liveAt, songsOn } from '../state/home.ts'
import { caption, overview, playing } from '../state/playback.ts'
import { look } from './Gate.tsx'
import { touring } from '../state/layout.ts'
import { placeText } from '../text/text.ts'
import { fallen, finale } from '../state/finale.ts'
import { atCrest, tourText } from './Timeline.tsx'
import { landOn, TopLine } from './PageSwitch.tsx'
import { keptNow, keepWithPlan } from '../state/shows.ts'
import { page } from '../state/page.ts'
import { dryNow } from '../state/rain.ts'

const TIMES = Array.from({ length: 41 }, (_, i) => 21 * 60 + i * 5)
/** 同一场馆改数字，这么久还没算完，才把旧数换成「正在算」；再短就是闪一下 */
const PATIENCE = 400
/** 场馆下拉的最后一项 */
const ELSEWHERE = '+'
/** 带过来的几项叫什么 */
const nameOf = (k: Carried): string =>
  k === 'attendance' ? '观众人数' : k === 'end' ? '散场时刻' : DOUBTS.find((d) => d.key === k)!.name

const sum = (a: ArrayLike<number>) => Array.prototype.reduce.call(a, (n: any, x: any) => n + x, 0) as number
/** 从下往上收，收到底边不碰时间轴为止 */
function trim(el: HTMLElement) {
  const xs = [...el.querySelectorAll<HTMLElement>('.lead-go, .live-line:not(.asked, .versus)')]
  for (const x of xs) x.style.visibility = ''
  const box = el.closest('.night'),
    tl = box?.parentElement?.querySelector('.tl')
  // 手机上标题太高，会把「播放这一夜」挤到页签底下：先收次要的几行，地图至少留 150
  const spare = ['.head-song', '.live-line:not(.check, .asked, .versus)', '.head-why'].map((q) =>
    el.querySelector<HTMLElement>(`:scope > ${q}`),
  )
  for (const x of spare) if (x) x.style.display = ''
  if (small.peek()) {
    for (const x of spare) if (x && el.offsetHeight > innerHeight - 365) x.style.display = 'none'
    return
  }
  if (!tl) return
  // 接了高德，左下角是它的标志，去处那一排停在标志上面；近景里那一行有自己的位置
  const line = tl.getBoundingClientRect().top - 6,
    mark = document.querySelector('.map-amap') ? 38 : 0
  for (const x of xs)
    if (x.getBoundingClientRect().bottom > line - (x.classList.contains('lead-go') ? mark : 0))
      x.style.visibility = 'hidden'
}
export function Headline() {
  const s = facing.value,
    now = told.value
  const venues = packs.value!.venues
  const v = venues.find((x) => x.id === s.venue)!
  // 前后两个数要都算到当前设定，才一起换上，不拿新旧两个数拼句子
  const last = useRef<Told | null>(null),
    [late, setLate] = useState(false),
    /** 正在换场馆，还是换住的那一站 */
    [find, setFind] = useState<'venue' | 'home' | false>(false),
    head = useRef<HTMLElement>(null),
    /** 标题平时多高：按着看原来那一场时照旧占着，底下的地图和按钮不跟着跳 */
    title = useRef<HTMLHeadingElement>(null),
    high = useRef(0)
  const live = canQuery(config.value) && !small.value
  const days = s.date
    ? (['weekday', 'weekend'] as const).map(
        (k) =>
          [
            `${s.date}|${k}`,
            `${dateText(s.date!)}，按${k === 'weekend' ? '周末' : '工作日'}时刻表`,
            k === serviceOf(s.date!)
              ? dateText(s.date!)
              : `${dateText(s.date!)}，按${k === 'weekend' ? '周末' : '工作日'}时刻表`,
          ] as Opt,
      )
    : []
  if (now) last.current = now
  // 连着改人数时，旧数先留一小会儿，免得一闪一闪；换了场馆或时刻表，那是另一场的数，一刻也不留
  const ok = !!now
  useEffect(() => {
    if (ok) {
      setLate(false)
      return
    }
    const timer = setTimeout(() => setLate(true), PATIENCE)
    return () => clearTimeout(timer)
  }, [ok])
  const was = last.current,
    moved = !ok && !!was && was.s.venue !== s.venue,
    alike = !!was && !moved && was.s.service === s.service && same(was.s.date, s.date),
    t = now ?? (!late && alike ? was : null),
    /** 按着看原来那一场时，下面两行小字先藏起来，位置留着 */
    calm = bare.value,
    ten = ok ? nextTen.value : null,
    /** 下雨比不下雨多几个人 */
    wet = ok && now && same(dryNow.value?.of, s) ? now.now - dryNow.value!.dry : 0,
    d = ok ? denseNow.value : null,
    /** 看站口对照时拨到「不照千舆」 */
    plain = loose.value ? d?.loose : null,
    /** 再晚 10 分钟、加密不跟着往后撑，多几个人 */
    held = d && matters(d) ? gap(d.now, d.hold) : null,
    c = ok ? curveNow.value : null,
    /** 返场哪一首最贵。已经配了对策、正在加唱的不说 */
    sung = c && !hasLevers(s) && !encore.value ? dearest(s.end, (t) => valueAt(c, t)) : null
  /** 为什么赶不上：出来就没车的，和排队排没的。做了安排、正在返场那几屏不说 */
  const v0 = ok && !calm && !hasLevers(s) && !songsOn.value ? shown.value : null,
    why = v0 && same(v0.scenario, s) ? whyText(v0.totals.strandedAll, sum(v0.tooLate)) : null
  // 浏览器标签写这一场的结论：开着几场对着看，认得出哪个是哪个
  const said =
    ok && now && !calm
      ? `${shortName(v.name)} ${hm(s.end)} 散，${now.now < 20 ? '几乎没有人' : `约 ${about(now.now)} 人`}赶不上末班地铁`
      : ''
  useEffect(() => {
    if (said) document.title = `${said}｜胡不归`
  }, [said])
  useEffect(() => {
    if (!calm) high.current = title.current!.offsetHeight
  })
  // 手机上地图的高按标题占了多少来算，「播放这一夜」总露在页签上面
  useEffect(() => {
    const el = head.current!,
      see = new ResizeObserver(() => el.parentElement!.style.setProperty('--head-h', `${el.offsetHeight}px`))
    see.observe(el)
    return () => see.disconnect()
  }, [])
  // 矮屏上左边这一栏放不下时，最后几行整行收起，不切掉半行
  useLayoutEffect(() => {
    trim(head.current!)
  })
  useEffect(() => {
    const again = () => trim(head.current!),
      see = new ResizeObserver(again),
      night = head.current!.closest('.night')!
    see.observe(night)
    see.observe(head.current!)
    // 时间轴展开、收起，留给左边的高也跟着变
    const tl = night.parentElement!.querySelector('.tl')
    if (tl) see.observe(tl)
    return () => see.disconnect()
  }, [])
  const keyed = useRef(false)
  // 用键盘的，收起后焦点回到场馆那一格；用手指和鼠标的，不留一圈框
  const close = () => {
    setFind(false)
    if (keyed.current)
      requestAnimationFrame(() =>
        [...(head.current?.querySelectorAll<HTMLElement>('select[aria-label=场馆], .pick-go') ?? [])]
          .find((x) => x.offsetParent)
          ?.focus({ preventScroll: true }),
      )
  }
  // 点到别处，就当不换了
  useEffect(() => {
    if (!find) return
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('.head-find')) setFind(false)
    }
    addEventListener('pointerdown', away, true)
    return () => removeEventListener('pointerdown', away, true)
  }, [find])
  return (
    <header
      class={`head${ok ? '' : ' is-busy'}${find ? ' is-finding' : ''}${moved ? ' is-moved' : ''}${songsOn.value ? ' is-songs' : ''}${calm ? ' is-bare' : ''}${small.value && !overview.value ? ` is-now${playing.value || hasLevers(scenario.value) ? '' : ' is-rest'}` : ''}${hasLevers(scenario.value) ? '' : ' has-leads'}`}
      ref={head}
    >
      <TopLine />
      <p class={`head-set${shortName(v.name).length > 4 ? ' is-long' : ''}`}>
        <Pick
          label="哪一天"
          value={s.date ? `${s.date}|${s.service}` : s.service}
          onChange={(x) => {
            const [d, k] = x.split('|')
            set(k ? onDate(s, d, k as Service) : onDate(s, undefined, x as Service))
          }}
          options={[...days, ['weekend', '周末'], ['weekday', '工作日']]}
        />
        <Pick
          label="场馆"
          value={s.venue}
          onChange={(id) => {
            if (id === ELSEWHERE) setFind('venue')
            else moveTo(id)
          }}
          options={[
            ...venues.filter((x) => !x.auto || x === v).map((x): Opt => [x.id, x.name, shortName(x.name)]),
            [ELSEWHERE, '换个地方办……'],
          ]}
          go={() => setFind('venue')}
        />
        <span class="head-has">有</span>
        <span class="head-n">
          <People value={s.attendance} venue={v} />
          <span>人，</span>
        </span>
        <span class="head-n">
          <Pick
            label="散场时刻"
            value={String(s.end)}
            onChange={(x) => {
              set({ end: Number(x) })
              clock.value = Number(x)
            }}
            options={(TIMES.includes(s.end) ? TIMES : [...TIMES, s.end].sort((x, y) => x - y)).map((x) => [
              String(x),
              hm(x),
            ])}
          />
          <span>散场</span>
          <Pick
            label="下不下雨"
            value={s.pace === RAIN ? 'rain' : 'dry'}
            onChange={(x) => set({ pace: x === 'rain' ? RAIN : DEFAULTS.pace })}
            options={[
              ['dry', '不下雨'],
              ['rain', '下雨'],
            ]}
          />
        </span>
        {!!s.closed?.length && (
          <button type="button" class="head-shut" title="恢复开站" onClick={() => set({ closed: undefined })}>
            {s.closed.length > 1 ? `${placeText(s.closed[0])}等 ${s.closed.length} 站` : `${placeText(s.closed[0])}站`}
            封站 <i>×</i>
          </button>
        )}
        {sooner(s) > 0 && <span class="head-orig">（原定 {hm(planned(s))}）</span>}
        <span class={`head-acts${s.notice?.length ? ' is-told' : ''}`}>
          <button type="button" class="head-other" onClick={() => setFind('venue')}>
            换个地方办
          </button>
          {/* 接了高德，一按就能看它现场量路、重算；看完一按就回来 */}
          {live && ((s.venue === 'birdnest' && !hasLevers(s)) || s.venue === 'shougang') && (
            <button
              type="button"
              class="head-other head-try"
              title="没核对过步行距离的场馆，接了高德就当场量路、重算"
              onClick={() => moveTo(s.venue === 'birdnest' ? 'shougang' : 'birdnest')}
            >
              {s.venue === 'birdnest' ? '去首钢园试试' : '回到鸟巢'}
            </button>
          )}
          {/* 散得晚、去处远的一场：当场查的路况最可能改掉排好的班次。有几班接不上，查出来才写 */}
          {live && s.venue === 'birdnest' && !hasLevers(s) && (
            <button
              type="button"
              class="head-other head-try"
              title="工体 6 万人，原定 22:30 散，早 10 分钟、派 30 辆车：请高德按此刻路况核一遍"
              onClick={() => {
                if (moveTo('gongti', { attendance: 60000, end: 22 * 60 + 20, orig: 22 * 60 + 30, buses: 30 })) {
                  open.value = true
                  tab.value = 'how'
                  // 哪几条线接不上，要在全城图上才看得见
                  look(false)
                }
              }}
            >
              工体 22:30 散，车接得上吗
            </button>
          )}
          {live && s.venue === 'gongti' && s.buses > 0 && (
            <button type="button" class="head-other head-try" onClick={() => moveTo('birdnest')}>
              回到鸟巢
            </button>
          )}
          <button
            type="button"
            class="head-other head-save"
            onClick={() => {
              keepWithPlan()
              page.value = 'mine'
              landOn('mine')
            }}
          >
            {keptNow.value ? '已存' : '存这一场'}
          </button>
        </span>
      </p>
      {find && (
        <div
          class="head-find"
          onKeyDownCapture={() => (keyed.current = true)}
          onPointerDownCapture={() => (keyed.current = false)}
          // 按 Tab 走开了，也当不换了
          onFocusOut={(e) => {
            const to = e.relatedTarget as Node | null
            if (to && !e.currentTarget.contains(to)) setFind(false)
          }}
        >
          {find === 'home' ? (
            <Finder
              key="home"
              dark
              focus
              only="station"
              label="观众住哪一站"
              hint="搜地铁站，比如天通苑"
              onClose={close}
              onPick={(h) => {
                liveAt(packs.value!.networks.weekend.stations[h.station!].n)
                close()
              }}
            />
          ) : (
            <Finder
              dark
              focus
              label="换个地方办"
              hint="搜场馆、地名或地铁站"
              onClose={close}
              onPick={(h) => {
                if (h.id !== s.venue) moveTo(h.id)
                close()
              }}
            />
          )}
        </div>
      )}
      <h1
        class={`head-answer${t ? '' : ' is-wait'}`}
        aria-live={fallen.value < 1 ? 'off' : 'polite'}
        ref={title}
        style={{ minHeight: calm ? `${high.current}px` : '' }}
      >
        {t && plain != null ? (
          <>
            <span class="bit">演示，不照千舆：</span>
            <span class="bit">
              只算得出约 <b class="big">{about(plain)}</b> 人
            </span>
          </>
        ) : t ? (
          <Answer t={t} />
        ) : (
          '正在算，约 10 秒'
        )}
      </h1>
      {small.value && !overview.value && !songsOn.value && <NowBig />}
      {why && plain == null && (
        <p class="head-why">
          {/* 场馆来了多少人、其中多少人坐地铁，是两个数：先把分母说清 */}
          {!small.value && t && !hasLevers(s) && `坐地铁的约 ${about(shown.value!.totals.demand)} 人里，`}
          {why}
        </p>
      )}
      <p class={`head-ten${sung || finale.value === 'home' ? ' is-off' : ''}`}>
        {sung
          ? null
          : wet >= 50
            ? `比不下雨多约 ${about(wet)} 人：走得慢，按每分钟 ${RAIN} 米算`
            : !ok || ten === undefined
              ? ' '
              : ten == null
                ? ' '
                : small.value
                  ? tenShort(ten, s.buses > 0, nextTwenty.value, held)
                  : cut(tenText(ten, s.buses > 0, nextTwenty.value, held)).map((x) => <span class="bit">{x}</span>)}
      </p>
      <p class="head-song">{!songsOn.value && <SongsRow find={() => setFind('home')} />}</p>
      <p class="head-band">{t && plain == null ? <Why t={t} ok={ok} /> : ' '}</p>
      {v.auto && (
        <p class="head-auto">
          {(!calm && fieldSay(ok && now && !hasLevers(s) ? now.now : null, about)) || autoNote(v.name)}
        </p>
      )}
      {(kept.value.length > 0 || tooMany.value != null) && (
        <p class="head-auto is-kept">
          {tooMany.value != null && (
            <span>
              {canKeep.value
                ? '人数换成了这里平时的'
                : `${v.name}坐不下 ${tooMany.value.toLocaleString('zh-CN')} 人，先按这里平时的人数算`}
            </span>
          )}
          {canKeep.value && (
            <button type="button" onClick={keepCrowd}>
              仍按 {tooMany.value!.toLocaleString('zh-CN')} 人算
            </button>
          )}
          {kept.value.length > 0 && (
            <span>
              沿用你改过的：{kept.value.slice(0, 2).map(nameOf).join('、')}
              {kept.value.length > 2 && `等 ${kept.value.length} 项`}
            </span>
          )}
          {kept.value.length > 0 && (
            <button type="button" onClick={dropCarried}>
              换成这里平时的
            </button>
          )}
        </p>
      )}
      {!songsOn.value && <Leads />}
      <ByWalk />
      <LiveLine short />
      {songsOn.value && <SongsHead find={() => setFind('home')} />}
    </header>
  )
}

/** 手机上时间轴在屏幕外头：播放时几点了、发生了什么，写在标题底下，小字先让开 */
function NowBig() {
  const v = shown.value
  return (
    <p class="head-now">
      <time>{hm(clock.value)}</time>
      <span>{v && (touring.value || atCrest(v)) ? tourText(v) : caption.value}</span>
    </p>
  )
}

/** 「地铁延到 01:00」；各线钟点不一样的，一条条写清 */
function until(ns: Notice[]): string {
  const by = new Map<number, string[]>()
  for (const n of ns) {
    const l = lineText(n.line),
      had = by.get(n.until) ?? []
    if (!had.includes(l)) by.set(n.until, [...had, l])
  }
  // 几条线延到同一个钟点，不用一条条念，线名在「依据」里
  if (by.size === 1) return `地铁延到 ${hm([...by.keys()][0])}`
  return [...by].map(([t, ls]) => `${ls.join('、')}延到 ${hm(t)}`).join('，')
}

function Answer({ t }: { t: Told }) {
  const { before, demand, lev, s } = t,
    // 「让他们回家」点下去，数跟着红点一起落
    now = lev ? t.before + (t.now - t.before) * fallen.value : t.now
  if (now < 0.5) return <>所有人都赶得上地铁</>
  if (lev && worse(before, now))
    return (
      <>
        这套对策反而更差，赶不上的人从 {about(before)} 变成 {about(now)}
      </>
    )
  if (lev && before - t.now < Math.max(10, before * 0.02)) return <>这套对策几乎没有用，仍约 {about(now)} 人赶不上</>
  if (lev)
    return (
      <>
        赶不上地铁的人，从 <s>{about(before)}</s> 降到 <b class="big">{about(now)}</b>
      </>
    )
  if (now < 50) return <>几乎都赶得上，约 {about(now)} 人除外</>
  if (now > demand * 0.995) return <>地铁已经收车，约 {about(now)} 人都要另想办法</>
  // 过半没车时，先说谁还走得了
  if (now > demand * 0.5 && s.notice?.length)
    return (
      <>
        <span class="bit">延时以后，</span>
        <span class="bit">
          仍有约 <b class="big">{about(now)}</b> 人没地铁到家
        </span>
        <small class="head-until">
          {until(s.notice)}，约 {about(demand - now)} 人能坐地铁到家
        </small>
      </>
    )
  return (
    <>
      约 <b class="big">{about(now)}</b> 人赶不上回家的地铁
    </>
  )
}

/** 选项：值、下拉里的写法、选中后句子里的写法（不写就一样） */
type Opt = [string, string, string?]
function Pick({
  value,
  options,
  onChange,
  label,
  go,
}: {
  value: string
  options: Opt[]
  onChange: (v: string) => void
  label: string
  /** 手机上不弹系统的下拉，点一下做这件事：场馆那一格直接打开搜索，五个场馆排在最前面 */
  go?: () => void
}) {
  const now = options.flatMap(([k, a, b]) => (k === value ? [b ?? a] : []))[0]
  return (
    <span class={go ? 'pick has-go' : 'pick'}>
      <span aria-hidden="true">{now}</span>
      {go && <button type="button" class="pick-go" aria-label={`${label}：${now}，点开换个地方办`} onClick={go} />}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.currentTarget.value)}>
        {options.map(([k, t]) => (
          <option key={k} value={k}>
            {t}
          </option>
        ))}
      </select>
    </span>
  )
}

/** 人数：认「5万」「五万五」「5w」「50,000」。太小或太大时按边界算，并说出来 */
function People({ value, venue }: { value: number; venue: Venue }) {
  // 正在打的字和旁边那句提示都记着是给哪个场馆的：换走了就作废，不带到下一处
  const [typing, setTyping] = useState<{ at: string; text: string } | null>(null),
    [note, setNote] = useState<{ at: string; n: number; text: string } | null>(null),
    draft = typing?.at === venue.id ? typing.text : null,
    say = note?.at === venue.id && note.n === value ? note.text : ''
  const lo = 500,
    hi = roomOf(venue)
  const commit = () => {
    setTyping(null)
    if (draft == null || draft === String(value)) return
    const half = draft
        .replace(/[０-９．，]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[人名位\s]/g, '')
        .replace(/(\d)[wWｗＷ]$/, '$1万')
        .replace(/(\d)[kKｋＫ]$/, '$1千'),
      n = half ? cnNumber(half) : null
    if (n == null || !Number.isFinite(n)) {
      if (half) setNote({ at: venue.id, n: value, text: '没认出这个数，仍按原来的算' })
      return
    }
    const x = Math.min(hi, Math.max(lo, Math.round(n)))
    setNote(
      x === Math.round(n)
        ? null
        : {
            at: venue.id,
            n: x,
            text: x === hi ? `${venue.name}最多按 ${hi.toLocaleString('zh-CN')} 人算` : `最少按 ${lo} 人算`,
          },
    )
    set({ attendance: x })
  }
  return (
    <>
      <input
        class="pick pick-num"
        aria-label="观众人数"
        inputMode="text"
        autocomplete="off"
        value={draft ?? value.toLocaleString('zh-CN')}
        size={6}
        onFocus={(e) => {
          const box = e.currentTarget
          setTyping({ at: venue.id, text: String(value) })
          setNote(null)
          // select() 会把焦点抢回来，已经走开的就不选了
          requestAnimationFrame(() => document.activeElement === box && box.select())
        }}
        onInput={(e) => setTyping({ at: venue.id, text: e.currentTarget.value })}
        onBlur={commit}
        onKeyDown={(e) => {
          // 拼音还没选定时，回车归输入法
          if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.currentTarget.blur()
        }}
      />
      {say && (
        <span class="head-say" role="status">
          （{say}）
        </span>
      )}
    </>
  )
}
