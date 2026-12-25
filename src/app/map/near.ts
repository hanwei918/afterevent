/** 场馆近景的画法：看台、路上的人、队伍、没走成的人、列车、接驳车和站牌。
 *  人在哪里由 gate.ts 定，这里只管画；底下的街区由高德或 blocks.ts 画 */
import type { Network } from '../../engine/network.ts'
import type { Flow } from '../analysis/flow.ts'
import type { View } from '../state/view.ts'
import { doors } from '../live/doors.ts'
import { gateAt } from '../analysis/flow.ts'
import { night } from '../text/theme.ts'
import { about, darkOn, lineTag, placeText } from '../text/text.ts'
import { clock as hm } from '../../engine/network.ts'
import { RADIUS } from '../state/seen.ts'
import { cramped, lens, type Camera } from './camera.ts'
import { hit, type Box } from './angle.ts'
import { along, type Poly, type Pt } from './geo.ts'
import {
  CROWDED,
  HIDE,
  LANE,
  LOST,
  M,
  metersOf,
  onWay,
  rim,
  SEAT,
  settle,
  spotsFor,
  STAY,
  type Door,
  type Hall,
  type Last,
  type Scene,
  type Spots,
} from './gate.ts'

export const FONT = '"AE Num","AE Sans","PingFang SC","Microsoft YaHei",sans-serif'

/** 路上的人有明有暗，挤在一起也看得出是一个个人 */
const WHITES = ['#ffffff', night.ink, '#c8cfcd'],
  REDS = ['#ff625f', night.lost, '#d93c3a'],
  GREENS = ['#6ad7a1', night.bus, '#3ba473'],
  SEATS = ['#dfe4e1', '#c2cac8', '#9ba6a5'],
  /** 牌子上的红字，比点亮一点，深底上才读得清 */
  RED = '#ff6a66'

/** 线号小牌多宽 */
const TAG = 20
/** 一块站牌：站名，一个大数，下面一两行小字 */
export interface Sign {
  /** 第几个口 */
  door: number
  name: string
  /** 站上各条线：官方色，和线号；接驳车没有线号 */
  lines: { color: string; tag: string }[]
  count: string
  tone: 'ink' | 'lost' | 'bus'
  notes: { text: string; lost?: boolean }[]
  /** 站口有多少人，决定先写谁、突出谁 */
  size: number
}

/** 摆好的场景和眼下的结果是不是同一批站口 */
export const fits = (s: Pick<Scene, 'doors'>, v: Pick<View, 'gates' | 'shuttle'>): boolean =>
  s.doors.every((d, k) => (d.station < 0 ? !!v.shuttle : v.gates[k]?.station === d.station))

