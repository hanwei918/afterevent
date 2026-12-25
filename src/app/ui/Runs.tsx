/** 展开以后的运行图：横着是时间，竖着是车站，一条斜线一趟车。末班开过以后是黑的，黑的边就是末班 */
import { useEffect, useMemo } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { signal } from '@preact/signals'
import { drawn, drawnFlow } from '../state/seen.ts'
import { base, clock, hm, hover, model, overview, selected, shown } from '../state/store.ts'
import { small } from '../state/layout.ts'
import { about, afterText, bareText, darkOn, lineTag, lineText, placeText } from '../text/text.ts'
import {
  aboard,
  changeOf,
  missOf,
  panelsOf,
  pathOf,
  tripPanels,
  whereAt,
  type Miss,
  type Panel,
  type Row,
  type Str,
} from '../text/diagram.ts'
import { ALL, keyLines, linesIn, look, riders, tripIn } from '../state/focus.ts'
import { bring } from './unfold.ts'
import type { Flow } from '../analysis/flow.ts'
import type { Leg } from '../../engine/scan.ts'
import type { BusRun, View } from '../state/view.ts'
import type { ShuttleStopPlan } from '../../engine/levers.ts'

/** 横轴。收起和展开共用一把，拖起来手感才一样 */
export interface Frame {
  w: number
  left: number
  right: number
  t0: number
  t1: number
  x: (t: number) => number
}
/** 竖着分的一格：一条线、一程车、一组接驳车，或者行程头尾的一行 */
interface Slot {
  key: string
  top: number
  /** 头尾各多铺出去一点，头一行、末一行的字和线才不贴边 */
  pad: number
  /** 一分钟车程几像素 */
  k: number
  span: number
  p?: Panel
  /** 行程里的一程，头尾两站一定要写上 */
  leg?: boolean
  /** 接驳车各站离顶上多少像素 */
  berths?: Map<number, number>
  /** 行程头尾：场馆，和下车以后还要走一段的家 */
  end?: string
}
type Pt = [number, number]

const AXIS = 22,
  /** 指着一趟车时，那块说明最宽多少 */
  WIDE = 318,
  /** 站名至少隔这么远，不然字就挨上了 */
  LINE = 13.5,
  /** 接驳车几个去处之间：名字和右边的人数都要分得开 */ BERTH = 16.5,
  /** 图里的一行字占多高，写两行时下一行低多少 */
  H = 16,
  NEXT = 15

export const timeAt = (f: Frame, x: number) => f.t0 + ((x - f.left) / (f.w - f.left - f.right)) * (f.t1 - f.t0)
const yOf = (q: Slot, m: number) => q.top + m * q.k
/** 第几行有多高；行号可以是小数，车在两站中间 */
function rowY(q: Slot, i: number): number {
  const r = q.p!.rows,
    a = Math.floor(i),
    b = r[Math.min(r.length - 1, a + 1)]
  return yOf(q, r[a].y + (b.y - r[a].y) * (i - a))
}
const bottom = (q: Slot) => q.top + q.span * q.k
const line = (pts: Pt[]) => (pts.length ? `M${pts.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join('L')}` : '')

const pen = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
const wide = new Map<string, number>()
export function long(text: string, size: number): number {
  const key = `${size}|${text}`
  let w = wide.get(key)
  if (w == null) {
    if (pen) pen.font = `500 ${size}px "AE Num", "AE Sans", "PingFang SC", "Microsoft YaHei", sans-serif`
    wide.set(key, (w = pen?.measureText(text).width ?? text.length * size))
  }
  return w
}
/** 写字的纸：先写要紧的，后来的压着别人就换个地方，都不行就不写 */
class Paper {
  private taken: [number, number, number, number][] = []
  private x0: number
  private y0: number
  private x1: number
  private y1: number
  constructor(x0: number, y0: number, x1: number, y1: number) {
    this.x0 = x0
    this.y0 = y0
    this.x1 = x1
    this.y1 = y1
  }
  /** spots 是几个备选的左边和字的中线 */
  put(w: number, h: number, spots: Pt[]): Pt | null {
    const at = spots.find(
      ([x, y]) =>
        x >= this.x0 &&
        x + w <= this.x1 &&
        y - h / 2 >= this.y0 &&
        y + h / 2 <= this.y1 &&
        this.taken.every(([a, b, c, d]) => x + w <= a || x >= c || y + h / 2 <= b || y - h / 2 >= d),
    )
    if (at) this.taken.push([at[0], at[1] - h / 2, at[0] + w, at[1] + h / 2])
    return at ?? null
  }
  /** 写一两行字。spots 按这块字多宽多高给备选的左边和中线 */
  write(text: string[], size: number, spots: (w: number, h: number) => Pt[]): Said | null {
    const w = Math.max(...text.map((x) => long(x, size))),
      h = H + (text.length - 1) * NEXT,
      at = this.put(w, h, spots(w, h))
    return at && { text, x: at[0], y: at[1] - (h - H) / 2 + 4.5 }
  }
}
interface Said {
  text: string[]
  x: number
  y: number
  cls?: string
}
const Cap = ({ text, x, y, cls = '' }: Said) => (
  <text y={y} class={`tl-cap ${cls}`}>
    {text.map((z, i) => (
      <tspan key={i} x={x} dy={i ? NEXT : 0}>
        {z}
      </tspan>
    ))}
  </text>
)

/** 几格分这么高：按车程长短分，太短的也留够写头尾两行站名 */
function share(spans: number[], least: number[], room: number): number[] {
  const tight = spans.map(() => false)
  for (;;) {
    const free = room - least.reduce((a, x, i) => a + (tight[i] ? x : 0), 0),
      k =
        free /
        Math.max(
          0.001,
          spans.reduce((a, x, i) => a + (tight[i] ? 0 : x), 0),
        ),
      low = spans.findIndex((x, i) => !tight[i] && x * k < least[i])
    if (low < 0) return spans.map((x, i) => (tight[i] ? least[i] : x * k))
    tight[low] = true
  }
}

