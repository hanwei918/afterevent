import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { goSheet } from './Leads.tsx'
import { fallsShort, findEnough } from './enough.ts'
import {
  about,
  bare,
  base,
  busy,
  clock,
  curveNow,
  END_MAX,
  facing,
  failure,
  hasLevers,
  hm,
  model,
  movesOf,
  overview,
  play,
  playing,
  scenario,
  selected,
  set,
  shown,
  tab,
  told,
  valueAt,
} from '../state/store.ts'
import { caption, moment, whole } from '../state/playback.ts'
import { Clock } from './Clock.tsx'
import { near, open, small, tall, touring } from '../state/layout.ts'
import { crowdest } from '../state/tour.ts'
import { axisOf, plannedEnd } from '../state/axis.ts'
import { afterText, lineText, placeText, darkOn, lineTag } from '../text/text.ts'
import { halfAt, longer, missOf, ours, waysNear } from '../text/diagram.ts'
import { countRiders, linesIn, tripIn } from '../state/focus.ts'
import { canSing, dearest, dearSay, dearShort, encore, sing, singTo, SONG, songs, unsing } from '../analysis/encore.ts'
import { LinePick, long, pointAt, Runs, timeAt, type Frame } from './Runs.tsx'
import { folding, unfold } from './unfold.ts'
import { bringHome, easy, finale, going } from '../state/finale.ts'
import { Finale, toPage } from './Finale.tsx'
import { dear, dearKey } from '../analysis/dear-now.ts'
import type { Scenario } from '../state/scenario.ts'
import type { View } from '../state/view.ts'

const H_AREA = 62,
  GAP = 8,
  ROW = 23,
  LEFT = 148,
  RIGHT = 74,
  AXIS = 22,
  /** 展开以后，曲线和运行图之间让出一行，写右边那一列的抬头 */
  HEAD = 26

