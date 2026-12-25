import { signal } from '@preact/signals'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  about,
  base,
  eventKey,
  hasLevers,
  hm,
  cutoffNow,
  model,
  movesNow,
  movesOf,
  plain,
  same,
  scenario,
  set,
  shown,
  spread,
  unguided,
  unguidedNow,
  unnoticed,
} from '../state/store.ts'
import { ask } from '../state/client.ts'
import { asText, runsheet, spanOf, type Runsheet } from '../sheet/runsheet.ts'
import type { Late, Service } from '../state/scenario.ts'
import { onDate } from '../state/event.ts'
import type { View } from '../state/view.ts'
import { dateText, placeText } from '../text/text.ts'
import { brief, briefSheet, briefText, whatIf, type Risks } from '../sheet/brief.ts'
import { waysOf } from '../analysis/moves.ts'
import { onSheet } from '../sheet/onsheet.ts'
import { postPage, postsOf, type Post } from '../sheet/posts.ts'
import { cardPages } from '../sheet/cards.ts'
import { annexPages } from '../sheet/annex.ts'
import { sheetText, type Sheet } from '../sheet/sheet.ts'
import { open, SHEET, small } from '../state/layout.ts'
import { DriverMap, Night, PickupSpot } from './Extras.tsx'
import { Fee, Fees } from './Fees.tsx'
import { CAB_BAYS, CAB_MIN, cabsBasis, cabsSay } from '../analysis/cabs.ts'
import { Lead, leadText } from './Lead.tsx'
import { Paper } from './Paper.tsx'
import { Skips } from './Skips.tsx'
import { Refill } from './Refill.tsx'
import { real } from '../state/refill.ts'
import { copyText } from './copy.ts'
import { linkTo, sceneNow } from '../state/shows.ts'
import { mainOf, reviewPage } from '../sheet/review.ts'
import {
  alerts,
  better,
  extended,
  askedSay,
  driveNote,
  driveSay,
  looked,
  lookedSay,
  replan,
  replanned,
  replanNote,
  firm,
  stay,
  toConfirm,
} from '../live/live.ts'