/** 场馆叫什么；和车站重名的写全称，像五棵松 */
function hallOf(v: View): string {
  const { name, full } = model.venue(v.scenario.venue)
  return model.packs.networks[v.scenario.service].stations.some((x) => x.n === name) ? full : name
}
/** 一格一格从上往下摆 */
function stack(panels: Panel[], v: View, go: Go, top: number, h: number): Slot[] {
  const bus = !go && v.shuttle,
    // 窗口矮、线又多：边和缝都收一收
    slim = (panels.length + (bus ? 1 : 0)) * 54 + (go ? 40 : 0) > h,
    pad = slim ? 4 : 7,
    // 行程图里，换乘、走路在两格中间，要看得出斜着走过去
    gap = (slim ? 6 : 10) + (go ? 2 : 0),
    walk = gap * 2,
    end = (key: string, name: string, pre: number) => ({
      q: { key, span: 0, pad: 0, end: name },
      pre,
      big: 1,
      least: 0,
    })
  const list: { q: Omit<Slot, 'top' | 'k'>; pre: number; big: number; least: number }[] = panels.map((p, i) => ({
    q: { key: p.key, span: p.span, pad, p, leg: !!go },
    pre: i ? gap : go ? walk : 0,
    // 头一条是门口最忙的，给它多一点
    big: go || i || panels.length > 3 ? 1 : 1.7,
    least: go ? 17 : 44,
  }))
  if (go) {
    list.unshift(end('from', hallOf(v), 0))
    const home = model.packs.networks[v.scenario.service].stations[go.d].n
    if (go.plan.off !== go.d) list.push(end('to', `${placeText(home)}一带`, walk))
  }
  // 接驳车几个站的名字都要写得下
  const low = bus ? Math.max(bus.stops.length * BERTH + 4, Math.min(84, h * 0.16)) : 0
  if (bus) list.push({ q: { key: 'bus', span: 1, pad }, pre: gap, big: 0, least: low })
  const room = h - list.reduce((a, x) => a + x.pre + x.q.pad * 2, 0),
    each = (room - low) / panels.length,
    tall = share(
      list.map((x) => x.q.span * x.big),
      list.map((x) => (x.q.p ? Math.min(x.least, each) : x.least)),
      room,
    )
  let y = top
  return list.map((x, i) => {
    y += x.pre + x.q.pad
    const q: Slot = { ...x.q, top: y, k: x.q.span ? tall[i] / x.q.span : 0 }
    if (bus && q.key === 'bus') q.berths = berthsOf(bus.stops, tall[i])
    y += tall[i] + x.q.pad
    return q
  })
}
/** 接驳车各站照车程往下排，挤在一起的让开一行字，名字和人数才都写得下 */
function berthsOf(stops: ShuttleStopPlan[], h: number): Map<number, number> {
  const list = [...stops].sort((a, b) => a.driveMin - b.driveMin),
    at = list.map((x) => (x.driveMin / list[list.length - 1].driveMin) * h)
  at.forEach((y, i) => (at[i] = Math.max(y, (at[i - 1] ?? 0) + BERTH)))
  for (let i = at.length - 1, y = h; i >= 0; i--, y -= BERTH) at[i] = Math.min(at[i], y)
  return new Map(list.map((x, i) => [x.stop, at[i]]))
}

/** 鼠标或手指停在哪趟车上：s 是地铁，b 是接驳车 */
interface Aim {
  s?: Str
  b?: BusRun
  q: Slot
  x: number
  y: number
}
const aim = signal<Aim | null>(null)
let find: ((x: number, y: number) => void) | null = null
/** 时间轴收到的指针挪动转过来：看停在哪趟车、哪一站上。null 是走开了 */
export function pointAt(at: Pt | null) {
  if (at && find) find(at[0], at[1])
  else {
    aim.value = null
    hover.value = -1
  }
}

export function Runs({ f, top, h }: { f: Frame; top: number; h: number }) {
  const v = drawn.value,
    x = riders.value
  if (!v) return null
  if (v !== shown.value) return <Drawn f={f} top={top} h={h} v={v} flow={drawnFlow.value} />
  // 换了设定先留着旧图，等新的人数算好一起换，线不会先细一下再粗回来
  const cur = x && (x.v === v || x.v.scenario.venue === v.scenario.venue) ? x : { v, f: null }
  return <Drawn f={f} top={top} h={h} v={cur.v} flow={cur.f} />
}

function Drawn({ f, top, h, v, flow }: { f: Frame; top: number; h: number; v: View; flow: Flow | null }) {
  const go = tripIn(v),
    lines = linesIn(v),
    tight = small.value
  const panels = useMemo(
    () => (go ? tripPanels(model, v, go.plan) : panelsOf(model, v, lines)),
    [v, go?.plan, lines.join()],
  )
  const slots = useMemo(() => stack(panels, v, go, top, h), [panels, go?.plan, v, top, h])

  // 指针在图上：先认车，离哪条斜线近就是哪趟；再认站，地图上跟着圈出来
  useEffect(() => {
    find = (x, y) => {
      let best: Aim | null = null,
        near = 7
      const t = timeAt(f, x)
      if (t >= f.t0 && t <= f.t1)
        for (const q of slots) {
          if (y < q.top - q.pad || y > bottom(q) + q.pad) continue
          for (const b of q.berths ? v.shuttle!.runs : []) {
            const d = away(x, y, f.x(b.dep), q.top, f.x(b.arr), q.top + q.berths!.get(b.stop)!)
            if (d < near) {
              near = d
              best = { b, q, x, y }
            }
          }
          for (const s of q.p?.strs ?? []) {
            const p = pathOf(s.stops)
            for (let i = 0; i + 1 < p.length; i++) {
              if (p[i + 1][0] < t - 6 || p[i][0] > t + 6) continue
              const d = away(x, y, f.x(p[i][0]), rowY(q, p[i][1]), f.x(p[i + 1][0]), rowY(q, p[i + 1][1]))
              if (d < near) {
                near = d
                best = { s, q, x, y }
              }
            }
          }
        }
      aim.value = best
      let row = -1,
        gap = 7
      for (const q of slots)
        for (const [station, at] of q.berths ?? q.p?.rows.map((r) => [r.station, r.y * q.k] as const) ?? []) {
          const d = Math.abs(q.top + at - y)
          if (d < gap) {
            gap = d
            row = station
          }
        }
      if (row !== hover.peek()) hover.value = row
    }
    // 手指抬起来说明还留着，点到别处再收
    const off = (e: PointerEvent) => (e.target as Element).closest('.tl-box') || pointAt(null)
    addEventListener('pointerdown', off)
    return () => {
      find = null
      pointAt(null)
      removeEventListener('pointerdown', off)
    }
  }, [slots, f, v])

  return (
    <div class="tl-runs">
      <Sheet f={f} slots={slots} v={v} flow={flow} trip={!!go} foot={top + h + AXIS} />
      <Words f={f} slots={slots} v={v} go={go} foot={top + h + AXIS}>
        <Veil f={f} top={top} h={h} />
      </Words>
      <Live f={f} slots={slots} v={v} flow={flow} foot={top + h + AXIS} />
      {!tight &&
        slots.map(
          (q) => q.p && <Chip key={q.key} line={q.p.line} top={q.top - q.pad} fixed={!!go || panels.length < 2} />,
        )}
      <Tip f={f} v={v} flow={flow} />
    </div>
  )
}
/** 点到线段有多远 */
function away(x: number, y: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0,
    dy = y1 - y0,
    u = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(x - x0 - u * dx, y - y0 - u * dy)
}