/** 时间轴：左边是这一刻的读数，上面是人，下面是车。收起时一根竖条一班车，展开是列车运行图 */
export function Timeline() {
  const box = useRef<HTMLDivElement>(null),
    all = useRef<HTMLElement>(null)
  // 量到真宽以前先往窄里猜。猜宽了，手机会把整页缩小一下，底下的页签跟着跳
  const [size, setSize] = useState({ w: Math.min(900, innerWidth - 80), top: 76, vh: innerHeight })
  useEffect(() => {
    const read = () => {
      const el = box.current
      if (!el) return
      const now = { w: el.clientWidth, top: el.offsetTop, vh: innerHeight }
      setSize((was) => (was.w === now.w && was.top === now.top && was.vh === now.vh ? was : now))
      ;(all.current!.parentElement as HTMLElement).style.setProperty('--tl-h', `${all.current!.offsetHeight}px`)
    }
    const ro = new ResizeObserver(read)
    ro.observe(box.current!)
    ro.observe(all.current!)
    addEventListener('resize', read)
    return () => {
      ro.disconnect()
      removeEventListener('resize', read)
    }
  }, [])
  useEffect(countRiders, [])
  const v = shown.value,
    s = facing.value,
    { w, top, vh } = size,
    big = tall.value,
    go = v && big ? tripIn(v) : null
  // 片区的末班太早，横轴往前接一段，那条路才画得全；到家太晚也往后接
  const plan = plannedEnd(),
    [first, last] = axisOf(plan, s.end),
    t0 = go && go.at < first + 5 ? Math.floor((go.at - 10) / 30) * 30 : first,
    t1 = go ? Math.max(last, Math.ceil((go.plan.arrive + 12) / 10) * 10) : last
  const left = w < 640 ? 88 : LEFT,
    right = w >= 640 ? RIGHT : big ? 36 : 14
  const f = useMemo<Frame>(
    () => ({ w, left, right, t0, t1, x: (t) => left + ((t - t0) / (t1 - t0)) * (w - left - right) }),
    [w, left, right, t0, t1],
  )
  const { x } = f
  // 改过散场时刻：原定那一刻的字写在离「散场」旗远的那一边
  const was = plan === s.end ? null : wasAt(x(plan), x(s.end))

  const lines = useMemo(() => (v ? rowsOf(v) : []), [v, small.value]),
    many = useRef(0)
  if (!bare.value) many.current = v ? lines.length : roomFor(s)
  // 按着看原来那一场时，行数照旧，按钮不从手指底下挪开
  const rows = lines.slice(0, many.current)
  const low = H_AREA + GAP + many.current * ROW + AXIS,
    // 电脑上占屏幕六成；手机上整页能滚，够画一条线就行
    high = small.value
      ? Math.max(330, Math.min(480, Math.round(vh * 0.55)))
      : Math.max(400, Math.round(vh * 0.6)) - top - 8,
    height = big || folding.value ? high : low

  // 触摸时先看清是横拖还是竖滚：横着走过 8 像素才算拖；没动就抬手，算点了一下。
  // 「散场」旗要真的拖动才改，光点一下不改；拖的时候记着手指离旗杆多远，旗不会跳
  const drag = (mode: 'clock' | 'end') => (e: PointerEvent) => {
    e.stopPropagation()
    const el = box.current!,
      touch = e.pointerType === 'touch',
      x0 = e.clientX,
      need = touch ? 8 : mode === 'end' ? 2 : 0
    const at = (ev: PointerEvent): [number, number] => {
      const r = el.getBoundingClientRect()
      return [ev.clientX - r.left, ev.clientY - r.top]
    }
    const off = mode === 'end' ? x(scenario.peek().end) - at(e)[0] : 0
    let on = !need
    const go = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (!on) {
        if (Math.abs(ev.clientX - x0) <= need) return
        on = true
      }
      const [px, py] = at(ev),
        t = Math.min(t1, Math.max(t0, timeAt(f, px + off)))
      if (mode === 'clock') {
        moment(t)
        pointAt(big ? [px, py] : null)
      } else {
        play(false)
        const end = Math.min(END_MAX, Math.max(21 * 60, Math.round(t / 5) * 5))
        if (end !== scenario.peek().end) {
          set({ end })
          clock.value = end
        }
      }
    }
    const stop = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (ev.type === 'pointerup' && !on && mode === 'clock') {
        on = true
        go(ev)
      }
      window.removeEventListener('pointermove', go)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    if (!touch) e.preventDefault()
    if (on) go(e)
    window.addEventListener('pointermove', go)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }
  const step = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (d) {
      e.preventDefault()
      moment(Math.min(t1, Math.max(t0, Math.round(clock.peek()) + d * (e.shiftKey ? 10 : 1))))
    }
  }

  return (
    <section
      class={`tl${big ? ' is-tall' : ''}${folding.value ? ' is-folding' : ''}${busy.value ? ' is-old' : ''}`}
      aria-label="散场时间轴"
      ref={all}
    >
      <Clock />
      <Bar v={v} />
      <div
        class="tl-box"
        ref={box}
        style={{ height: `${big ? high : low}px` }}
        onPointerDown={drag('clock')}
        onPointerMove={(e) => {
          if (!big || e.pointerType !== 'mouse' || e.buttons) return
          const r = box.current!.getBoundingClientRect()
          pointAt([e.clientX - r.left, e.clientY - r.top])
        }}
        onPointerLeave={(e) => e.pointerType === 'mouse' && pointAt(null)}
      >
        {v && <Curve f={f} v={v} />}
        {!big && <Rows f={f} v={v} rows={rows} height={low} />}
        {(big || folding.value) && <Runs f={f} top={H_AREA + HEAD} h={high - H_AREA - HEAD - AXIS} />}
        {was && (
          <div class="tl-was" style={{ left: `${x(plan)}px`, height: `${height - AXIS}px` }}>
            {was.at != null && <span style={{ left: `${was.at - x(plan)}px` }}>原定 {hm(plan)}</span>}
          </div>
        )}
        <Half f={f} v={v} was={was?.box} />
        <div class="tl-end" style={{ left: `${x(s.end)}px`, height: `${height - AXIS}px` }}>
          <button
            class="tl-flag"
            onPointerDown={drag('end')}
            aria-label={`散场时刻 ${hm(s.end)}，左右拖动修改`}
            onKeyDown={(e) => {
              const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0
              if (d) {
                e.preventDefault()
                set({ end: Math.min(END_MAX, Math.max(21 * 60, s.end + d)) })
              }
            }}
          >
            散场
          </button>
        </div>
        <Playhead x={x} height={height - AXIS} onDown={drag('clock')} onKey={step} t0={t0} t1={t1} />
      </div>
    </section>
  )
}