/** 场馆牌子上的那一行 */
export const stayText = (people: number) => (people >= 10 ? `约 ${about(people)} 人出来就没车了` : '')
/** 各站口此刻的牌子。whole 是整夜的结果：只说没走成的 */
export function signsAt(s: Scene, f: Flow, v: View, net: Network, lasts: Last[][], t: number, whole: boolean): Sign[] {
  const S = net.pack.stations,
    // 请高德找到了真站口，牌子上就写清是哪个口
    real = doors.peek()?.venue === v.scenario.venue ? doors.peek()!.of : {}
  return s.doors.map((d, k): Sign => {
    if (d.station < 0) {
      const i = Math.min(d.in.length - 1, Math.max(0, t - s.t0)),
        at = (a: Float32Array, x: number) => a[Math.min(a.length - 1, Math.max(0, Math.floor(x)))],
        wait = Math.max(0, at(d.out, i - d.walk) - at(d.in, i)),
        runs = v.shuttle!.runs,
        gone = runs.filter((r) => r.dep <= t).length,
        each = Math.round(v.shuttle!.riders / Math.max(1, runs.length))
      return {
        door: k,
        name: v.scenario.pickup ? `${v.scenario.pickup.name}，接驳车` : '接驳车',
        lines: [{ color: night.bus, tag: '' }],
        count: whole
          ? `送走约 ${about(v.shuttle!.riders)} 人`
          : wait >= 10
            ? `等车约 ${about(wait)} 人`
            : gone
              ? `已开走 ${gone} 趟`
              : '',
        tone: 'bus',
        notes: [{ text: whole ? `共 ${runs.length} 趟，每趟约 ${each} 人` : `每趟约 ${each} 人` }],
        size: wait * 0.6,
      }
    }
    const g = f.gates[k],
      x = whole
        ? { coming: 0, queue: 0, platform: 0, gone: g.gone[g.gone.length - 1], lost: g.lost[g.lost.length - 1] }
        : gateAt(f, g, t)
    // 停在队最长的那一刻，牌子和时间轴写同一个数
    if (!whole && Math.abs(t - v.gates[k].peakAt) < 1) x.queue = Math.max(x.queue, v.gates[k].peak)
    const lost = x.lost >= 10,
      queue = x.queue >= 10 && x.queue >= x.lost,
      // 坐的人多的几个方向里：先写下一个要开走的末班；有人没走成了，写人最多的那个方向已经开走的末班
      own = lasts[k].filter((l) => l.riders >= 0.06 * Math.max(1, lasts[k][0]?.riders ?? 0)),
      next = own.filter((l) => l.dep >= t).sort((a, b) => a.dep - b.dep)[0],
      past = own.find((l) => l.dep < t || whole),
      l = lost && !queue ? (past ?? next) : (next ?? past),
      notes: Sign['notes'] = [],
      /** 大字写哪一样：排队的，没走成的，都没有就写站台上和路上多的那边 */
      main = queue ? 'queue' : lost ? 'lost' : x.platform >= Math.max(10, x.coming) ? 'platform' : 'coming'
    if (queue && x.queue >= 200) notes.push({ text: `队伍排出约 ${about(metersOf(d, x.queue))} 米` })
    if (main === 'lost' && x.queue >= 50) notes.push({ text: `排队约 ${about(x.queue)} 人` })
    // 排队的站先说队有多长、末班几点；站台上的人不提，别把牌子写成一张表
    if (main !== 'platform' && !queue && x.platform >= 50) notes.push({ text: `站台上约 ${about(x.platform)} 人` })
    if (queue && lost) notes.push({ text: `约 ${about(x.lost)} 人没走成`, lost: true })
    if (l) notes.push({ text: `本站往${placeText(S[l.to].n)}末班 ${hm(l.dep)}${!whole && l.dep < t ? ' 已开走' : ''}` })
    return {
      door: k,
      name: [placeText(S[d.station].n), real[S[d.station].n]?.main].filter(Boolean).join(' '),
      lines: [...new Set(lasts[k].map((y) => y.line))].map((i) => ({
        color: net.pack.lines[i].c,
        tag: lineTag(net.pack.lines[i].n),
      })),
      count:
        main === 'queue'
          ? `排队约 ${about(x.queue)} 人`
          : main === 'lost'
            ? `约 ${about(x.lost)} 人没走成`
            : main === 'platform'
              ? `站台上约 ${about(x.platform)} 人`
              : x.coming >= 10
                ? `路上约 ${about(x.coming)} 人`
                : '',
      tone: main === 'lost' ? 'lost' : 'ink',
      notes,
      // 整夜没几个人去的站，不在画面里就不提
      size: v.gates[k].people < 0.02 * f.people ? 0 : x.queue + x.lost + 0.15 * x.platform + 0.05 * x.coming,
    }
  })
}

/** 牌子的大小：0 是别的站的，3 是突出的那个站的；画面小、挂不下时用中间两档，2 比 1 多一行没走成的 */
type Size = 0 | 1 | 2 | 3

export interface Train {
  /** 从车头到车尾的几个点，世界坐标 */
  body: Pt[]
  /** 末班车、载着散场观众的、别的车 */
  as: 'last' | 'full' | 'other'
}
export interface NearView {
  g: CanvasRenderingContext2D
  cam: Camera
  /** 场馆在哪，世界坐标 */
  at: Pt
  hall: Hall
  name: string
  /** 走出来时已经没车、还留在场馆里的有多少人 */
  stay: number
  scene: Scene | null
  signs: Sign[]
  trains: Train[]
  buses: { path: Poly; f: number; riders: number }[]
  t: number
  whole: boolean
  /** 0 是全城，1 是落到了场馆边上 */
  low: number
  /** 还没有人流流水时，看台上先坐多少个点 */
  seated: { seats: Float32Array; n: number } | null
  /** 全城视图里第 i 个座位在屏幕上的位置；此刻空着是 null */
  city: (i: number) => { x: number; y: number; s: number; lost: boolean } | null
  /** 场馆占着的画面，一圈凸的轮廓 */
  shape: Pt[]
  fixed: Fixed
  /** 标题、图例占着的地方 */
  busy: Box[]
  /** 画千舆数设备的那几个圈 */
  seen: boolean
}