/** 不随播放变的一层：底、站线、每一趟车 */
function Sheet({
  f,
  slots,
  v,
  flow,
  trip,
  foot,
}: {
  f: Frame
  slots: Slot[]
  v: View
  flow: Flow | null
  trip: boolean
  foot: number
}) {
  return useMemo(() => {
    const { w, left, right, t0, t1, x } = f,
      x1 = w - right
    const ticks: number[] = []
    for (let t = Math.ceil(t0 / 10) * 10; t <= t1; t += 10) ticks.push(t)
    const y0 = slots[0]?.top ?? 0
    return (
      <svg class="tl-sheet" width={w} height={foot} aria-hidden="true">
        <defs>
          <clipPath id="tl-clip">
            <rect x={left} y={0} width={Math.max(0, x1 - left)} height={foot} />
          </clipPath>
        </defs>
        {slots.map((q) => q.p && <Ground key={q.key} q={q} f={f} v={v} />)}
        {slots.map(
          (q) =>
            q.key === 'bus' && (
              <rect
                key="bus"
                x={left}
                width={x1 - left}
                y={q.top - q.pad}
                height={bottom(q) - q.top + q.pad * 2}
                class="tl-ground"
              />
            ),
        )}
        {ticks.map((t) => (
          <line
            key={t}
            x1={x(t)}
            x2={x(t)}
            y1={y0 - (slots[0]?.pad ?? 0)}
            y2={foot - AXIS}
            class={t % 30 ? 'tl-ten' : 'tl-half-hour'}
          />
        ))}
        <g clip-path="url(#tl-clip)">
          {slots.map((q) => q.p && <Trains key={q.key} q={q} f={f} flow={flow} trip={trip} />)}
          {slots.map((q) => q.key === 'bus' && <Buses key="bus" q={q} f={f} v={v} />)}
        </g>
        {ticks
          .filter((t) => t % (w > 520 ? 30 : 60) === 0)
          .map((t) => (
            <text key={t} x={x(t)} y={foot - 4} class="tl-tick" text-anchor="middle">
              {hm(t)}
            </text>
          ))}
      </svg>
    )
  }, [f, slots, v, flow, trip, foot])
}

/** 底色：还有车的地方抬高一档，末班过后是黑的；延出来的一块是绿的 */
function Ground({ q, f, v }: { q: Slot; f: Frame; v: View }) {
  const { rows } = q.p!,
    x1 = f.w - f.right,
    y0 = q.top - q.pad,
    y1 = bottom(q) + q.pad
  const side = (k: 'last' | 'was'): Pt[] => {
    const at = (r: Row) => (r[k] < 0 ? f.left : Math.min(x1, Math.max(f.left, f.x(r[k])))),
      pts = rows.map((r): Pt => [at(r), yOf(q, r.y)])
    return [[pts[0][0], y0], ...pts, [pts[pts.length - 1][0], y1]]
  }
  const now = side('last'),
    old = side('was')
  return (
    <g>
      <rect x={f.left} y={y0} width={x1 - f.left} height={y1 - y0} class="tl-dark" />
      <path d={`${line([[f.left, y0], ...now, [f.left, y1]])}Z`} class="tl-ground" />
      {q.p!.olds.length > 0 && <path d={`${line([...old, ...[...now].reverse()])}Z`} class="tl-more" />}
      {[...namesOf(q, v)].map((i) => (
        <line
          key={i}
          x1={f.left}
          x2={x1}
          y1={yOf(q, rows[i].y)}
          y2={yOf(q, rows[i].y)}
          class={`tl-st${rows[i].rank ? '' : ' is-home'}`}
        />
      ))}
    </g>
  )
}