/** 「原定 22:00」写在曲线上头那一行的哪里，占着哪一段。旗子有 50 宽，提前得不多时让到它右边；
 *  手机上十分钟才十来像素，让开就离虚线太远了，只留虚线 */
function wasAt(plan: number, end: number): { at: number | null; box?: [number, number] } {
  const w = long('原定 22:00', 12.5),
    at = end > plan ? plan - w - 6 : Math.max(plan + 5, end + 52)
  return at - plan > 24 ? { at: null } : { at, box: [Math.min(plan, at) - 4, Math.max(plan, at + w) + 6] }
}

/** 工具条：播放、看整夜还是某一刻、返场、说明，最右边是展开和收起。刚放完时换成收尾那一行，见 Finale.tsx */
function Bar({ v }: { v: View | null }) {
  const x = encore.value,
    end = !!finale.value && !tall.value,
    own = movesOf.value?.m,
    short = !!own && !!easy.value && fallsShort(scenario.value, own)
  return (
    <div class={`tl-bar${!overview.value ? ' is-now' : end ? ' is-end' : x ? ' is-sung' : ''}`}>
      {end ? (
        <Finale />
      ) : (
        <>
          <button class="tl-play" disabled={!v} onClick={() => play(!playing.value)}>
            {playing.value ? '暂停' : '播放这一夜'}
          </button>
          <div class="tl-mode" role="group" aria-label="看整夜还是看某一刻">
            <button aria-pressed={overview.value} onClick={whole}>
              整夜
            </button>
            <button aria-pressed={!overview.value} onClick={() => overview.value && moment(clock.value)}>
              某一刻
            </button>
          </div>
          {small.value && !playing.value && !x && !hasLevers(scenario.value) ? (
            <button
              class={`tl-song${easy.value ? ' is-home' : ''}`}
              onClick={() => (short ? findEnough() : easy.peek() ? void bringHome() : goSheet())}
            >
              {going.value ? '正在派车' : short ? '找一套够的' : easy.value ? '让他们回家' : '排协调会单'}
            </button>
          ) : (
            <button class="tl-song" disabled={!canSing.value} title={`散场推迟 ${SONG} 分钟`} onClick={sing}>
              返场再唱一首
            </button>
          )}
          <div class="tl-tell">
            <p class={`tl-say${!overview.value ? '' : x ? ' map-say' : ' is-hint'}`} aria-live="polite">
              {!overview.value ? (
                tall.value && !playing.value ? (
                  '一条斜线一趟车，往右是时间，越粗车上人越多；黑的地方没车了。'
                ) : v && (touring.value || atCrest(v)) ? (
                  tourText(v)
                ) : (
                  caption.value
                )
              ) : x ? (
                <Sung />
              ) : (
                <Hint v={v} />
              )}
            </p>
            {!small.value && !playing.value && !x && !open.value && <Price />}
            {overview.value && x && (
              <>
                <Songs />
                <button class="tl-back" onClick={unsing}>
                  退回 {hm(x.back)}
                </button>
              </>
            )}
          </div>
        </>
      )}
      {tall.value && <LinePick />}
      <button class="tl-grow" aria-expanded={tall.value} disabled={!v} onClick={() => unfold(!tall.peek())}>
        {tall.value ? '收起' : '展开运行图'}
      </button>
      {overview.value && x && !end && <Dear />}
    </div>
  )
}
/** 人在站口，钟停在排队最长的前后几分钟：字幕说眼前这条队，不说全城的事 */
export const atCrest = (v: View): boolean =>
  near.value && !playing.value && Math.abs(clock.value - crowdest(v).peakAt) <= 4