/** 单子上另外要算的几样：晚散几分钟各剩多少人，延时没批、最近的站封了会怎样。算出几行先写几行 */
function useMore(v: View | null) {
  const [late, setLate] = useState<{ of: View; rows: Late[] } | null>(null),
    [risk, setRisk] = useState<{ of: View; got: Risks } | null>(null)
  useEffect(() => {
    if (!v) return
    let live = true
    const rows = (rows: Late[] | null) => {
        if (live && rows) setLate({ of: v, rows })
      },
      got = (got: Risks | null) => {
        if (live && got) setRisk({ of: v, got })
      }
    const id = setTimeout(() => {
      ask<Risks | null>({ kind: 'risks', scenario: v.scenario }, 'risks', got).then(got, () => {})
      ask<Late[] | null>({ kind: 'late', scenario: v.scenario }, 'late', rows).then(rows, () => {})
      if (v.shuttle) void unguidedNow().catch(() => {})
    }, 250)
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [v])
  return { late: late?.of === v ? late!.rows : [], risk: risk?.of === v ? risk!.got : null }
}

type Key = '协调会单' | Post | '引导员小卡' | '附件' | '散场后回填'
/** 每张单子给谁、写了什么 */
const FOR: Record<Key, string> = {
  协调会单: '开会人手一张',
  现场指挥: '几点盯什么，出了岔子怎么办',
  广播和大屏: '每一版念什么、放什么',
  引导员: '牌子怎么写，人往哪带',
  引导员小卡: '一张纸剪四张，一个位置一张',
  接驳车队: '哪辆车几点发，扫码导航',
  地铁: '加几列，各站多少人',
  公安和场馆: '哪里排得最长，几点',
  主办方: '哪天以前找谁办什么',
  附件: '全本，备查',
  散场后回填: '当晚实际多少人，下一场照着改',
}
/** 正在看哪一张。换到别的页签再回来，还是这一张 */
const at = signal<Key>('协调会单')

/** 纸摊在左边桌面上时放大多少：桌面有多宽就画多宽，太宽了也不再放大 */
const A4 = 794
const zoomOf = () => Math.max(0.6, Math.min(1.16, (innerWidth - 56 - SHEET - 56) / A4))

export function Doc() {
  const b = base.value,
    v = shown.value,
    x = spread.value,
    free = unguided.value,
    { late, risk } = useMore(v),
    drive = v?.shuttle
      ? driveSay(
          v.scenario,
          v.shuttle.stops.map((y) => y.stop),
        )
      : undefined,
    // 高德查来的几样和单价：换一个就重写单子，人数不重算
    on = v && onSheet(v),
    said = JSON.stringify(on)
  const r = useMemo(() => {
    if (!b || !v) return null
    const s = v.scenario,
      mine = x && x.xs.length >= 10 && same(hasLevers(s) ? x.of : plain(x.of), s)
    return runsheet(model, b, v, {
      band: mine ? spanOf(x.xs) : null,
      without: unnoticed.value?.of === eventKey(s) ? unnoticed.value.stranded : null,
      late,
      ...risk,
      limit: cutoffNow.value?.at ?? null,
      drive,
      unguided: free && same(free.of, s) ? free.riders : null,
      ...on,
    })
  }, [b, v, x, late, risk, drive, free, unnoticed.value, cutoffNow.value, said])
  const confirm = toConfirm.value,
    notes = alerts.value,
    // 什么安排都没定：把「怎么办」算出来的几样写在协调会单底下，开会的人只拿得到纸
    open0 = !!v && !hasLevers(v.scenario),
    m = open0 ? movesOf.value : null,
    word = extended.value,
    one = useMemo(() => {
      const x = r && brief(r, m ? waysOf(model, m.s, m.m, r.core.yuan.bus) : [])
      // 公告延时那一行：高德也给了提示的，写上几点查到的
      return x && word
        ? {
            ...x,
            asks: x.asks.map((a) =>
              a.what.startsWith('核对公告的延时')
                ? { ...a, what: `${a.what}（高德也有延时提示，${hm(word.at)} 查）` }
                : a,
            ),
          }
        : x
    }, [r, m, word?.text, word?.at])
  useEffect(() => {
    if (open0) void movesNow()
  }, [open0 && eventKey(v!.scenario)])
  const sheets = useMemo((): [Key, Sheet[]][] => {
    if (!r || !one) return []
    return [
      ['协调会单', [briefSheet(one)]],
      ...postsOf(r).flatMap((p): [Key, Sheet[]][] => {
        const y = postPage(r, p)!
        return p === '引导员'
          ? [
              [p, [y]],
              ['引导员小卡', cardPages(r, y.facts)],
            ]
          : [[p, [y]]]
      }),
      [
        '附件',
        annexPages(r, {
          confirm: confirm.map((y) => ({
            name: placeText(y.name),
            via: y.via,
            ours: y.ours < 0 ? '已没车' : hm(y.ours),
            amap: hm(y.amap),
            gap: y.ours - y.amap,
          })),
          asked: confirm.length ? askedSay(Math.max(...confirm.map((y) => y.at))) : undefined,
          alerts: notes.map((n) => [n.line, n.tag, n.text].filter(Boolean).join('，')),
        }),
      ],
      ['散场后回填', [reviewPage(r, real.value, mainOf(model, v!.scenario))]],
    ]
  }, [r, one, confirm, notes, real.value])
  const [done, setDone] = useState(''),
    [stuck, setStuck] = useState(false),
    [zoom, setZoom] = useState(zoomOf),
    // 点打印时还有数没算完：记下要打哪一份，算完自己打开打印窗口
    [due, setDue] = useState<'page' | 'all' | null>(null),
    ready = useRef<((all: boolean) => void) | null>(null),
    desk = useRef<HTMLDivElement>(null),
    menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const fit = () => setZoom(zoomOf())
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [])
  // 纸盖住了地图，地图上的按钮就别再让键盘走到
  const over = open.value && !small.value && innerWidth >= 1224
  useEffect(() => {
    const night = document.querySelector<HTMLElement>('.night')
    if (!night || !over) return
    night.inert = true
    return () => {
      night.inert = false
    }
  }, [over])
  useEffect(() => {
    if (!due || !ready.current) return
    setDue(null)
    ready.current(due === 'all')
  })
  const list = sheets.map(([k]) => k),
    pick: Key = list.includes(at.value) ? at.value : '协调会单'
  useLayoutEffect(() => desk.current?.scrollTo(0, 0), [pick])
  if (!r) return <p class="wait">正在推算第一场散场……</p>

  const total = sheets.reduce((n, [, xs]) => n + xs.length, 0),
    from = (k: Key) => sheets.slice(0, list.indexOf(k)).reduce((n, [, xs]) => n + xs.length, 1),
    mine = sheets[list.indexOf(pick)][1]
  /** 还没算完的几样：这时打印、复制，单子上会少东西 */
  const s = v!.scenario,
    wait = [
      late.length < 4 && '晚散的人数',
      // 这里只看要算哪几样，不用真的去排接驳车
      Object.keys(whatIf(model, { ...s, onlyStops: [] })).some((k) => risk?.[k as keyof Risks] == null) && '不批会怎样',
      !(x && x.xs.length >= 10 && same(hasLevers(s) ? x.of : plain(x.of), s)) && '误差范围',
    ]
      .filter(Boolean)
      .join('、')
  const copy = async (text: string, say: string) => {
    await copyText(text)
    if (menu.current) menu.current.open = false
    setDone(say)
    setTimeout(() => setDone(''), 2000)
  }
  /** 存成 PDF 时文件名就是网页标题，先换成这一场的，印完换回来。
   *  嵌在别的页面或聊天软件里时，浏览器会不声不响地不打印，要告诉人 */
  const print = (all: boolean) => {
    let began = false
    const was = document.title,
      yes = () => {
        began = true
      },
      back = () => {
        document.title = was
        desk.current?.classList.remove('is-all')
      }
    desk.current?.classList.toggle('is-all', all)
    document.title = `${r.core.name ? `${r.core.name} ` : ''}${r.core.venue}${r.core.date ? ` ${r.core.date}` : ''} ${hm(r.core.end).replace(':', '点')}散场 ${all ? '协调会单全套' : pick}`
    addEventListener('beforeprint', yes, { once: true })
    addEventListener('afterprint', back, { once: true })
    window.print()
    setTimeout(() => {
      removeEventListener('beforeprint', yes)
      if (!began) back()
      setStuck(!began)
    }, 500)
  }
  ready.current = wait ? null : print
  /** 没算完就等一等；再点一下，照现在的样子先打草稿 */
  const ask = (k: 'page' | 'all') => {
    if (!wait || due === k) {
      setDue(null)
      print(k === 'all')
    } else setDue(k)
  }
  const part = pick === '附件' ? `附件 ${mine.length} 页` : '这一页'
  return (
    <article class="doc">
      <h2>协调会单</h2>
      <p class="doc-say">
        开会带第 1 页，签字用；其余各岗位各拿一张。
        <span class="is-desk">屏幕上看到什么样，打出来就什么样。</span>
        <span class="is-flow">这里排成一栏好读，打出来是 A4。</span>
      </p>
      <Lead />
      <Redo />
      <details class="doc-how no-print">
        <summary>你拿去用，按这四步走</summary>
        <ol>
          <li>开演前 28 天：排一版，和安全许可申请一起报，拿协调会单找地铁、交管、车队拍板。</li>
          <li>开演前 7 天：换成实际售票数和当周时刻表，重出一张。</li>
          <li>散场前 1 小时：核对几点散，请高德查一次路况，差 10 分钟以上就重排。</li>
          <li>第二天：在「散场后回填」里填实际人数，下一场照着改。</li>
        </ol>
      </details>
      <div class="doc-act no-print">
        {/* 最上面有主按钮时，打印先让一步 */}
        <button class={m && leadText(m.m) ? 'quiet' : 'primary'} onClick={() => ask('page')}>
          {due === 'page' ? '先打印草稿' : pick === '协调会单' ? '打印协调会单' : `打印${part}`}
        </button>
        <button class="quiet" onClick={() => ask('all')}>
          {due === 'all' ? '先打印草稿' : `全部 ${total} 页`}
        </button>
        <details
          class="doc-copy"
          ref={menu}
          onFocusOut={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.open = false
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !e.currentTarget.open) return
            e.stopPropagation()
            e.currentTarget.open = false
          }}
        >
          <summary aria-live="polite">{done || '复制'}</summary>
          <div>
            <button onClick={() => void copy(linkTo(sceneNow(), 'tab=sheet'), '已复制')}>
              链接<span>对方打开就是这一场</span>
            </button>
            <button
              onClick={() =>
                void copy(pick === '协调会单' ? briefText(one!) : mine.map(sheetText).join('\n\n'), '已复制')
              }
            >
              {part}的文字<span>贴进微信群</span>
            </button>
            <button onClick={() => void copy(asText(r), '已复制')}>
              全部文字<span>共 {total} 页</span>
            </button>
          </div>
        </details>
        <p class={wait ? 'note strong' : 'note'} aria-live="polite">
          {stuck
            ? '这里不让打印。换成用浏览器直接打开本页，或者先复制文字。'
            : due && wait
              ? `${wait}还在算，算完自动打开打印窗口。`
              : wait
                ? `${wait}还在算，十几秒就好。点打印会等它算完。`
                : '要存成 PDF，在打印窗口里选「另存为 PDF」。'}
        </p>
      </div>
      <div class="doc-list no-print" role="group" aria-label="看哪一张">
        {sheets.map(([k, xs]) => (
          <button
            key={k}
            aria-pressed={k === pick}
            onClick={() => {
              setDue(null)
              at.value = k
            }}
          >
            <i>{xs.length > 1 ? `${from(k)} 到 ${from(k) + xs.length - 1}` : from(k)}</i>
            <b>{k}</b>
            <span>{FOR[k]}</span>
          </button>
        ))}
      </div>
      <div class="desk" ref={desk} style={{ '--z': zoom }} tabIndex={0} role="region" aria-label={`${pick}，纸面`}>
        {sheets.map(([k, xs]) => (
          <div key={k} class={k === pick ? 'desk-set' : 'desk-set is-off'}>
            {xs.map((y, i) => (
              <Paper key={i} x={y} no={from(k) + i} of={total} wait={wait} />
            ))}
          </div>
        ))}
      </div>
      <section class="doc-set no-print">
        <h3>活动日期</h3>
        <Day />
        {!s.date && <p class="note">填了日期，单子上的期限才写得出几月几日。</p>}
      </section>
      {r.waves.length > 0 && (
        <section class="doc-set no-print">
          <h3>接驳车</h3>
          <Skips />
          <PickupSpot />
          <DriverMap />
          <Fees />
        </section>
      )}
      {!r.waves.length && !open0 && (
        <section class="doc-set no-print">
          <h3>引导员</h3>
          <Fees bus={false} />
        </section>
      )}
      {r.rest.people >= 1 && (
        <section class="doc-set no-print">
          <h3>还赶不上的人，半夜怎么回</h3>
          <Cabs r={r} />
          <Night />
        </section>
      )}
      <Refill r={r} s={s} />
    </article>
  )
}