/** 线有多粗：车上多少散场观众。各条线用一把尺，才比得出哪趟挤 */
const thick = (n: number) => (1.3 + n / 430) * (small.value ? 0.7 : 1)
/** 车：没有散场观众的只画一根细灰线；有的那几站加粗，人下完就又细回去 */
function Trains({ q, f, flow, trip }: { q: Slot; f: Frame; flow: Flow | null; trip: boolean }) {
  const p = q.p!,
    at = (pts: [number, number][]) => line(pts.map(([t, r]): Pt => [f.x(t), rowY(q, r)])),
    near = p.strs.filter((s) => s.stops[s.stops.length - 1][0] >= f.t0 && s.stops[0][1] <= f.t1)
  /** 这一段是不是末班走的 */
  const isLast = (s: Str, i: number) =>
    p.edges.some(
      (e) =>
        e.trip === s.trip &&
        e.from === s.from &&
        [s.stops[i][2], s.stops[i + 1][2]].every((r) => e.pts.some((x) => x[1] === r)),
    )
  // 颜色、粗细一样的画成一笔
  const fat = new Map<string, string>()
  if (flow && !trip)
    for (const s of near) {
      const kind = Array.from(aboard(flow, s), (n, i) =>
        n < 1
          ? ''
          : `${isLast(s, i) ? 'is-last' : s.extra ? 'is-extra' : ''}|${(Math.round(thick(n) * 2.5) / 2.5).toFixed(1)}`,
      )
      for (let i = 0; i < kind.length; i++) {
        const a = i,
          k = kind[i]
        while (kind[i + 1] === k) i++
        if (k) fat.set(k, (fat.get(k) ?? '') + at(pathOf(s.stops.slice(a, i + 2))))
      }
    }
  return (
    <g>
      <path
        d={near
          .filter((s) => !s.extra)
          .map((s) => at(pathOf(s.stops)))
          .join('')}
        class="tl-thin"
      />
      <path
        d={near
          .filter((s) => s.extra)
          .map((s) => at(pathOf(s.stops)))
          .join('')}
        class="tl-thin is-extra"
      />
      <path d={p.olds.map((e) => at(e.pts)).join('')} class="tl-old" />
      <g class="tl-on">
        {[...fat]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, d]) => {
            const [cls, w] = k.split('|')
            return <path key={k} d={d} class={cls} stroke-width={w} />
          })}
      </g>
      <path d={p.olds.map((e) => at(e.pts)).join('')} class="tl-old is-over" />
      <path d={p.edges.map((e) => at(e.pts)).join('')} class="tl-edge" />
    </g>
  )
}

/** 接驳车：从场馆门口直接开出去，不看末班 */
function Buses({ q, f, v }: { q: Slot; f: Frame; v: View }) {
  const runs = v.shuttle!.runs.map((r) => driveOf(f, q, r))
  return (
    <g class="tl-bus">
      <path d={runs.map(line).join('')} />
      <path d={runs.map(([, b]) => `M${b.join(' ')}h0`).join('')} class="is-there" />
    </g>
  )
}
const driveOf = (f: Frame, q: Slot, r: BusRun): Pt[] => [
  [f.x(r.dep), q.top],
  [f.x(r.arr), q.top + q.berths!.get(r.stop)!],
]

/** 此刻以后的车蒙上一层。颜色和黑的地方一样，所以黑的还是黑的 */
function Veil({ f, top, h }: { f: Frame; top: number; h: number }) {
  const { left, right, w, x } = f,
    now = !overview.value
  return (
    <div
      class="tl-mask"
      style={{ left: `${left}px`, width: `${w - left - right}px`, top: `${top}px`, height: `${h}px` }}
    >
      <div
        class={`tl-veil${now ? ' is-on' : ''}`}
        style={{ transform: `translateX(${Math.max(0, x(now ? clock.value : f.t1) - left)}px)` }}
      />
    </div>
  )
}

/** 哪几行写站名：先场馆站和漏人最多的那站，再写两头，再照漏了多少人、是不是换乘站往下排，挤不下的不写。
 *  右边的人数跟着站名走，不会有数没名 */
function namesOf(q: Slot, v: View): Set<number> {
  const rows = q.p!.rows,
    lost = rows.map((r) => (v.stranded[r.station] >= 10 ? v.stranded[r.station] : 0)),
    worst = Math.max(1, ...lost),
    turn = (i: number) => {
      const { rank } = rows[i]
      if (!rank || (q.leg && rank === 1)) return 0
      return lost[i] === worst ? 1 : rank === 1 ? 2 : lost[i] ? 3 : rank + 2
    },
    out: number[] = []
  for (const i of rows.map((_, i) => i).sort((a, b) => turn(a) - turn(b) || lost[b] - lost[a] || a - b))
    if (out.every((j) => Math.abs(rows[j].y - rows[i].y) * q.k >= LINE)) out.push(i)
  return new Set(out)
}

type Go = ReturnType<typeof tripIn>
/** 字：站名、末班时刻、行程的几个时刻。写在蒙层上面，没放到的也看得清；压着车线的字拿底色描一圈边，
 *  边在蒙层底下，跟着底色一起暗。children 就是蒙层 */
function Words({
  f,
  slots,
  v,
  go,
  foot,
  children,
}: {
  f: Frame
  slots: Slot[]
  v: View
  go: Go
  foot: number
  children: ComponentChildren
}) {
  const [under, over] = useMemo(() => {
    const { left, right, w } = f,
      S = model.packs.networks[v.scenario.service].stations,
      name = (i: number) => placeText(S[i].n),
      y0 = slots[0]?.top ?? 0,
      paper = new Paper(left + 2, y0 - 22, w - right - 2, foot - AXIS + 5),
      // 晚一分钟走会断在哪一换
      miss = go && missOf(model.network(v.scenario), go.plan, go.at + 1),
      rides = slots.filter((q) => q.p),
      way = go && wayIn(f, slots, v, go, miss, paper, name),
      // 断掉的那一程不写末班，红字里已经说了几点
      ends = rides.flatMap((q, i) => (miss?.leg === i ? [] : endsOf(q, f, name, paper, !!go))),
      caps = ends.map((x, i) => <Cap key={i} {...x} />)
    return [
      <svg class="tl-halo" width={w} height={foot} aria-hidden="true">
        {caps}
      </svg>,
      <svg class="tl-words" width={w} height={foot} role="img" aria-label={inWords(slots, v, go, name)}>
        {rides.some((q) => q.p!.rows.some((r) => v.stranded[r.station] >= 1)) && (
          <text x={w} y={y0 - 13} class="tl-head-n" text-anchor="end">
            {w < 640 ? '赶不上' : '去这站赶不上（人）'}
          </text>
        )}
        {way}
        {slots.map((q, i) =>
          q.p ? (
            <Names
              key={q.key}
              q={q}
              f={f}
              v={v}
              above={go ? slots[i - 1] : undefined}
              below={go ? slots[i + 1] : undefined}
            />
          ) : q.end ? (
            <text key={q.key} x={left - 9} y={q.top + 4} text-anchor="end" class="tl-name is-home">
              {cut(q.end, w)}
            </text>
          ) : (
            <Stops key={q.key} q={q} f={f} v={v} />
          ),
        )}
        {caps}
      </svg>,
    ]
  }, [f, slots, v, go?.plan, foot])
  return (
    <>
      {under}
      {children}
      {over}
    </>
  )
}
/** 给听屏幕的人：图上要紧的几个时刻说成话 */
function inWords(slots: Slot[], v: View, go: Go, name: (i: number) => string): string {
  const by = (i: number) => model.packs.networks[v.scenario.service].lines[i].n
  if (go)
    return `最晚 ${hm(go.at)} 走出场馆，${go.plan.legs.map((l) => `${hm(l.dep)} 坐${afterText(by(l.line))}`).join('，')}，${hm(go.plan.arrive)} 到${name(go.d)}`
  return slots
    .flatMap((q) =>
      q.p ? [`${lineText(by(q.p.line))}末班${q.p.ends.map((e) => `，${hm(e.at)} 往${name(e.to)}`).join('')}`] : [],
    )
    .join('。')
}
const cut = (n: string, w: number) => {
  const max = w < 640 ? 6 : 8
  return n.length > max ? `${n.slice(0, max - 1)}…` : n
}