/** 镜头落到站口的那几秒，字幕说为什么来看 */
export const tourText = (v: View): string => {
  const g = crowdest(v)
  return `${hm(g.peakAt)} 排队最长，${placeText(model.packs.networks[v.scenario.service].stations[g.station].n)}站外约 ${about(g.peak)} 人。`
}
/** 返场唱到第几首最贵。点一下就唱一首 */
function Price() {
  const s = scenario.value,
    c = curveNow.value,
    d = c && !hasLevers(s) ? dearest(s.end, (t) => valueAt(c, t)) : null
  return d ? (
    <button type="button" class="ten-song" onClick={sing}>
      <span class="is-full">{dearSay(d)}</span>
      <span class="is-short">{dearShort(d)}</span>
    </button>
  ) : null
}
/** 返场为什么越往后越贵。算好以前先占着这一行，版面不跳 */
function Dear() {
  const now = dear.value
  return (
    <p class="tl-dear" aria-live="polite">
      {now?.of === dearKey() ? now.text : '第几首最贵、为什么，正在算……'}
    </p>
  )
}
/** 每加一首又多多少人。点哪一格就唱到哪一首。手机上这一排在页签后面，头一次出来时露到眼前 */
function Songs() {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (small.peek()) row.current!.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <div class="tl-songs" ref={row} role="group" aria-label="每加一首返场，又多多少人赶不上">
      {songs(small.value ? 5 : 6).map((x) => (
        <button
          key={x.n}
          class={`${x.on ? 'is-on' : ''}${x.top ? ' is-top' : ''}`}
          aria-pressed={x.on}
          title={`${hm(x.end)} 散场`}
          onClick={() => singTo(x.n)}
        >
          <span>
            <i>第 </i>
            {x.n}
            <i> 首</i>
          </span>
          <b>{x.add == null ? '……' : `${x.add < 0 ? '' : '+'}${x.add.toLocaleString('zh-CN')}`}</b>
        </button>
      ))}
    </div>
  )
}
function Sung() {
  const { more } = encore.value!,
    end = hm(scenario.value.end)
  return more == null ? (
    <>{end} 散场，正在算……</>
  ) : more >= 1 ? (
    <>
      {end} 散场，又多约 <b>{about(more)}</b> 人赶不上
    </>
  ) : (
    <>{end} 散场，赶不上的人没有变多</>
  )
}
function Hint({ v }: { v: View | null }) {
  // 标题也没到的时候，标题自己会说正在算
  if (!v) return told.value && !failure.value ? <>正在算每一班车……</> : null
  const go = tall.value ? tripIn(v) : null
  if (!tall.value)
    return small.value ? (
      <>横拖时间轴，看某一刻；拖「散场」，换个时间散场。</>
    ) : (
      <>
        <span class="is-full">
          一根竖条一班车，越高上的人越多，红的是末班{greenIn(v) && '，绿的是多开的'}。横拖看某一刻，
        </span>
        拖「散场」换时间。
      </>
    )
  if (go) {
    const net = model.network(v.scenario),
      q = missOf(net, go.plan, go.at + 1),
      l = q && go.plan.legs[q.leg],
      by = l && afterText(net.pack.lines[l.line].n)
    return (
      <>
        白线是最晚的坐法。
        {l &&
          (q.leg
            ? `晚一分钟走，就在${placeText(net.pack.stations[l.from].n)}接不上${by}。`
            : `晚一分钟走，就赶不上${by}的末班。`)}
      </>
    )
  }
  const pack = model.packs.networks[v.scenario.service],
    green = [v.scenario.specials > 0 && '加开的空车', v.shuttle && '接驳车'].filter(Boolean)
  return linesIn(v).some((i) => longer(v.scenario, pack.lines[i].n)) ? (
    <>绿的是{green.length ? '加出来的车' : '延出来的'}，虚线是原来的末班。</>
  ) : (
    <>一条斜线一趟车，越粗人越多，{green.length ? `绿的是${green.join('和')}` : '黑的地方没车了'}。</>
  )
}

/** 人：走出场馆的、排队候车的、已经赶不上的，同一把尺 */
function Curve({ f, v }: { f: Frame; v: View }) {
  return useMemo(() => {
    const { t0, t1, x, w } = f,
      from = Math.max(t0, v.t0),
      y = heightOf(v)
    const line = (a: Float64Array) => {
      let d = ''
      for (let t = from; t <= t1; t++)
        d += `${d ? 'L' : 'M'}${x(t).toFixed(1)} ${y(a[Math.min(a.length - 1, t - v.t0)]).toFixed(1)}`
      return d
    }
    const close = (d: string) => `${d}L${x(t1)} ${H_AREA}L${x(from)} ${H_AREA}Z`
    return (
      <svg class="tl-curve" width={w} height={H_AREA} role="img" aria-label="离场人数、候车人数、赶不上人数">
        {ticksOf(f).map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={H_AREA} class="tl-grid" />
        ))}
        <path d={close(line(v.waiting))} class="tl-wait" />
        <path d={close(line(v.strandedCum))} class="tl-lost" />
        <path d={line(v.exitCum)} class="tl-exit" />
      </svg>
    )
  }, [f, v])
}
const heightOf = (v: View) => {
  const max = Math.max(1, v.exitCum[v.exitCum.length - 1])
  return (n: number) => H_AREA - (n / max) * (H_AREA - 6)
}
const ticksOf = (f: Frame) => {
  const out: number[] = []
  for (let t = Math.ceil(f.t0 / 30) * 30; t <= f.t1; t += 30) out.push(t)
  return out
}