/** 「回到全城」那个按钮占多宽 */
const BACK = 78
/** 场馆的牌子多高：只有名字的，加上出来就没车那一行的 */
const TALL = [28, 52]
/** 跟着镜头走、和几点无关的几样：场馆占着画面的哪一块，牌子写在哪，名字多宽，指北针在哪。街区的路名也要给它们让地方 */
export interface Fixed {
  hall: Box
  tag: Box
  name: number
  north: Pt
}
/** told 是「出来就没车」那一行到这一夜最后写成什么样，没有就是空的：一直留着它的地方，写出来的时候名字和按钮不跳 */
export function fixedOn(
  g: CanvasRenderingContext2D,
  cam: Camera,
  at: Pt,
  hall: Hall,
  name: string,
  told: string,
  busy: Box[],
): Fixed {
  const see = lens(cam)
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < 24; i++) {
    const a = (i / 12) * Math.PI,
      q = rim(hall, a)
    for (const up of [0, hall.roof]) {
      const [x, y] = see(at[0] + q * Math.cos(a) * M, at[1] + q * Math.sin(a) * M, up)
      l = Math.min(l, x)
      r = Math.max(r, x)
      t = Math.min(t, y)
      b = Math.max(b, y)
    }
  }
  g.font = `500 14px ${FONT}`
  const low = told ? Math.ceil(g.measureText(told).width) + 22 : 0
  g.font = `500 16px ${FONT}`
  const wide = Math.ceil(g.measureText(name).width) + 22,
    full = Math.max(wide + BACK, low),
    tall = TALL[+!!told],
    x0 = Math.round(Math.min(cam.w - full - 10, Math.max(10, (l + r - full) / 2))),
    box = (y: number): Box => [x0, y, x0 + full, y + tall],
    over = box(Math.round(t - 10 - tall)),
    // 写在看台上方，上方被占了就写在下面
    tag = over[1] >= 8 && !busy.some((q) => hit(over, q)) ? over : box(Math.round(Math.min(cam.h - tall - 8, b + 12))),
    x = cam.w - 40
  // 指北针在右上角；那里有标题、问答框、看台时往下让
  const y = [...busy, tag, [l, t, r, b] as Box]
    .sort((p, q) => p[1] - q[1])
    .reduce((v, q) => (hit([x - 26, v - 26, x + 26, v + 26], q) ? q[3] + 34 : v), 44)
  return { hall: [l, t, r, b], tag, name: wide, north: [x, y] }
}
/** 场馆牌子上，名字后面那个按钮放在哪：它的左边、正中 */
export const knobOf = ({ tag, name }: Fixed): Pt => [tag[0] + name, tag[1] + 14]
/** 把牌子整个挪过去，按钮正好落在 [x, y] */
export function hungAt(f: Fixed, [x, y]: Pt): Fixed {
  const [l, t, r, b] = f.tag,
    x0 = x - f.name,
    y0 = y - 14
  return { ...f, tag: [x0, y0, x0 + r - l, y0 + b - t] }
}
const smooth = (u: number) => {
  const x = Math.min(1, Math.max(0, u))
  return x * x * (3 - 2 * x)
}
/** 在不在一圈凸的轮廓里面。逐行记下左右两头，几千个人挨个问也不费事 */
export function within(shape: Pt[]): (x: number, y: number) => boolean {
  const top = Math.floor(Math.min(...shape.map((p) => p[1]))),
    rows = Math.ceil(Math.max(...shape.map((p) => p[1]))) - top + 1
  if (!(rows > 0 && rows < 9000)) return () => false
  const from = new Float32Array(rows).fill(Infinity),
    to = new Float32Array(rows).fill(-Infinity)
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length],
      [p, q] = a[1] < b[1] ? [a, b] : [b, a]
    for (let y = Math.ceil(p[1]); y <= q[1]; y++) {
      const x = p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1] || 1)
      from[y - top] = Math.min(from[y - top], x)
      to[y - top] = Math.max(to[y - top], x)
    }
  })
  return (x, y) => {
    const i = Math.round(y) - top
    return i >= 0 && i < rows && x > from[i] && x < to[i]
  }
}

export class Near {
  /** 牌子、站口和人走的路占着的画面，街区的路名别写在底下 */
  over: Box[] = []
  private spots: Spots | null = null
  private of: Scene | null = null
  /** 上次每块牌子挂多高、朝哪边，画面不动时不来回跳 */
  private hung = new Map<string, number>()
  /** 正突出的是哪个站 */
  private lead = -1