function goTo(d: number) {
  selected.value = d
  // 手机上片区的站牌从底下盖上来，图往上让
  if (small.peek()) bring('.tl-box', 'start')
}
/** 左边的一个站名，点一下就看去那里怎么坐 */
function Name({ f, v, d, y, cls }: { f: Frame; v: View; d: number; y: number; cls: string }) {
  const to = v.demand[d] > 0
  return (
    <text
      x={f.left - 9}
      y={y + 4}
      text-anchor="end"
      class={`tl-name ${cls}${to ? ' is-link' : ''}`}
      onPointerDown={to ? (e) => e.stopPropagation() : undefined}
      onClick={to ? () => goTo(d) : undefined}
    >
      {cut(placeText(model.packs.networks[v.scenario.service].stations[d].n), f.w)}
    </text>
  )
}
/** 一格的站名。行程图里上一程的下车站和下一程的上车站是一个站，只在中间写一次 */
function Names({ q, f, v, above, below }: { q: Slot; f: Frame; v: View; above?: Slot; below?: Slot }) {
  const { rows } = q.p!,
    show = namesOf(q, v),
    n = rows.length - 1,
    same = (a?: Slot, b?: Slot) => !!a?.p && !!b?.p && a.p.rows[a.p.rows.length - 1].station === b.p.rows[0].station
  return (
    <>
      {rows.map((r, i) =>
        !show.has(i) || (!i && same(above, q)) ? null : (
          <Name
            key={i}
            f={f}
            v={v}
            d={r.station}
            y={i === n && same(q, below) ? (bottom(q) + below!.top) / 2 : yOf(q, r.y)}
            cls={r.rank === 0 ? 'is-home' : r.rank < 2 || v.stranded[r.station] >= 10 ? 'is-key' : ''}
          />
        ),
      )}
    </>
  )
}

/** 「23:12 末班，往瀛海」写在黑的那块里，挨着末班开出场馆站的地方；延时以前几点断的，写在绿的那块里，挨着虚线 */
function endsOf(q: Slot, f: Frame, name: (i: number) => string, paper: Paper, slim: boolean): Said[] {
  const { rows, ends, olds } = q.p!
  /** 高 h 的字，中线在 y，碰到的几行里末班最早和最晚到哪 */
  const reach = (y: number, k: 'last' | 'was', h = H): [number, number] => {
    const t = rows.flatMap((r, i) => {
      const a = yOf(q, r.y),
        z = rows[i + 1]
      if (Math.abs(a - y) <= h / 2 + 1) return [r[k]]
      return z && a < y && yOf(q, z.y) > y ? [r[k], z[k]] : []
    })
    const at = t.map((x) => (x < 0 ? f.left : f.x(x)))
    return [Math.min(...at), Math.max(...at)]
  }
  /** 离场馆站 d 行字的地方，不出这一格 */
  const row = (e: { row: number; up: boolean }, d: number, h = H) =>
    Math.min(
      bottom(q) + q.pad - h / 2 - 1,
      Math.max(q.top - q.pad + h / 2 + 1, yOf(q, rows[e.row].y) + (e.up ? -1 : 1) * (d * H + (h - H) / 2)),
    )
  const out: Said[] = []
  for (const e of [...ends].sort((a, b) => a.at - b.at)) {
    const put = (text: string[], ds: number[]) => {
      const at = paper.write(text, 12.5, (w, h) =>
        ds
          .map((d): Pt => {
            const y = row(e, d, h)
            return [Math.max(reach(y, 'last', h)[1] + 9, Math.min(f.x(e.at) + 9, f.w - f.right - w - 4)), y]
          })
          // 右边写不全的不算有地方，换个写法或者写到线的左边
          .filter(([x]) => x + w <= f.w - f.right),
      )
      return !!at && !!out.push(at)
    }
    /** 黑的地方写不下，压在末班前面；挨着的得是这个方向自己的末班。格子太矮就不写了，压着看不清 */
    const over = (text: string[]) => {
      if (bottom(q) - q.top < 40) return
      const at = paper.write(text, 12.5, (w) =>
        [3, 4, 2.2, 5, 1.5, 1]
          .map((d): Pt => [reach(row(e, d), 'last')[0], row(e, d)])
          .filter(([x]) => x >= f.x(e.at) - 2)
          .map(([x, y]): Pt => [x - 8 - w, y]),
      )
      // 整块字都落在绿的里头，边才描绿的
      if (at) out.push({ ...at, cls: at.x > reach(at.y - 4.5, 'was')[1] ? 'is-on is-green' : 'is-on' })
    }
    const when = `${hm(e.at)} 末班`,
      to = `往${name(e.to)}`,
      all = [0.6, 1, 1.5, 2.1, 2.8, 3.6, 4.6]
    if (slim) put([when], all)
    // 先往它开去的那边找地方，一行不行就两行；再写到场馆站另一边
    else
      put([`${when}，${to}`], all) ||
        put([when, to], all) ||
        put([`${when}，${to}`], [-0.6, -1]) ||
        put([when], all) ||
        over([when])
  }
  for (const e of ends) {
    const t = olds
      .find((x) => x.up === e.up)
      ?.pts.filter(([, r]) => r === e.row)
      .pop()?.[0]
    if (t == null) continue
    const at = paper.write([`原先 ${hm(t)}`], 12, (w) =>
      [1.2, 1.7, 2.3, 3, 4, 5, 0.7]
        .map((d): Pt => {
          const y = row(e, d)
          return [reach(y, 'was')[1] + 7, y]
        })
        .filter(([x, y]) => x + w + 5 <= reach(y, 'last')[0]),
    )
    if (at) out.push({ ...at, cls: 'is-old is-green' })
  }
  return out
}