/** 曲线上的记号：过了几点，走出场馆的人过半坐不到家。字写在曲线上头那一行，播放头扫不到；碰着「散场」旗就让到另一边 */
function Half({ f, v, was: away }: { f: Frame; v: View | null; was?: [number, number] }) {
  const b = base.value,
    now = useMemo(() => (v ? halfAt(v) : -1), [v]),
    old = useMemo(() => (v && b && b !== v ? halfAt(b) : -1), [v, b])
  if (!v || now <= f.t0 || now >= f.t1 - 5 || busy.value) return null
  const y = heightOf(v),
    at = (t: number) => y(v.exitCum[Math.min(v.exitCum.length - 1, Math.max(0, t - v.t0))]),
    flag = f.x(v.scenario.end),
    taken: [number, number][] = [[flag - 6, flag + 50], ...(away ? [away] : [])]
  const put = (t: number, texts: string[]) => {
    const m = f.x(t)
    for (const text of texts) {
      const w = long(text, 14) + 4
      for (const x of [m + 6, m - 6 - w, flag + 50])
        if (x >= 0 && x + w <= f.w && Math.abs(x - m) < w + 60 && taken.every(([a, c]) => x + w <= a || x >= c)) {
          taken.push([x - 10, x + w + 10])
          return { x, text }
        }
    }
    return null
  }
  // 写最后还过得去的那一分钟，和首屏「22:51 以后才走出场馆就赶不上了」是同一个数
  const time = hm(now - 1),
    main = put(now, [`${time} 后走出场馆，过半坐不到家`, `${time} 后过半没车`]),
    was = old > 0 && now - old >= 3 ? put(old, [`原先 ${hm(old - 1)}`]) : null
  return (
    <div class="tl-half">
      {was && (
        <>
          <i class="is-was" style={{ left: `${f.x(old)}px`, height: `${at(old) + 16}px` }} />
          <span style={{ left: `${was.x}px` }}>{was.text}</span>
        </>
      )}
      <i style={{ left: `${f.x(now)}px`, height: `${at(now) + 16}px` }} />
      {main && (
        <p style={{ left: `${main.x}px` }}>
          <b>{time}</b>
          {main.text.slice(time.length)}
        </p>
      )}
    </div>
  )
}

interface Way {
  line: string
  color: string
  to: string
  list: View['departures']
}
const most = () => (small.value ? 3 : 4)
/** 头一次还没算完，先照门口有几个方向的站台把地方留出来：标题早就到了，别等车到了又把地图往上顶一截 */
function roomFor(s: Scenario): number {
  return Math.min(most(), waysNear(model, s))
}
/** 收起时只留载客最多的几个方向 */
function rowsOf(v: View): Way[] {
  const pack = model.packs.networks[v.scenario.service],
    m = new Map<string, Way>(),
    key = (line: number, dir: number, station: number, dep: number) => [line, dir, station, dep].join(),
    green = new Set(
      model
        .network(v.scenario)
        .trips.filter(ours)
        .flatMap((t) => t.stops.map((x, i) => key(t.line, t.dir, x, t.dep[i]))),
    )
  for (const d of v.departures) {
    const k = `${d.line}|${d.dir}`
    if (!m.has(k)) m.set(k, { line: pack.lines[d.line].n, color: pack.lines[d.line].c, to: '', list: [] })
    m.get(k)!.list.push({ ...d, extra: green.has(key(d.line, d.dir, d.station, d.dep)) })
  }
  for (const r of m.values()) r.to = placeText(pack.stations[r.list[r.list.length - 1].terminus].n)
  const load = (r: Way) => r.list.reduce((a, d) => a + d.load, 0)
  return [...m.values()].sort((a, b) => load(b) - load(a)).slice(0, most())
}
/** 收起时的那几行里，有没有对策多开出来的绿车。同一版推演只看一次 */
let seen: { v: View; green: boolean } | undefined
const greenIn = (v: View): boolean =>
  (seen?.v === v ? seen : (seen = { v, green: rowsOf(v).some((r) => r.list.some((d) => d.extra)) })).green