/** 高德查出来有几班接不上末班：就在单子上按这个路况重排，不用回到地图那边 */
function Redo() {
  const x = looked.value?.r,
    moving = !!driveNote.value
  const up = better.value,
    hold = stay.value
  if (replanned.value || !lookedSay.value || !x || !(x.late || up)) return null
  if (hold)
    return (
      <p class="doc-lead note no-print">
        高德 {hm(x.at)} 查的路况下，{x.late} 班车接不上末班，照旧发车还剩约 {about(x.left)} 人。{hold}
        。定稿前按当晚同一时段再查一次。
      </p>
    )
  return (
    <div class="doc-lead no-print" aria-live="polite">
      <button class="primary" disabled={moving} onClick={() => void replan()}>
        {moving ? '正在重排……' : '按高德路况重排这张单'}
      </button>
      <p class="note">
        {replanNote.value ||
          `高德 ${hm(x.at)} 查的路况下，${x.late ? `${x.late} 班车接不上末班，` : ''}照旧发车还剩约 ${about(x.left)} 人${up ? `，重排以后约 ${about(up.left)} 人，${firm(up)}` : ''}。傍晚高峰查的会比散场时慢，定稿前按当晚同一时段再查一次`}
        。
      </p>
    </div>
  )
}

/** 网约车上车点放多大：两个假设自己填，单子上跟着改 */
function Cabs({ r }: { r: Runsheet }) {
  const s = scenario.value,
    c = r.core.cabs
  return (
    <div class="fees">
      <p>{cabsSay(c, r.core.quit ?? undefined)}。</p>
      <p class="fees-in">
        <Fee
          name="上车点车位"
          unit="个"
          value={s.cabBays}
          hint={`${CAB_BAYS}`}
          max={500}
          put={(cabBays) => set({ cabBays })}
        />
        <Fee
          name="每辆停"
          unit="分钟"
          value={s.cabMin}
          hint={`${CAB_MIN}`}
          max={15}
          put={(cabMin) => set({ cabMin })}
        />
      </p>
      <p class="note">{cabsBasis(c)}。协调会单上网约车那一行照这里算。</p>
    </div>
  )
}