/** 接驳车那一格的站名和各送走多少人 */
function Stops({ q, f, v }: { q: Slot; f: Frame; v: View }) {
  const n = new Map<number, number>()
  for (const r of v.shuttle!.runs) n.set(r.stop, (n.get(r.stop) ?? 0) + r.riders)
  return (
    <g>
      <text x={f.left - 9} y={q.top + 4} text-anchor="end" class="tl-name is-home">
        {hallOf(v)}
      </text>
      <text x={f.w} y={q.top + 4} text-anchor="end" class="tl-head-n is-bus">
        {f.w < 640 ? '送走' : '接驳车送走'}
      </text>
      {[...q.berths!].map(([stop, y]) => (
        <g key={stop}>
          <Name f={f} v={v} d={stop} y={q.top + y} cls="is-key" />
          <text x={f.w} y={q.top + y + 4} text-anchor="end" class="tl-n is-bus">
            {about(n.get(stop) ?? 0)}
          </text>
        </g>
      ))}
    </g>
  )
}

/** 最晚的坐法，从场馆一条白线穿到家；红的是晚一分钟走，看断在哪一换 */
function wayIn(
  f: Frame,
  slots: Slot[],
  v: View,
  go: NonNullable<Go>,
  miss: Miss | null,
  paper: Paper,
  name: (i: number) => string,
) {
  const { x } = f,
    { plan, at } = go,
    net = model.network(v.scenario),
    legs = slots.filter((q) => q.p),
    from = slots[0],
    to = slots[slots.length - 1]
  const ride = (l: Leg, q: Slot): Pt[] => {
    const s = q.p!.strs.find((z) => z.trip === l.trip && z.stops[0][1] === l.dep)
    return s ? pathOf(s.stops).map(([t, r]): Pt => [x(t), rowY(q, r)]) : []
  }
  const pts = wayOf(plan.legs, at, plan.walk)
  function wayOf(rode: Leg[], out: number, walk: number): Pt[] {
    const r: Pt[] = [[x(out), from.top]]
    let t = out + walk
    rode.forEach((l, i) => {
      r.push([x(t), legs[i].top], ...ride(l, legs[i]))
      const next = plan.legs[i + 1]
      t = l.arr + (next ? changeOf(net, l, next) : 0)
    })
    return r
  }
  if (to.end && to !== from) pts.push([x(plan.arrive), to.top])
  /** 在这行字的高度上，白线最右到哪：字要让开它 */
  const past = (y: number, h: number) =>
    Math.max(
      ...pts.slice(1).map(([x1, y1], i) => {
        const [x0, y0] = pts[i],
          u = y1 > y0 ? Math.min(1, (y + h / 2 - y0) / (y1 - y0)) : 1
        return y1 < y - h / 2 || y0 > y + h / 2 ? 0 : x0 + (x1 - x0) * u
      }),
    )
  const lost: Pt[] = miss ? [...wayOf(miss.rode, at + 1, plan.walk), [x(miss.at), legs[miss.leg].top]] : []

  // 时刻：没接上的先写，再写出发、到家、每次上车；写不下就换短的
  const put = (tries: string[][], cls: string, spots: (w: number, h: number) => Pt[]) => {
    for (const text of tries) {
      const at = paper.write(text, 12.5, spots)
      if (at) return { ...at, cls }
    }
    return null
  }
  const S = legs.map((q) => q.top),
    end = pts[pts.length - 1],
    home = hm(plan.arrive)
  const words = [
    miss &&
      put(
        [
          [`${hm(miss.at)} 才到，${hm(miss.gone)} 的末班已经开走`],
          [`${hm(miss.at)} 才到，`, `${hm(miss.gone)} 的末班已经开走`],
          [`${hm(miss.gone)} 末班`, '已经开走'],
        ],
        'is-way is-miss',
        (_, h) =>
          [16, 30, -14, 44].map((d): Pt => {
            const y = S[miss.leg] + d + (Math.sign(d) * (h - H)) / 2
            return [Math.max(x(miss.at) + 7, past(y, h) + 10), y]
          }),
      ),
    put([[`${hm(at)} 走出${hallOf(v)}`]], 'is-way', (w) => [
      [x(at) + 9, from.top - 8],
      [x(at) - 9 - w, from.top],
    ]),
    put([[`${home} 到${to.end ? '' : name(go.d)}`], [`${home} 到`]], 'is-way', (w) => [
      [end[0] + 10, end[1]],
      [end[0] + 10, end[1] - 12],
      [end[0] - 11 - w, end[1] - 1],
    ]),
    ...plan.legs.map((l, i) =>
      put([[hm(l.dep)]], 'is-way', () => [
        [x(l.dep) + 5, S[i] - 9],
        [x(l.dep) + 14, S[i] + 9],
      ]),
    ),
  ]
  return (
    <g>
      <path d={line(lost)} class="tl-late" />
      <path d={line(pts)} class="tl-way-case" />
      <path d={line(pts)} class="tl-way" />
      {plan.legs.map((l, i) => (
        <rect key={i} x={x(l.dep) - 3.5} y={S[i] - 3.5} width={7} height={7} class="tl-way-stop" />
      ))}
      <rect x={end[0] - 5} y={end[1] - 5} width={10} height={10} class="tl-way-home" />
      {miss && <path d={`M${x(miss.at)} ${S[miss.leg] - 7}v14`} class="tl-cutoff" />}
      {words.map((z, i) => z && <Cap key={i} {...z} />)}
    </g>
  )
}