/** 场馆站开出的每一班车，一根竖条一班，末班之后是空的 */
function Rows({ f, v, rows, height }: { f: Frame; v: View | null; rows: Way[]; height: number }) {
  return useMemo(() => {
    const { w, left, t0, t1, x } = f,
      stop = (d: number) => (v ? placeText(model.packs.networks[v.scenario.service].stations[d].n) : '')
    return (
      <svg class="tl-rows" width={w} height={height} role="img" aria-label="场馆站每一班地铁，一根竖条一班">
        {ticksOf(f).map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={v ? H_AREA : 0} y2={height - AXIS} class="tl-grid" />
            {(w > 520 || t % 60 === 0) && (
              <text x={x(t)} y={height - 4} class="tl-tick" text-anchor="middle">
                {hm(t)}
              </text>
            )}
          </g>
        ))}
        {rows.map((r, i) => {
          const y = H_AREA + GAP + i * ROW,
            foot = y + ROW - 4,
            last = r.list[r.list.length - 1],
            x0 = w < 640 ? 0 : -40
          return (
            <g key={r.line + r.to}>
              <rect x={x0} y={y + 3} width={22} height={16} rx={1} fill={r.color} />
              <text x={x0 + 11} y={y + 15.5} text-anchor="middle" class={`tl-tag${darkOn(r.color) ? ' is-dark' : ''}`}>
                {lineTag(r.line).slice(0, /\d/.test(r.line) ? 3 : 1)}
              </text>
              <text x={x0 + 29} y={y + 15.5} class="tl-row">
                <title>{`${lineText(r.line)} 往${r.to}`}</title>
                {w < 640 && r.to.length > 4 ? `往${r.to.slice(0, 3)}…` : `往${r.to}`}
              </text>
              <line x1={left} x2={x(Math.min(t1, last.dep))} y1={foot} y2={foot} class="tl-rail" />
              <line x1={x(Math.min(t1, last.dep))} x2={x(t1)} y1={foot} y2={foot} class="tl-rail is-over" />
              {r.list
                .filter((d) => d.dep >= t0)
                .map((d) => {
                  // 柱子越高，上车的散场观众越多；空车只留一小截
                  const f = Math.min(1, d.load / (d.cap * 0.75)),
                    hh = 4 + (ROW - 9) * f,
                    wide = w < 640 ? 3 : 4
                  return (
                    <rect
                      key={d.dep}
                      x={x(d.dep) - wide / 2}
                      y={foot - hh}
                      width={wide}
                      height={hh}
                      class={`tl-train${d.extra ? ' tl-extra' : ''}${f > 0.02 ? ' tl-load' : ''}${d === last ? ' is-last' : ''}`}
                    >
                      <title>{`${hm(d.dep)} ${d.extra ? '加开' : ''} 上车约 ${Math.round(d.load)} 人`}</title>
                    </rect>
                  )
                })}
              <text x={x(last.dep) + 8} y={y + 15.5} class="tl-last">
                <title>{`${stop(last.station)} ${hm(last.dep)} 末班，周边几站里最晚的一班`}</title>
                {hm(last.dep)} {w < 640 ? '' : stop(last.station)}末班
              </text>
            </g>
          )
        })}
      </svg>
    )
  }, [f, v, rows, height])
}

function Playhead({
  x,
  height,
  onDown,
  onKey,
  t0,
  t1,
}: {
  x: (t: number) => number
  height: number
  onDown: (e: PointerEvent) => void
  onKey: (e: KeyboardEvent) => void
  t0: number
  t1: number
}) {
  const t = clock.value
  return (
    <div
      class={`tl-head${overview.value ? ' is-idle' : ''}`}
      style={{ transform: `translateX(${x(Math.max(t0, t))}px)`, height: `${height}px` }}
      role="slider"
      tabIndex={0}
      aria-label="当前时刻"
      aria-valuemin={t0}
      aria-valuemax={t1}
      aria-valuenow={Math.round(t)}
      aria-valuetext={hm(t)}
      onPointerDown={onDown}
      onKeyDown={onKey}
    />
  )
}
