import '../styles/curve.css'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { PART } from '../analysis/cutoff.ts'
import { doubtsOf } from '../analysis/doubt.ts'
import { open, small } from '../state/layout.ts'
import { calmOf, limitOf, RIBBON, spanAt, whole, type Rung } from '../analysis/ribbon.ts'
import { fillRibbon, ribbonNow } from '../analysis/ribbon-now.ts'
import { planned } from '../state/scenario.ts'
import {
  about,
  after,
  band,
  base,
  clock,
  CURVE,
  curveBase,
  curveNow,
  cutoffNow,
  END_MAX,
  hasLevers,
  hm,
  same,
  scenario,
  set,
  steepest,
  valueAt,
  type CurvePoint,
} from '../state/store.ts'
import { long } from './Runs.tsx'

/** 图的上面留两行：读数一行，稳妥和底线的钟点一行，都不压在线上 */
const H = 212,
  PAD = { l: 8, r: 8, t: 50, b: 24 },
  MARK = 36

/** 几点散场，会留下多少人。线是首屏用的那组假设，带是换 48 组假设多数情形落在哪。可以直接在图上拖 */
export function Curve() {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360)
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      if (box.current) setW(box.current.clientWidth)
    })
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  // 单子收着、图还没翻到时不算；看过一眼以后，往下翻也接着算
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const io = new IntersectionObserver((xs) => xs.some((e) => e.isIntersecting) && setSeen(true))
    io.observe(box.current!)
    return () => io.disconnect()
  }, [])
  const out = small.value || open.value
  useEffect(() => (seen && out ? fillRibbon() : undefined), [seen, out])
  const s = scenario.value,
    a = curveBase.value,
    // 只是早散的，还在原来那条曲线上，不用画第二条
    lev = hasLevers(s) && curveNow.value !== a,
    b = lev ? curveNow.value : []
  const from = 21 * 60,
    to = CURVE.to
  // 带、稳妥、底线都照「不做安排」算，做不做对策都是同一份
  const r = ribbonNow.value,
    rungs = r && r.rungs.length > 1 ? r.rungs : [],
    done48 = !!r && whole(r),
    calm = r && calmOf(r),
    limit = cutoffNow.value?.at ?? (r ? limitOf(r, planned(s)) : null) ?? null,
    tenth = s.attendance * s.metroShare * PART
  const max = Math.max(1, ...a.map((p) => p.stranded), ...b.map((p) => p.stranded), ...rungs.map((p) => p.high))
  const x = (t: number) => PAD.l + ((Math.min(t, to) - from) / (to - from)) * (w - PAD.l - PAD.r)
  const y = (n: number) => H - PAD.b - (n / max) * (H - PAD.t - PAD.b)
  const path = (c: CurvePoint[]) =>
    c
      .filter((p) => p.end >= from)
      .map((p, i) => `${i ? 'L' : 'M'}${x(p.end).toFixed(1)} ${y(p.stranded).toFixed(1)}`)
      .join('')
  const rough = a.some((p) => p.rough)
  const pa = useMemo(() => path(a), [a, w, max]),
    pb = useMemo(() => path(b), [b, w, max])
  const line = (c: Rung[], k: 'low' | 'mid' | 'high') => c.map((p) => `${x(p.end).toFixed(1)} ${y(p[k]).toFixed(1)}`)
  const pr = useMemo(
    () =>
      rungs.length
        ? {
            area: `M${line(rungs, 'high').join('L')}L${line([...rungs].reverse(), 'low').join('L')}Z`,
            mid: `M${line(rungs, 'mid').join('L')}`,
          }
        : null,
    [r, w, max],
  )
  // 线画到头，后面还放得下三个字，才直接标在线尾
  const st = steepest.value
  const show = at ?? s.end
  // 0:30 以后散场的，曲线没画到那里，读数取当前这一场算好的结果
  const far = show > to,
    v0 = base.value,
    v1 = after.value
  const va = !far ? valueAt(a, show) : v0?.scenario.end === show ? v0.totals.strandedAll : null,
    // 照方案的那条线不一定整条都算；眼前这一场总是算好了的，先点出这一个点
    done = lev && v1?.scenario.end === show && same(v1.scenario, s) ? v1.totals.strandedAll : null,
    vb = (far ? null : valueAt(b, show)) ?? done,
    none = s.buses > 0 ? '不派车时' : '不做对策时'

  const read = `${hm(show)} 散场，${
      va == null
        ? '正在细算'
        : vb != null
          ? `${none} ${about(va)} 人，照方案 ${about(vb)} 人`
          : `${lev ? `${none} ` : ''}${about(va)} 人`
    }`,
    wide = long(read, 16)
  // 多数情形落在哪两个数之间。眼前这一刻用首屏那一份，两处是同一个数
  const span = !lev && show === s.end && band.value ? band.value : r && spanAt(r, show)
  // 钟点写在线的上头：稳妥往左靠，底线往右靠，挨得近也不叠在一起
  const marks: { t: number; text: string; left: number; wide: number }[] = [],
    inside = (t: number | null): t is number => t != null && t >= from && t <= to
  if (inside(calm)) {
    const text = `稳妥 ${hm(calm)}`,
      n = long(text, 13)
    marks.push({ t: calm, text, left: Math.max(PAD.l, x(calm) - n), wide: n })
  }
  if (inside(limit)) {
    const text = `底线 ${hm(limit)}`,
      n = long(text, 13),
      had = marks[0]
    marks.push({
      t: limit,
      text,
      left: Math.min(w - PAD.r - n, Math.max(x(limit), had ? had.left + had.wide + 12 : 0)),
      wide: n,
    })
  }
  const v10 = [valueAt(a, s.end), valueAt(a, s.end + 10)],
    tenMore = v10[0] == null || v10[1] == null ? 0 : v10[1] - v10[0]
  const hit = marks.some((m) => x(show) > m.left - 4 && x(show) < m.left + m.wide + 4)

  const time = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return Math.min(
      to,
      Math.max(from, Math.round((from + ((e.clientX - r.left - PAD.l) / (w - PAD.l - PAD.r)) * (to - from)) / 5) * 5),
    )
  }
  // 手指先横着走出 8 像素才算拖，竖着划是在滚页面
  const from0 = useRef<{ x: number; on: boolean } | null>(null)
  const move = (e: PointerEvent) => {
    const g = from0.current
    if (g && !g.on) {
      if (Math.abs(e.clientX - g.x) < 8) return
      g.on = true
    }
    const t = time(e)
    setAt(t)
    if (e.buttons & 1 && t <= END_MAX && t !== scenario.peek().end) {
      set({ end: t })
      clock.value = t
    }
  }
  const down = (e: PointerEvent) => {
    from0.current = { x: e.clientX, on: e.pointerType === 'mouse' }
    if (e.pointerType === 'mouse') {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      move(e)
    }
  }
  const up = () => {
    from0.current = null
  }

  return (
    <figure class="curve">
      <figcaption>几点散场，会有多少人赶不上</figcaption>
      {(calm != null || limit != null) && (
        <p class="curve-verdict">
          <b>{hm(s.end)} 散</b>
          {limit != null && s.end >= limit
            ? '，已经过了底线：光靠早散一点、派车不够稳，要连地铁一起谈。'
            : calm != null && s.end <= calm
              ? '，在稳妥线以内：一般不用为末班另做安排。'
              : `，夹在两条线中间：靠早散和派车压下去${tenMore >= 50 ? `，每拖 10 分钟约多 ${about(tenMore)} 人` : ''}。`}
        </p>
      )}
      <div
        ref={box}
        class="curve-box"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={() => setAt(null)}
      >
        <svg width={w} height={H} role="img" aria-label="散场时刻与赶不上地铁的人数">
          {[0.5, 1].map((f) => (
            <line key={f} x1={PAD.l} x2={w - PAD.r} y1={y(max * f)} y2={y(max * f)} class="grid" />
          ))}
          <line x1={PAD.l} x2={w - PAD.r} y1={y(0)} y2={y(0)} class="axis" />
          {[21, 22, 23, 24].map((h) => (
            <text key={h} x={x(h * 60)} y={H - 7} text-anchor={h === 21 ? 'start' : 'middle'} class="tick">
              {hm(h * 60)}
            </text>
          ))}
          {marks.length > 0 && tenth < max && (
            <>
              <line x1={PAD.l} x2={w - PAD.r} y1={y(tenth)} y2={y(tenth)} class="curve-tenth" />
              <text x={w - PAD.r} y={y(tenth) - 5} text-anchor="end" class="curve-tenth-name">
                {about(tenth)} 人，坐地铁的一成
              </text>
            </>
          )}
          {pr && (
            <>
              <path d={pr.area} class="curve-band" />
              <path d={pr.mid} class="curve-mid" />
            </>
          )}
          {st && <rect x={x(st.from)} width={x(st.to) - x(st.from)} y={y(0)} height={5} class="curve-steep" />}
          {pa && <path d={pa} class={`${lev ? 'line-old' : 'line-lost'}${rough ? ' is-rough' : ''}`} />}
          {pb && b.length > 1 && <path d={pb} class="line-lost" />}
          {marks.map((m) => (
            <g key={m.text} class="curve-mark">
              <line x1={x(m.t)} x2={x(m.t)} y1={MARK + 5} y2={y(0)} />
              <text x={m.left} y={MARK}>
                {m.text}
              </text>
            </g>
          ))}
          <line x1={x(show)} x2={x(show)} y1={hit ? MARK + 5 : 20} y2={y(0)} class="cross" />
          {va != null && !far && <circle cx={x(show)} cy={y(va)} r={4.5} class={lev ? 'dot-old' : 'dot'} />}
          {vb != null && !far && <circle cx={x(show)} cy={y(vb)} r={4.5} class="dot" />}
          <text x={Math.max(8, Math.min(w - 8 - wide, x(show) - wide / 2))} y={14} class="read">
            {read}
          </text>
        </svg>
      </div>
      <ul class="curve-key">
        <li class="curve-key-first">
          <i class="curve-key-band" />
          <span>
            {lev && '不做安排时，'}多数情形落在红色这一片
            {span ? (
              <b>
                {hm(show)} 散约 {about(span.low)} 到 {about(span.high)} 人
              </b>
            ) : (
              <b>{done48 ? `只算了 ${hm(RIBBON.from)} 到 ${hm(RIBBON.to)}` : '正在算'}</b>
            )}
          </span>
        </li>
        {lev && (
          <li>
            <i class="curve-key-now" />
            照现在的方案
          </li>
        )}
        <li>
          <i class={lev ? 'curve-key-old' : 'curve-key-now'} />
          {lev ? '不做安排' : '标题的数在这条线上'}
        </li>
        {pr && (
          <li>
            <i class="curve-key-mid" />
            多数情形的正中间
          </li>
        )}
      </ul>
      {/* 还没算出来的先占好位子，算好时下面的字不跳 */}
      {(marks.length > 0 || !done48) && (
        <dl class="curve-say">
          {(inside(calm) || !done48) && (
            <div>
              <dt>稳妥{inside(calm) && ` ${hm(calm)}`}</dt>
              <dd>{inside(calm) ? `这以前散，九成情形里赶不上的少于 ${about(tenth)} 人` : '正在算最晚到几点'}</dd>
            </div>
          )}
          {(inside(limit) || !done48) && (
            <div>
              <dt>底线{inside(limit) && ` ${hm(limit)}`}</dt>
              <dd>{inside(limit) ? `这以后散，每种情形都多于 ${about(tenth)} 人` : '正在算从几点起'}</dd>
            </div>
          )}
        </dl>
      )}
      <p class="note curve-note">
        {lev && '红色那一片、稳妥和底线都照「不做安排」算，没有算上现在的方案。'}
        {doubtsOf(s).length} 项拿不准的假设一起变，换 48 组，八成落在红色那一片
        {done48 ? '。' : '，算好一段画一段。'}
        {marks.length > 0 && '一成是我们定的线，规定里没有写数。'}
      </p>
      {st && st.rate >= 10 && (
        <p class="note">
          <i class="swatch curve-steep-swatch" />
          {hm(st.from)} 到 {hm(st.to)} 这一段涨得最快：每拖一分钟，约多 {about(st.rate)} 人赶不上。
        </p>
      )}
    </figure>
  )
}