/** 点画多大：看车最多的那一刻，两个点平均隔几像素。挤就缩一缩，免得糊成一串；再挤也留六成，看得见在走 */
function dotOf(q: Slot): number {
  const { strs } = q.p!,
    most = Math.max(
      1,
      ...strs.map(
        ({ stops: [[, t]] }) => strs.filter((z) => z.stops[0][1] <= t && z.stops[z.stops.length - 1][0] > t).length,
      ),
    )
  return Math.min(1, Math.max(0.6, (bottom(q) - q.top) / most / 8))
}
const cumAt = (v: View, d: number, t: number) => {
  const n = v.strandedGrid.length / v.demand.length
  return t < v.t0 ? 0 : v.strandedGrid[d * n + Math.min(n - 1, Math.floor((t - v.t0) / v.gridStep))]
}
/** 跟着时间动的一层：车走到哪了，各站到此刻已经多少人赶不上 */
function Live({ f, slots, v, flow, foot }: { f: Frame; slots: Slot[]; v: View; flow: Flow | null; foot: number }) {
  const { w, right, x } = f,
    now = !overview.value,
    t = clock.value,
    x1 = w - right,
    room = w < 640 ? 0 : 34
  const names = useMemo(
      () => new Map(slots.flatMap((q) => (q.p ? [[q.key, namesOf(q, v)] as const] : []))),
      [slots, v],
    ),
    dots = useMemo(() => new Map(slots.flatMap((q) => (q.p ? [[q.key, dotOf(q)] as const] : []))), [slots]),
    on = useMemo(
      () => new Map(flow ? slots.flatMap((q) => q.p?.strs.map((s) => [s, aboard(flow, s)] as const) ?? []) : []),
      [slots, flow],
    )
  // 条的长短只在图上这几站之间比；加了对策也用原来那把尺，看得出短了多少
  const most = useMemo(() => {
    const s = (base.value ?? v).stranded
    return Math.max(20, ...slots.flatMap((q) => q.p?.rows.map((r) => s[r.station]) ?? []))
  }, [v, base.value, slots])
  return (
    <svg class="tl-live" width={w} height={foot} aria-hidden="true">
      {slots.map((q, qi) => {
        if (!q.p) return null
        const show = names.get(q.key)!,
          next = slots[qi + 1]?.p?.rows[0].station,
          k = dots.get(q.key)!
        return (
          <g key={q.key}>
            {q.p.rows.map((r, i) => {
              const n = now ? cumAt(v, r.station, t) : v.stranded[r.station]
              // 行程图里同一个换乘站上下各有一行，只在下一格写
              if (n < 1 || (i === q.p!.rows.length - 1 && next === r.station)) return null
              const y = yOf(q, r.y)
              return (
                <g key={i}>
                  {room > 0 && (
                    <rect x={x1 + 6} y={y - 1.5} width={Math.max(1.5, (n / most) * room)} height={3} class="tl-lost" />
                  )}
                  {n >= 10 && show.has(i) && (
                    <text x={w} y={y + 4} text-anchor="end" class="tl-n">
                      {about(n)}
                    </text>
                  )}
                </g>
              )
            })}
            {now &&
              t <= f.t1 &&
              q.p.strs.map((s) => {
                const at = whereAt(s, t)
                if (!at) return null
                const n = on.get(s)?.[at.leg] ?? 0
                // 挤的时候，没有散场观众的车不点
                if (n < 1 && k < 0.8) return null
                return (
                  <circle
                    key={`${s.trip}|${s.from}`}
                    cx={x(t)}
                    cy={rowY(q, at.row)}
                    r={(n < 1 ? 2 : 3 + n / 550) * k}
                    stroke-width={1.5 * k}
                    class={n < 1 ? 'tl-dot is-empty' : 'tl-dot'}
                  />
                )
              })}
          </g>
        )
      })}
      {now &&
        slots.map(
          (q) =>
            q.key === 'bus' &&
            v.shuttle!.runs.map((r, i) => {
              if (t < r.dep || t > r.arr) return null
              const y = q.top + (q.berths!.get(r.stop)! * (t - r.dep)) / (r.arr - r.dep)
              return <circle key={i} cx={x(t)} cy={y} r={2.2} class="tl-dot is-bus" />
            }),
        )}
      {hover.value >= 0 && slots.map((q) => q.p && <Aimed key={q.key} q={q} f={f} d={hover.value} />)}
    </svg>
  )
}
/** 地图上指着哪一站，图上就把那一行点亮，写上末班几点到 */
function Aimed({ q, f, d }: { q: Slot; f: Frame; d: number }) {
  const r = q.p!.rows.find((z) => z.station === d)
  if (!r || aim.value) return null
  const y = yOf(q, r.y),
    S = model.packs.networks[shown.value!.scenario.service].stations,
    name = cut(placeText(S[d].n), f.w),
    say = r.last < 0 ? '没有车' : `末班 ${hm(r.last)} 到`,
    ex = r.last < 0 ? f.left : Math.min(f.w - f.right, f.x(r.last)),
    nw = long(name, 12.5) + 12,
    sw = long(say, 12.5) + 12,
    sx = Math.min(f.w - f.right - sw, ex + 6)
  return (
    <g>
      <line x1={f.left} x2={ex} y1={y} y2={y} class="tl-aim" />
      <rect x={f.left - 3 - nw} y={y - 9} width={nw} height={18} class="tl-aim-box" />
      <text x={f.left - 9} y={y + 4.5} text-anchor="end" class="tl-aim-t">
        {name}
      </text>
      <rect x={sx} y={y - 9} width={sw} height={18} class="tl-aim-box" />
      <text x={sx + 6} y={y + 4.5} class="tl-aim-t">
        {say}
      </text>
    </g>
  )
}