  draw(o: NearView) {
    const { g, cam, at, scene } = o,
      see = lens(cam),
      on = (x: number, y: number, up = 0) => see(at[0] + x * M, at[1] + y * M, up),
      mpp = cam.k * M,
      show = smooth((o.low - 0.45) / 0.55)
    if (scene !== this.of) {
      this.of = scene
      this.spots = scene && spotsFor(scene)
    }
    if (show > 0) {
      g.globalAlpha = show
      g.save()
      // 场馆后面的路和车挡掉
      if (o.shape.length) {
        g.beginPath()
        g.rect(0, 0, cam.w, cam.h)
        o.shape.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)))
        g.clip('evenodd')
      }
      if (scene && o.seen) for (const d of scene.doors) if (d.station >= 0) this.ring(g, on, d)
      if (scene) for (const d of scene.doors) this.path(g, on, d, mpp)
      this.trains(o, see, mpp)
      g.restore()
    }
    g.globalAlpha = 1
    if (scene) this.people(o, on, mpp)
    else if (o.seated) {
      const { seats, n } = o.seated
      g.globalAlpha = show
      for (let i = 0; i < n; i++) {
        const [x, y, f] = on(seats[i * 3], seats[i * 3 + 1], seats[i * 3 + 2]),
          s = Math.max(1.3, 1.1 * mpp * f)
        g.fillStyle = SEATS[i % 3]
        g.fillRect(x - s / 2, y - s / 2, s, s)
      }
      g.globalAlpha = 1
    }
    if (show > 0) {
      g.globalAlpha = show
      this.buses(o, see, mpp)
      if (scene) for (const d of scene.doors) if (d.station >= 0) this.mouth(o, on, d)
      this.north(g, cam, o.fixed.north)
      if (scene) this.plates(o, scene, on)
    }
    this.title(o, show)
    g.globalAlpha = 1
  }
  /** 场馆的牌子：名字，后面接「回到全城」（按钮在 Gate.tsx），下面一行是出来就没车的人。
   *  从全城落下来的一路上，名字一直写着，底板和下面那行慢慢出来 */
  private title({ g, fixed, stay, name, low }: NearView, show: number) {
    const [x, y, r] = fixed.tag,
      note = stayText(stay)
    g.textBaseline = 'middle'
    g.textAlign = 'left'
    g.fillStyle = night.water
    if (note) {
      g.globalAlpha = show
      g.fillRect(x, y, r - x, TALL[1])
    }
    if (!note || show < 1) {
      g.globalAlpha = Math.min(1, low * 3)
      g.fillRect(x, y, fixed.name + BACK, TALL[0])
    }
    if (note) {
      g.globalAlpha = show
      g.font = `500 14px ${FONT}`
      g.fillStyle = RED
      g.fillText(note, x + 11, y + 39)
    }
    g.globalAlpha = 1
    g.font = `500 16px ${FONT}`
    g.fillStyle = night.ink
    g.fillText(name, x + 11, y + 14.5)
  }

  /** 排队的通道，画在地上淡淡一条，没人的时候也看得出人会往哪走 */
  private path(g: CanvasRenderingContext2D, on: (x: number, y: number) => number[], d: Door, mpp: number) {
    const w = d.way,
      n = w.x.length - 1,
      jump = Math.max(1, Math.round(n / 90)),
      half = (LANE * d.wide) / 2 + 1.2 / mpp
    const left: number[][] = [],
      right: number[][] = []
    for (let i = 0; ; i = Math.min(n, i + jump)) {
      left.push(on(w.x[i] + w.nx[i] * half, w.y[i] + w.ny[i] * half))
      right.push(on(w.x[i] - w.nx[i] * half, w.y[i] - w.ny[i] * half))
      if (i === n) break
    }
    const pts = [...left, ...right.reverse()]
    if (pts.some((p) => !p[2])) return
    g.beginPath()
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])))
    g.closePath()
    g.save()
    g.globalAlpha *= 0.62
    g.fillStyle = night.dead
    g.fill()
    g.restore()
  }
  /** 站口周围一圈：千舆在这里面数到过多少设备 */
  private ring(g: CanvasRenderingContext2D, on: (x: number, y: number) => number[], d: Door) {
    const w = d.way,
      n = w.x.length - 1,
      ps = Array.from({ length: 72 }, (_, i) => {
        const a = (i / 72) * 2 * Math.PI
        return on(w.x[n] + RADIUS * Math.cos(a), w.y[n] + RADIUS * Math.sin(a))
      })
    if (ps.some((p) => !p[2])) return
    g.beginPath()
    ps.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])))
    g.closePath()
    g.save()
    g.fillStyle = night.bus
    const a = g.globalAlpha
    g.globalAlpha = a * 0.14
    g.fill()
    g.globalAlpha = a * 0.95
    g.strokeStyle = night.bus
    g.lineWidth = 1.5
    g.stroke()
    g.restore()
  }
  /** 站口：地上一个开口 */
  private mouth({ g, busy }: NearView, on: (x: number, y: number) => number[], d: Door) {
    const w = d.way,
      n = w.x.length - 1,
      half = Math.max(LANE * d.wide, 12) / 2,
      [mx, my, f] = on(w.x[n], w.y[n])
    if (!f || busy.some((q) => hit([mx - 4, my - 4, mx + 4, my + 4], q))) return
    g.beginPath()
    for (const [i, [a, b]] of [
      [0, -half],
      [0, half],
      [12, half],
      [12, -half],
    ].entries()) {
      const x = w.x[n] + w.ny[n] * a + w.nx[n] * b,
        y = w.y[n] - w.nx[n] * a + w.ny[n] * b,
        p = on(x, y)
      i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])
    }
    g.closePath()
    g.fillStyle = night.water
    g.fill()
    g.strokeStyle = night.ink
    g.lineWidth = 1.5
    g.stroke()
  }

  private people(o: NearView, on: (x: number, y: number, up?: number) => number[], mpp: number) {
    const { g, low } = o,
      s = o.scene!,
      p = this.spots!,
      e = low < 1 ? smooth(low * 1.25 - 0.12) : 1,
      // 队伍里一个点占的地方，画满八成
      size = 0.8 * Math.sqrt(s.unit / CROWDED) * mpp,
      least = devicePixelRatio > 1 ? 1.1 : 1.35,
      behind = e === 1 && o.shape.length ? within(o.shape) : null
    settle(s, o.whole ? s.t0 + 1e6 : o.t, p)
    const put = (i: number, tones: string[], big: number, alpha: number, from: ReturnType<NearView['city']>) => {
      const [x, y, f] = on(p.x[i], p.y[i], p.up[i])
      // 走到场馆后面，就被它挡住了
      if (!f || (behind && p.as[i] !== SEAT && p.as[i] !== STAY && behind(x, y))) return
      let q = Math.min(5, Math.max(least, size * f)) * big,
        a = x,
        b = y
      if (from) {
        a = from.x + (x - from.x) * e
        b = from.y + (y - from.y) * e
        q = from.s + (q - from.s) * e
      }
      if (a < -9 || b < -9 || a > o.cam.w + 9 || b > o.cam.h + 9) return
      // 标题的字底下不画人
      if (e === 1 && o.busy.some((z) => a > z[0] && a < z[2] && b > z[1] && b < z[3])) return
      g.globalAlpha = alpha
      g.fillStyle = tones[(i * 7) % 3]
      g.fillRect(a - q / 2, b - q / 2, q, q)
    }
    const bus = (i: number) => s.door[i] >= 0 && s.doors[s.door[i]].station < 0
    // 先画坐着的，再画走着的，没走成的压在最上面
    for (const pass of [0, 1, 2])
      for (let i = 0; i < s.n; i++) {
        const as = p.as[i],
          red = as === LOST || as === STAY,
          from = e < 1 ? o.city(i) : null
        if (as === HIDE) {
          if (from && pass === 0) put(i, from.lost ? REDS : WHITES, 1, 1 - e, from)
          continue
        }
        if ((red ? 2 : as === SEAT ? 0 : 1) !== pass) continue
        put(
          i,
          red ? REDS : bus(i) && as !== SEAT ? GREENS : as === SEAT && e === 1 ? SEATS : WHITES,
          red ? 1.15 : 1,
          e < 1 && !from ? e : 1,
          from,
        )
      }
    g.globalAlpha = 1
  }

  private trains(o: NearView, see: ReturnType<typeof lens>, mpp: number) {
    const { g } = o
    g.lineCap = 'butt'
    for (const as of ['other', 'full', 'last'] as const) {
      g.beginPath()
      let any = false
      for (const x of o.trains) {
        if (x.as !== as) continue
        const ps = x.body.map((q) => see(...q))
        if (ps.some((q) => !q[2])) continue
        // 标题底下不画，免得白道子压在字上
        const [a, b] = ps[1]
        if (a < -40 || b < -40 || a > o.cam.w + 40 || b > o.cam.h + 40) continue
        if (o.busy.some((q) => hit([a - 30, b - 30, a + 30, b + 30], q))) continue
        ps.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])))
        any = true
      }
      if (!any) continue
      g.strokeStyle = as === 'last' ? night.lost : as === 'full' ? night.ink : night.train
      // 一节一节的车厢，看得出是列车，不是一道白杠
      g.lineWidth = Math.max(2, (as === 'other' ? 2.2 : 2.8) * mpp)
      if (mpp > 0.4) g.setLineDash([18 * mpp, 2 * mpp])
      g.stroke()
    }
    g.setLineDash([])
    g.lineCap = 'round'
  }

  /** 接驳车：绿色的点排成两列，就是车上的人 */
  private buses(o: NearView, see: ReturnType<typeof lens>, mpp: number) {
    const { g } = o,
      unit = o.scene?.unit ?? 5
    g.fillStyle = night.bus
    for (const b of o.buses) {
      const p = along(b.path, b.f),
        q = along(b.path, Math.min(1, b.f + 0.002)),
        r = along(b.path, Math.max(0, b.f - 0.002)),
        l = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1,
        ux = (q[0] - r[0]) / l,
        uy = (q[1] - r[1]) / l,
        n = Math.max(2, Math.round(b.riders / unit)),
        gap = Math.max(2.6, 4 / Math.max(0.4, mpp)) * M
      for (let i = 0; i < n; i++) {
        const back = Math.floor(i / 2) * gap,
          side = ((i % 2) - 0.5) * gap,
          [x, y, f] = see(p[0] - ux * back - uy * side, p[1] - uy * back + ux * side)
        if (!f || x < 0 || y < 0 || x > o.cam.w || y > o.cam.h) continue
        const s = Math.max(2.2, 2.2 * mpp * f)
        g.fillRect(x - s / 2, y - s / 2, s, s)
      }
    }
  }

  /** 站牌：站口立一根细杆，牌子挂在上面。不在画面里的站贴在边上 */
  private plates(o: NearView, { doors }: Scene, on: (x: number, y: number, up?: number) => number[]) {
    const { cam, fixed } = o,
      small = cramped(cam.w, cam.h),
      [l, t, r, b] = fixed.hall,
      [nx, ny] = fixed.north,
      // 标题和说明的四周多留一圈，牌子别贴着字
      room = small ? 0 : 16,
      taken: Box[] = [
        ...o.busy.map(([a, b, c, d]): Box => [a - room, b - room, c + room, d + room]),
        fixed.tag,
        [nx - 24, ny - 24, nx + 24, ny + 24],
      ]

    const at = o.signs.map((x) => {
      const { way } = doors[x.door],
        [sx, sy, f] = on(...onWay(way, way.len, 0))
      return {
        x,
        sx,
        sy,
        seen:
          f > 0 &&
          sx > 8 &&
          sy > 40 &&
          sx < cam.w - 8 &&
          sy < cam.h - 6 &&
          !o.busy.some((q) => hit([sx - 2, sy - 2, sx + 2, sy + 2], q)),
      }
    })
    // 突出画面里排得最长的那个；别的站超出一成多才换，免得来回闪
    const inside = at.filter((a) => a.seen).sort((a, c) => c.x.size - a.x.size),
      now = inside.find((a) => a.x.door === this.lead)
    if (!now || inside[0].x.size > now.x.size * 1.15 + 20) this.lead = inside[0]?.x.door ?? -1
    // 站口和它前面一截队伍，牌子都别压
    for (const { x } of inside) {
      const w = doors[x.door].way,
        ps = [0, 30, 60].map((d) => on(...onWay(w, w.len - d, 0)))
      for (const [px, py, f] of ps) if (f) taken.push([px - 9, py - 7, px + 9, py + 7])
    }
    // 人走的路，牌子尽量让开
    const roads = doors.map(({ way }) =>
        Array.from({ length: Math.ceil(way.len / 20) }, (_, i) => on(...onWay(way, i * 20, 0))).flatMap(
          ([x, y, f]): Box[] => (f && x > 0 && y > 0 && x < cam.w && y < cam.h ? [[x - 6, y - 5, x + 6, y + 5]] : []),
        ),
      ),
      road = roads.flat()
    // 画面外的站要是排得比画面里哪个都长，先写它，写大；差得不远的也不能因为没处贴就不提
    const first = inside.find((a) => a.x.door === this.lead)?.x.size ?? 0,
      weigh = (x: Sign): 0 | 1 | 2 => (x.size > first * 1.15 + 20 ? 2 : x.size > first * 0.25 ? 1 : 0),
      rank = (a: (typeof at)[number]) =>
        a.x.door === this.lead ? 2e9 : a.seen ? a.x.size * 1.2 : a.x.size + (weigh(a.x) === 2 ? 3e9 : 0),
      hall: Box = [l + (r - l) * 0.12, t + (b - t) * 0.1, r - (r - l) * 0.12, b - (b - t) * 0.1]
    let n = 0
    for (const a of at.sort((a, c) => rank(c) - rank(a))) {
      if (n >= (small ? 2 : 6)) break
      // 突出的那块先试大的，挂不下再小一号
      const sizes: Size[] = a.x.door !== this.lead ? [0] : small ? [2, 1, 0] : [3, 2, 1, 0]
      if (
        a.seen
          ? sizes.some((z) => this.hang(o, a.x, a.sx, a.sy, z, taken, hall, road))
          : // 手机上只挂得下两块，画面外才几十个人的站不占这个位置
            a.x.size > (small ? first * 0.1 : 0) && this.edge(o, a.x, on, taken, hall, weigh(a.x), roads)
      )
        n++
    }
    this.over = [...taken.slice(o.busy.length), ...road]
  }
  /** 牌子写哪几行，连起来多大 */
  private face(g: CanvasRenderingContext2D, x: Sign, size: Size) {
    const full = size === 3,
      rows: { text: string; font: string; h: number; color: string }[] = [
        { text: x.name, font: `500 ${full ? 15 : 14}px ${FONT}`, h: full ? 21 : 19, color: night.ink },
      ]
    if (x.count)
      rows.push({
        text: x.count,
        font: `${full ? '600 22' : size ? '600 17' : '500 14'}px ${FONT}`,
        h: full ? 30 : size ? 24 : 20,
        color: x.tone === 'lost' ? RED : x.tone === 'bus' ? night.bus : night.ink,
      })
    // 小牌子只写最后一行，也就是末班
    for (const [i, n] of x.notes.entries())
      if (full || i === x.notes.length - 1 || (size === 2 && n.lost))
        rows.push({ text: n.text, font: `400 12.5px ${FONT}`, h: 18, color: n.lost ? RED : night.label })
    const tags = x.lines.filter((l) => l.tag)
    let w = 0,
      h = 0
    for (const [i, r] of rows.entries()) {
      g.font = r.font
      w = Math.max(w, g.measureText(r.text).width + (i ? 0 : 6 * +!!tags.length + tags.length * (TAG + 3)))
      h += r.h
    }
    return { rows, tags, w: Math.ceil(w) + 20, h: h + 12 }
  }
  private plate(g: CanvasRenderingContext2D, x: Sign, f: ReturnType<Near['face']>, left: number, top: number) {
    g.fillStyle = night.water
    g.fillRect(left, top, f.w, f.h)
    let y = top + 6
    g.textBaseline = 'middle'
    g.textAlign = 'left'
    for (const [i, r] of f.rows.entries()) {
      g.font = r.font
      g.fillStyle = r.color
      g.fillText(r.text, left + 10, y + r.h / 2 + 0.5)
      // 站名后面跟线号的小牌，和地铁站里的一样
      if (!i) {
        let at = left + 10 + g.measureText(r.text).width + 6
        g.textAlign = 'center'
        for (const l of f.tags) {
          g.fillStyle = l.color
          g.fillRect(at, y + r.h / 2 - 7, TAG, 14)
          g.fillStyle = darkOn(l.color) ? '#10181b' : '#fff'
          g.font = `600 11px ${FONT}`
          g.fillText(l.tag, at + TAG / 2, y + r.h / 2 + 0.5)
          at += TAG + 3
        }
        g.textAlign = 'left'
      }
      y += r.h
    }
  }
  private hang(
    o: NearView,
    x: Sign,
    sx: number,
    sy: number,
    size: Size,
    taken: Box[],
    hall: Box,
    road: Box[],
  ): boolean {
    const { g, cam } = o,
      f = this.face(g, x, size),
      key = `${x.door}|${size}`,
      // 朝场馆外面挂；不行就挂在正中，再不行才朝里
      out = (hall[0] + hall[2]) / 2 > sx ? 1 : 0,
      spots = [52, 64, 78, 40, 92, 106, 30, 136, 168, 20].flatMap((up, i) =>
        [out, 0.5, 1 - out].map((side, j) => ({ up, side, cost: i + j * 2.5 })),
      ),
      box = ({ up, side }: (typeof spots)[number]): Box => {
        const left = Math.round(sx - f.w * side)
        return [left, sy - up - f.h, left + f.w, sy - up]
      },
      /** 挂在这儿好不好：4 是挂不下，2 是压着场馆，1 是压着人走的路 */
      bad = (q: Box) =>
        q[0] < 6 ||
        q[1] < 6 ||
        q[2] > cam.w - 6 ||
        q[3] > cam.h - 6 ||
        taken.some((y) => hit([q[0] - 5, q[1] - 5, q[2] + 5, q[3] + 5], y))
          ? 4
          : (hit(q, hall) ? 2 : 0) + (road.some((y) => hit(q, y)) ? 1 : 0),
      all = spots.map((s, i) => ({ i, bad: bad(box(s)), cost: s.cost })).filter((a) => a.bad < 4),
      best = all.sort((a, b) => a.bad - b.bad || a.cost - b.cost)[0]
    if (!best) return false
    // 上次挂的地方不比现在挑的差，就不动
    const had = all.find((a) => a.i === this.hung.get(key) && a.bad <= best.bad),
      { i } = had ?? best,
      q = box(spots[i])
    this.hung.set(key, i)
    taken.push(q)
    g.strokeStyle = night.ink
    g.lineWidth = 1
    g.beginPath()
    const px = Math.min(q[2] - 0.5, Math.max(q[0] + 0.5, Math.round(sx) + 0.5))
    g.moveTo(px, sy)
    g.lineTo(px, q[3])
    g.stroke()
    this.plate(g, x, f, q[0], q[1])
    return true
  }
  /** 不在画面里的站：往它那里走的人从哪儿出了画面，牌子就贴在那儿的边上；那条路一点都看不见，就照它的方向贴。
   *  被占了就沿着边挪，挪得太远指的就不对了，不如不写。人多的例外：牌子上写着往哪边、多远，整条边都可以贴。
   *  weigh：2 是比画面里哪个站都多，写大一号；1 是差得不远；0 是别的 */
  private edge(
    o: NearView,
    x: Sign,
    on: (x: number, y: number) => number[],
    taken: Box[],
    hall: Box,
    weigh: 0 | 1 | 2,
    roads: Box[][],
  ): boolean {
    const { g, cam } = o,
      { way } = o.scene!.doors[x.door],
      p = onWay(way, way.len, 0),
      km = Math.hypot(...p) / 1000,
      turn = Math.round(Math.atan2(p[0], -p[1]) / (Math.PI / 4)),
      to = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][(turn + 8) % 8],
      far = km < 0.95 ? `${Math.round(km * 10) * 100} 米` : `${km.toFixed(1)} 公里`,
      face = this.face(
        g,
        { ...x, notes: cam.h < 520 && cramped(cam.w, cam.h) ? [] : [{ text: `往${to} ${far}` }] },
        weigh === 2 ? 1 : 0,
      ),
      m = 10
    let at: number[] | undefined
    for (let d = way.len; d >= 0 && !at; d -= 20) {
      const [sx, sy, f] = on(...onWay(way, d, 0))
      if (f && sx > 0 && sy > 0 && sx < cam.w && sy < cam.h && !o.busy.some((q) => hit([sx, sy, sx, sy], q)))
        at = [sx, sy]
    }
    if (!at) {
      const c = Math.cos((cam.rot * Math.PI) / 180),
        s = Math.sin((cam.rot * Math.PI) / 180),
        dx = p[0] * c - p[1] * s,
        dy = (p[0] * s + p[1] * c) * Math.cos((cam.pitch * Math.PI) / 180),
        reach = Math.min(cam.w / 2 / Math.abs(dx), (cam.h * 0.45) / Math.abs(dy))
      at = [cam.w / 2 + dx * reach, cam.h * 0.55 + dy * reach]
    }
    const keep = (v: number, size: number, full: number) => Math.min(full - m - size, Math.max(m, v - size / 2)),
      x0 = keep(at[0], face.w, cam.w),
      y0 = keep(at[1], face.h, cam.h),
      // 贴着左右两边的上下挪，贴着上下两边的左右挪
      side = Math.min(at[0], cam.w - at[0]) / cam.w < Math.min(at[1], cam.h - at[1]) / cam.h,
      most = weigh ? Math.max(cam.w, cam.h) : Math.min(cam.w, cam.h) * 0.3,
      rims: [number, number, boolean][] = [[x0, y0, side]]
    // 该贴的那条边被标题、图例占满了，人多的站换一条边贴
    if (weigh) {
      const [west, east] = [m, cam.w - m - face.w]
      rims.push(...(at[0] < cam.w / 2 ? [west, east] : [east, west]).map((v): (typeof rims)[number] => [v, y0, true]))
      rims.push([x0, cam.h - m - face.h, false])
    }
    // 别压着去别的站的人；实在没空地才压
    const full = [...taken, hall]
    for (const shy of [[...full, ...roads.filter((_, i) => i !== x.door).flat()], full])
      for (const [u, v, up] of rims)
        for (let k = 0; Math.ceil(k / 2) * 12 <= most; k++) {
          const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 12,
            a = up ? u : u + off,
            b = up ? v + off : v,
            q: Box = [a, b, a + face.w, b + face.h]
          if (a < m - 1 || b < m - 1 || q[2] > cam.w - m + 1 || q[3] > cam.h - m + 1) continue
          if (shy.some((y) => hit([q[0] - 5, q[1] - 5, q[2] + 5, q[3] + 5], y))) continue
          taken.push(q)
          this.plate(g, x, face, a, b)
          return true
        }
    return false
  }
  /** 转过方向，得说清哪边是北 */
  private north(g: CanvasRenderingContext2D, cam: Camera, [x, y]: Pt) {
    const r = (cam.rot * Math.PI) / 180,
      ux = Math.sin(r),
      uy = -Math.cos(r)
    g.strokeStyle = night.label
    g.lineWidth = 1.5
    g.beginPath()
    g.moveTo(x - ux * 9, y - uy * 9)
    g.lineTo(x + ux * 9, y + uy * 9)
    g.moveTo(x + ux * 9 - (ux * 0.8 - uy * 0.6) * 6, y + uy * 9 - (uy * 0.8 + ux * 0.6) * 6)
    g.lineTo(x + ux * 9, y + uy * 9)
    g.stroke()
    g.font = `500 12.5px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = night.label
    g.fillText('北', x + ux * 20, y + uy * 20)
    g.textAlign = 'left'
  }
}