/** 活动日期：填了就按它挑工作日还是周末的时刻表，也按它去问高德。节假日看不出来，自己改选 */
function Day() {
  const s = scenario.value,
    put = (d: string | undefined, service?: Service) => set(onDate(s, d, service)),
    // 用键盘一格一格敲的时候，露出浏览器自己的框，看得见敲到哪儿
    [typing, setTyping] = useState(false)
  return (
    <span class="day-pick facts">
      {/* 浏览器自己的日期框跟着系统语言走，英文系统上是 30/01/2027。字由我们写，框盖在上面只管点 */}
      <label class={typing ? 'day-date is-typing' : 'day-date'}>
        <span>{s.date ? `${s.date.slice(0, 4)} 年 ${dateText(s.date)}` : '选日期'}</span>
        <input
          type="date"
          aria-label="活动日期"
          value={s.date ?? ''}
          onChange={(e) => put(e.currentTarget.value || undefined)}
          onKeyDown={(e) => /^(\d|Arrow.*|Backspace|Delete)$/.test(e.key) && setTyping(true)}
          onBlur={() => setTyping(false)}
        />
      </label>
      <select
        aria-label="用哪张时刻表"
        value={s.service}
        onChange={(e) => put(s.date, e.currentTarget.value as Service)}
      >
        <option value="weekday">按工作日时刻表</option>
        <option value="weekend">按周末时刻表</option>
      </select>
      <small>节假日请改选周末时刻表</small>
    </span>
  )
}