/** 指着一趟车：几点从哪开、往哪、车上约多少散场观众 */
function Tip({ f, v, flow }: { f: Frame; v: View; flow: Flow | null }) {
  const a = aim.value
  if (!a) return null
  const { q, x, y } = a,
    pack = model.packs.networks[v.scenario.service],
    name = (i: number) => placeText(pack.stations[i].n)
  const train = (s: Str): [Pt[], string, string] => {
    const { rows, line: l } = q.p!,
      { stops } = model.network(v.scenario).trips[s.trip],
      // 说它从场馆站几点开；换乘线和行程图，说画出来的头一站
      door = s.stops.filter((z, i) => i + 1 < s.stops.length && !rows[z[2]].rank).pop() ?? s.stops[0],
      t = Math.min(s.stops[s.stops.length - 1][0], Math.max(s.stops[0][1], timeAt(f, x))),
      leg = whereAt(s, t)?.leg ?? 0,
      n = flow && aboard(flow, s)[leg]
    return [
      pathOf(s.stops).map(([m, r]): Pt => [f.x(m), rowY(q, r)]),
      `${lineText(pack.lines[l].n)} ${hm(door[1])} 从${name(rows[door[2]].station)}开往${name(stops[stops.length - 1])}`,
      `${s.extra ? '加开的一班。' : ''}开到${bareText(name(rows[s.stops[leg + 1][2]].station))}，${n == null ? '车上多少人正在算' : n < 1 ? '车上没有散场观众' : `车上约 ${about(n)} 名散场观众`}`,
    ]
  }
  const bus = (b: BusRun): [Pt[], string, string] => [
    driveOf(f, q, b),
    `接驳车 ${hm(b.dep)} 从${hallOf(v)}开往${name(b.stop)}`,
    `${hm(b.arr)} 开到，车上约 ${about(b.riders)} 名散场观众`,
  ]
  const [pts, title, say] = a.s ? train(a.s) : bus(a.b!),
    d = line(pts),
    // 不压着它往前要走的那一截：往下开的写在上面，往上开的写在下面。手机上一律写在上面，手指才不挡着
    under = !small.value && a.s?.up,
    // 右边放得下放右边，不然放左边；两边都不够就靠右，露出站名
    w = Math.min(WIDE, Math.max(long(title, 14), long(say, 12.5)) + 24),
    left = x + 12 + w <= f.w ? x + 12 : x - 12 - w >= 0 ? x - 12 - w : f.w - w
  return (
    <>
      <svg class="tl-live" width={f.w} height={bottom(q) + q.pad} aria-hidden="true">
        <g clip-path="url(#tl-clip)">
          <path d={d} class="tl-way-case" />
          <path d={d} class={`tl-picked${a.s ? '' : ' is-bus'}`} />
        </g>
      </svg>
      <p
        class={`tl-tip${under ? '' : ' is-above'}`}
        style={{ left: `${left}px`, width: `${w}px`, top: `${under ? y + 12 : y - (small.value ? 26 : 10)}px` }}
      >
        <b>{title}</b>
        {say}
      </p>
    </>
  )
}

/** 线号牌：写进色块认线，点一下只看这条，再点回到几条一起看 */
function Chip({ line, top, fixed }: { line: number; top: number; fixed: boolean }) {
  const l = model.packs.networks[shown.value!.scenario.service].lines[line],
    on = look.value === l.n,
    cls = `tl-chip${darkOn(l.c) ? ' is-dark' : ''}`,
    style = { top: `${top}px`, background: l.c },
    say = on ? '回到几条线一起看' : `只看${afterText(l.n)}`
  return fixed && !on ? (
    <span class={cls} style={style}>
      {lineTag(l.n)}
    </span>
  ) : (
    <button
      class={cls}
      style={style}
      aria-pressed={on}
      aria-label={say}
      title={say}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => (look.value = on ? '' : l.n)}
    >
      {lineTag(l.n)}
    </button>
  )
}

/** 换着看：要紧的几条、全部要紧的，或者任意一条。手机上要紧的几条摆成一排，点着换 */
export function LinePick() {
  const v = shown.value
  if (!v) return null
  const pack = model.packs.networks[v.scenario.service],
    { main, all } = keyLines(v),
    rest = pack.lines.map((_, i) => i).filter((i) => !all.includes(i)),
    pick = (x: string) => {
      selected.value = -1
      look.value = x
    },
    tight = small.value,
    cur = tight && !look.value.replace(ALL, '') ? pack.lines[main[0]].n : look.value,
    go = tripIn(v)
  return (
    <div class="tl-pick">
      {tight &&
        all.map((i) => {
          const l = pack.lines[i]
          return (
            <button
              key={i}
              class="tl-pick-one"
              aria-pressed={!go && cur === l.n}
              aria-label={lineText(l.n)}
              onClick={() => pick(l.n)}
            >
              <i class={darkOn(l.c) ? 'is-dark' : ''} style={{ background: l.c }}>
                {lineTag(l.n)}
              </i>
            </button>
          )
        })}
      <label class="tl-pick-more">
        <span class="tl-pick-say">
          {go
            ? `去${placeText(pack.stations[go.d].n)}`
            : tight
              ? all.some((i) => pack.lines[i].n === cur)
                ? '别的线'
                : lineText(cur)
              : look.value === ALL
                ? '全部要紧的线'
                : look.value
                  ? `只看${afterText(look.value)}`
                  : main.length > 1
                    ? `要紧的 ${main.length} 条线`
                    : lineText(pack.lines[main[0]].n)}
        </span>
        <select aria-label="运行图看哪条线" value={go ? '-' : cur} onChange={(e) => pick(e.currentTarget.value)}>
          {go && <option value="-">去{placeText(pack.stations[go.d].n)}</option>}
          {!tight && <option value="">要紧的 {main.length} 条线</option>}
          {!tight && all.length > main.length && <option value={ALL}>全部要紧的线</option>}
          {[...all, ...rest].map((i) => (
            <option key={i} value={pack.lines[i].n}>
              {tight ? lineText(pack.lines[i].n) : `只看${afterText(pack.lines[i].n)}`}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
