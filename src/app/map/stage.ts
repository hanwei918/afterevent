import { SHUTTLE_DEFAULT } from '../../engine/levers.ts'
import { seenOf } from '../state/seen.ts'
import type { Network } from '../../engine/network.ts'
import type { Leg } from '../../engine/scan.ts'
import { movingAt, passes, segments, type Flow } from '../analysis/flow.ts'
import type { Road } from '../../amap/rest.ts'
import type { View } from '../state/view.ts'
import type { Venue } from '../state/scenario.ts'
import { night } from '../text/theme.ts'
import { shortName } from '../state/spot.ts'
import { about, placeText } from '../text/text.ts'
import { angleFor, clear, hit, type Angle, type Box, type Sight } from './angle.ts'
import { drawBlocks, drawNames, drawVenue, loadBlocks, outline, walkLine } from './blocks.ts'
import type { Cloud } from './cloud.ts'
import { aim, distAt, lens, zoomOf, type Camera, type Seen, scaleOf } from './camera.ts'
import {
  corner,
  hallOf,
  lastsOf,
  leaving,
  M,
  onWay,
  sceneOf,
  stand,
  valueOf,
  tidy,
  wayOf,
  type Curb,
  type Last,
  type Scene,
  type Way,
} from './gate.ts'
import { along, poly, world, type Poly, type Pt } from './geo.ts'
import { Litter, spotFor } from './labels.ts'
import { fits, fixedOn, FONT, hungAt, knobOf, Near, signsAt, stayText, type Sign, type Train } from './near.ts'
import { drawShell } from './shell.ts'
import { drawSolo, type Solo } from './road.ts'
import { CELL, changingAt, depart, dotsOf, gather, KM, type Crowd, type Dot } from './people.ts'

export interface MapData {
  basemap: { features: { properties: { kind: string; name?: string }; geometry: { type: string; coordinates: any } }[] }
  /** 「线路|站A|站B」→ 经纬度折线，方向按线路站序 */
  tracks: Record<string, [number, number][]>
}
interface Seg {
  path: Poly
  color: string
  last: number
  /** 整夜有多少散场观众坐过这一段，两个方向合在一起 */
  flow: number
}

/** 一串累计数的最后一个 */
const last = (xs?: ArrayLike<number>) => (xs?.length ? xs[xs.length - 1] : 0)
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t))
/** 整夜下来：0 坐地铁到得了，1 坐接驳车，2 赶不上 */
const fateOf = (x: Dot) => (x.lost < Infinity ? 2 : x.bus ? 1 : 0)
const smooth = (u: number) => {
  const x = Math.min(1, Math.max(0, u))
  return x * x * (3 - 2 * x)
}

/** 看台：一圈圈座位，留出过道和两道横走道，中间是场地。单位是一个座位的间距 */
const seats: Pt[] = []
/** 坐满的看台，场地中心到最外一圈几像素 */
const BOWL = 78
const FIELD = 8.5,
  FLAT = 0.8
let row = 0
function seatAt(i: number): Pt {
  while (seats.length <= i) {
    const r = FIELD + row + Math.floor(row / 11) * 1.7,
      n = Math.max(8, Math.round(2 * Math.PI * r * 0.9)),
      aisles = r > 26 ? 24 : 12
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2,
        off = Math.abs((((a / (Math.PI * 2)) * aisles + 0.5) % 1) - 0.5) * ((Math.PI * 2) / aisles) * r
      if (off > 0.75) seats.push([r * Math.cos(a), r * FLAT * Math.sin(a)])
    }
    row++
  }
  return seats[i]
}

/** 挨着地铁站的地方，场馆画在站口外多远，单位米 */
const ASIDE = 308
/** 高德的底图上，自带的路画几成亮 */
const GLOW = 0.55
/** 换一场结果时分几批换；刚换过来的灯先亮多久，毫秒 */
const BATCH = 12,
  POP = 260

export class Stage {
  private back: HTMLCanvasElement
  private live: HTMLCanvasElement
  private data: MapData
  /** 自带底图，换成世界坐标 */
  private base: { road: Pt[][]; shore: Pt[][]; river: Pt[][] }
  private pos: Pt[] = []
  private segs: Seg[] = []
  private net!: Network
  private venue!: Venue
  private venueAt: Pt = [0, 0]
  /** 场馆画在站口外面，不在原来的点上，见 spotOf */
  private aside = false
  private view: View | null = null
  private flow: Flow | null = null
  /** 流水是在哪张运行图上算的。改了设定，新的流水还没到时，车和人先照旧的那张画，编号才对得上 */
  private ran!: Network
  /** 每趟载着散场观众的车，从它停的第几站起有人 */
  private board = new Map<number, number>()
  private order: number[] = []
  private routes = new Map<number, Poly>()
  /** 去处 → 路上此刻不畅通的几段：night.jam 里第几种颜色，折线 */
  private slow = new Map<number, (readonly [number, Pt[]])[]>()
  private straight = new Map<number, Poly>()
  /** 单看一条接驳路线，或者走到上客点的几条路，见 road.ts */
  solo: Solo | null = null
  /** 去处 → 几班到站时接不上末班：这几条线标红 */
  late: ReadonlyMap<number, number> = new Map()
  /** 按高德的路况重排过：绿线和刚才的红线一样粗 */
  redone = false
  /** 高德步行规划的走法：站名 → 折线 */
  private walks = new Map<string, Pt[]>()
  crowd: Crowd | null = null
  private bySeat: Dot[] = []
  private route: Leg[] = []
  private near = new Near()
  private scene: Scene | null = null
  private lasts: Last[][] = []
  private busWays = new Map<number, Poly>()
  /** 场馆、设定、流水或走法变了，近景要重新摆 */
  private stale = true
  private see: (x: number, y: number, up?: number) => Seen = () => [0, 0, 0]
  /** 全城的灯和线网还剩几成。落到一半才开始暗，暗完的时候街区已经从雾里出来了，中间没有一刻是空的 */
  private get fade() {
    return 1 - smooth((this.low - 0.5) / 0.4)
  }
  /** 镜头：全城和场馆近景是同一个，全城是正上方往下看 */
  cam: Camera = { x: 0.8, y: 0.38, k: 1, pitch: 0, rot: 0, dist: 1, w: 1, h: 1 }
  /** 落下来多少：0 是全城，1 是场馆近景 */
  low = 0
  /** 镜头在动 */
  moving = false
  private size = { w: 1, h: 1 }
  /** 用高德底图时，不画自带的底图 */
  external = false
  /** 点云底图。显卡画不了时没有，退回线网示意图和自带的街区 */
  cloud: Cloud | null = null
  /** 开场时从场馆往外显出来几米，不写就是全显：点云的，灯和线网的。两样取来的先后不一定，各走各的 */
  reveal: number | undefined
  wave: number | undefined
  /** 自带的地面盖住高德几成：1 是全盖住，换到高德时慢慢褪到 0，见 amap.ts */
  veil = 1
  /** 外部底图跟着镜头走 */
  follow?: () => void
  clock = 0
  /** 画整夜的结果，不画某一刻 */
  whole = false
  /** 停在排队最长的那一刻、还没动过：牌子只写站名和排着多少人 */
  hush = false
  /** 画千舆数设备的那几个圈，牌子换成两边的占比 */
  seen = false
  /** 拨到「不照千舆」 */
  loose = false
  /** 四个圈都在画面里，牌子写在圈旁边 */
  four = false
  /** 标题、读数、图例占着的地方，字不往那里写 */
  keepOut: Box[] = []
  /** 高德的标志和版权行，什么都不往上画 */
  marks: Box[] = []
  hover = -1
  selected = -1
  /** 换成「还能听几首返场」的看法：每个片区在第几档，名字后面写几首。不是这种看法时是 null */
  songs: SongMap | null = null
  /** 这种看法里住哪一站 */
  home = -1
  /** 正一批一批换成新的结果：每个点原来是哪一种，几点换 */
  private turn: { from: Uint8Array; at: Float64Array; till: number } | null = null
  /** 只写场馆、住处和路上换乘的站，别的片区不写名字：存成图时用 */
  quiet = false
  /** 场馆名后面的按钮放在哪 */
  tag: Pt | null = null
  /** 它离场馆多远：在全城里，在近景里。镜头飞的时候从一头挪到另一头，名字和按钮一直跟着场馆走 */
  private beside: [city: Pt, near: Pt] = [
    [0, 0],
    [0, 0],
  ]
  /** 全城里看台此刻的半径；上次写名字时的半径，和写在它的哪一边。看台跟着钟变大变小，名字跟着让 */
  private ring = 0
  private rest: { r: number; side: Pt } = { r: 0, side: [1, 0] }
  /** 每个名字上次写在哪一边，见 labels.ts */
  private wrote = new Map<string, number>()
  private litter = new Litter()
  /** 哪个场馆的街区取来了 */
  private paved = ''
  /** 近景里此刻的几块站牌，和走出来时已经没车的人数 */
  signs: Sign[] = []
  stay = 0
  /** 近景的镜头，和它照着哪几个口找的角度，最要紧的在前 */
  private angle: Angle = { cam: this.cam, doors: [], tag: true }

  constructor(back: HTMLCanvasElement, live: HTMLCanvasElement, data: MapData) {
    this.back = back
    this.live = live
    this.data = data
    // 自带的底只画水面和环路，当示意图用，不画任何行政边界；正式的地图由高德提供
    const lines = (kind: string, area: boolean): Pt[][] =>
      data.basemap.features
        .filter((x) => x.properties.kind === kind)
        .flatMap(({ geometry: { type, coordinates: c } }): [number, number][][] =>
          type === 'Polygon' && area
            ? c
            : type === 'MultiPolygon' && area
              ? c.flat()
              : type === 'LineString' && !area
                ? [c]
                : type === 'MultiLineString' && !area
                  ? c
                  : [],
        )
        .map((r) => r.map(([x, y]) => world(x, y)))
    this.base = {
      road: [...lines('ring', false), ...lines('ring', true)],
      shore: lines('water', true),
      river: lines('water', false),
    }
  }

  /** 同一场、同一种看法，另画一张：存成图时用。点云的画布是借的，画完要叫原来那张重画 */
  twin(back: HTMLCanvasElement, live: HTMLCanvasElement): Stage {
    const x = new Stage(back, live, this.data)
    x.setNetwork(this.net)
    x.setVenue(this.venue, () => {})
    x.setView(this.view)
    if (this.flow && this.ran === this.net) x.setFlow(this.flow)
    x.cloud = this.cloud
    x.songs = this.songs
    x.home = this.home
    x.route = this.route
    x.whole = x.quiet = true
    return x
  }

  setNetwork(net: Network) {
    if (this.net === net) return
    const S = net.pack.stations
    if (this.net?.pack !== net.pack) {
      this.pos = S.map((s) => world(s.x ?? 116.4, s.y ?? 39.9))
      this.segs = segments(net.pack).map(({ line, a, b }): Seg => {
        const l = net.pack.lines[line],
          raw = this.data.tracks[`${l.n}|${S[a].n}|${S[b].n}`]
        return {
          color: l.c,
          last: 0,
          flow: 0,
          path: poly(raw?.length > 1 ? raw.map(([x, y]) => world(x, y)) : [this.pos[a], this.pos[b]]),
        }
      })
    }
    this.net = net
    for (const s of this.segs) s.last = 0
    // 大站车跳站时，中间各段都算有车经过
    for (const t of net.trips)
      for (let i = 0; i + 1 < t.stops.length; i++)
        for (const [g] of passes(net.pack, t.line, t.stops[i], t.stops[i + 1]))
          this.segs[g].last = Math.max(this.segs[g].last, t.arr[i + 1])
  }
  private between(line: number, a: number, b: number): { seg: Seg; rev: boolean }[] {
    return passes(this.net.pack, line, a, b).map(([g, rev]) => ({ seg: this.segs[g], rev }))
  }

  /** 自己挑的地方常常就是一个地铁站。挨着站时推演按走 400 米算（见 spot.ts），合直线 308 米：
   *  场馆就画在站口外这么远，朝着离别的站最远的那一边。只挪画面，不改数 */
  private spotOf(v: Venue): Pt {
    const at = world(v.lng, v.lat),
      S = this.net.pack.stations,
      doors = v.auto ? v.access.map((a) => this.pos[S.findIndex((s) => s.n === a.station)]).filter(Boolean) : [],
      gaps = (p: Pt) => doors.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) / M),
      near = gaps(at),
      least = Math.min(...near)
    this.aside = least < ASIDE - 1
    if (!this.aside) return at
    const from = doors[near.indexOf(least)],
      spots = Array.from({ length: 8 }, (_, i): Pt => {
        const a = (i * Math.PI) / 4
        return [from[0] + Math.cos(a) * ASIDE * M, from[1] + Math.sin(a) * ASIDE * M]
      }),
      room = spots.map((p) => Math.min(...gaps(p).filter((_, i) => doors[i] !== from)))
    return spots[room.indexOf(Math.max(...room))]
  }
  /** then：近景的街区取来以后做什么 */
  setVenue(v: Venue, then: () => void) {
    if (this.venue === v) return
    this.venue = v
    this.venueAt = this.spotOf(v)
    this.straight.clear()
    this.flow = null
    for (const s of this.segs) s.flow = 0
    this.stale = true
    // 近景的街区先取来，点「看站口」时就不用等
    void loadBlocks(v.id).then(
      () => {
        this.paved = v.id
        this.stale = true
        then()
      },
      () => {},
    )
  }
  /** 近景底下铺的东西有了：高德的楼，或者自带的街区 */
  get grounded(): boolean {
    return this.external || this.paved === this.venue.id
  }
  /** 换一场结果：点先摆好马上画。人流流水晚一两秒到，之前线宽先照上一份。
   *  ms：整夜的点不是一下换完，从场馆往外一批批地换，几毫秒换完；同一份结果又算了一遍的，接着换 */
  setView(v: View | null, ms = 0) {
    if (this.view === v) return
    const old = this.view,
      had = this.crowd
    this.view = v
    if (!v) return
    this.order = [...v.demand.keys()].filter((d) => v.demand[d] > 0).sort((a, b) => v.stranded[b] - v.stranded[a])
    const { dots } = (this.crowd = gather(v, this.pos))
    this.bySeat = []
    for (const x of dots) this.bySeat[x.seat] = x
    if (!old || !had || JSON.stringify(old.scenario) !== JSON.stringify(v.scenario))
      this.turn = ms && this.whole && had?.dots.length === dots.length ? this.turnFrom(had.dots, dots, ms) : null
    this.stale = true
  }
  /** 排好每个点几点换：离场馆近的先换，分成 BATCH 批 */
  private turnFrom(from: Dot[], to: Dot[], ms: number) {
    const now = performance.now(),
      was = Uint8Array.from(from, fateOf),
      far = to.map((x) => Math.hypot(x.home[0] - this.venueAt[0], x.home[1] - this.venueAt[1])),
      move = to.map((_, i) => i).filter((i) => was[i] !== fateOf(to[i])),
      at = new Float64Array(to.length)
    move.sort((a, b) => far[a] - far[b])
    move.forEach((i, k) => (at[i] = now + (Math.floor((k / move.length) * BATCH) / (BATCH - 1)) * ms))
    return { from: was, at, till: now + ms }
  }
  /** 还没换完 */
  get turning(): boolean {
    return !!this.turn && performance.now() < this.turn.till + POP
  }
  /** 人流流水：每段线路整夜坐过多少人，每趟车上有多少人，每个站口站着多少人 */
  setFlow(f: Flow) {
    if (this.flow === f) return
    this.flow = f
    this.ran = this.net
    this.segs.forEach((s, i) => (s.flow = f.seg[i * 2] + f.seg[i * 2 + 1]))
    this.board = new Map([...f.trip].map((id, k) => [id, f.from[k]]))
    if (this.crowd) depart(this.crowd, f)
    this.stale = true
  }
  /** 点中的片区怎么坐过去，用线路自己的颜色画出来 */
  setRoute(legs: Leg[]) {
    this.route = legs
  }
  /** 高德返回的接驳路线；没有就画直线。roads 是同一条路上按此刻路况拆开的小段 */
  setRoutes(r: Map<number, [number, number][]>, roads: Map<number, Road[]> = new Map()) {
    this.routes = new Map(
      [...r].filter(([, pts]) => pts.length > 1).map(([k, pts]) => [k, poly(pts.map(([x, y]) => world(x, y)))]),
    )
    this.slow = new Map(
      [...roads].map(([k, xs]) => [
        k,
        xs.flatMap((x) =>
          x.level > 1 && x.path.length > 1 ? [[x.level - 2, x.path.map((p) => world(...p))] as const] : [],
        ),
      ]),
    )
    this.stale = true
  }
  /** 高德返回的从场馆走到各站的路 */
  setWalks(r: { station: string; path: [number, number][] }[]) {
    this.walks = new Map(r.filter((x) => x.path.length > 1).map((x) => [x.station, x.path.map((p) => world(...p))]))
    this.stale = true
  }

  /** w、h 是画布，seen 是没被单子盖住的宽 */
  resize(w: number, h: number, seen: number, dpr = Math.min(2, window.devicePixelRatio || 1)) {
    if (w !== this.size.w || h !== this.size.h)
      for (const c of [this.back, this.live]) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
        c.style.width = `${w}px`
        c.style.height = `${h}px`
      }
    this.size = { w, h }
    // 点云只画没被单子盖住的那一块，和镜头的宽是同一个
    if (this.cloud) {
      this.cloud.resize(seen, h, dpr)
      Object.assign(this.cloud.canvas.style, { width: `${seen}px`, height: `${h}px` })
    }
    this.cam = { ...this.cam, w: seen, h, dist: distAt(seen, h, zoomOf(this.cam.k)) }
  }

  /** 全城的镜头：把大部分观众的去处放进画面 */
  city(pad: { l: number; t: number; r: number; b: number }, share = 0.97): Camera {
    const v = this.view
    const ids = this.pos.map((_, i) => i).filter((i) => this.net.pack.stations[i].x != null)
    const wt = (i: number) => (v ? v.demand[i] : 1)
    const range = (axis: 0 | 1): [number, number] => {
      const s = [...ids].sort((a, b) => this.pos[a][axis] - this.pos[b][axis])
      const total = s.reduce((a, i) => a + wt(i), 0)
      let c = 0,
        lo = this.pos[s[0]][axis],
        hi = this.pos[s[s.length - 1]][axis]
      for (const i of s) {
        c += wt(i)
        if (c <= total * ((1 - share) / 2)) lo = this.pos[i][axis]
        if (c <= total * (1 - (1 - share) / 2)) hi = this.pos[i][axis]
      }
      return [lo, hi]
    }
    const [x0, x1] = range(0),
      [y0, y1] = range(1),
      { w, h } = this.cam,
      // 画面窄得连留白都放不下时，也得是正数
      k = Math.max(1, Math.min((w - pad.l - pad.r) / (x1 - x0), (h - pad.t - pad.b) / (y1 - y0)))
    return aim(
      { ...this.cam, k, pitch: 0, rot: 0, dist: distAt(w, h, zoomOf(k)) },
      [(x0 + x1) / 2, (y0 + y1) / 2],
      (pad.l + w - pad.r) / 2,
      (pad.t + h - pad.b) / 2,
    )
  }
  /** 只看这一趟：场馆、上下车的站和要去的片区都放进画面。没有路线就是 null */
  trip(pad: { l: number; t: number; r: number; b: number }): Camera | null {
    const to = this.songs ? this.home : this.selected
    if (!this.route.length || to < 0) return null
    const { w, h } = this.cam,
      pts = [this.venueAt, ...[to, ...this.route.flatMap((l) => [l.from, l.to])].map((i) => this.pos[i])],
      [x0, x1, y0, y1] = [0, 1].flatMap((a) => {
        const s = pts.map((p) => p[a])
        return [Math.min(...s), Math.max(...s)]
      }),
      k = Math.max(
        1,
        Math.min(
          scaleOf(11.5),
          (w - pad.l - pad.r - 90) / Math.max(1e-9, x1 - x0),
          (h - pad.t - pad.b - 40) / Math.max(1e-9, y1 - y0),
        ),
      )
    return aim(
      { ...this.cam, k, pitch: 0, rot: 0, dist: distAt(w, h, zoomOf(k)) },
      [(x0 + x1) / 2, (y0 + y1) / 2],
      (pad.l + w - pad.r) / 2,
      (pad.t + h - pad.b) / 2,
    )
  }
  /** 场馆近景的镜头 */
  close(): Angle {
    this.angle = angleFor(this.sight())
    const { cam } = this.angle
    this.hold(1, knobOf(this.fixed(this.live.getContext('2d')!, cam)), lens(cam)(...this.venueAt))
    return this.angle
  }
  private hold(low: 0 | 1, [x, y]: Pt, [vx, vy]: Pt | Seen) {
    this.beside[low] = [x - vx, y - vy]
  }
  /** 标题、图例换了大小以后，近景的镜头还用不用得 */
  get clear(): boolean {
    return clear(this.sight(), this.angle)
  }
  private sight(): Sight {
    const { w, h } = this.cam,
      lost = (station: number) => last(this.flow?.gates.find((g) => g.station === station)?.lost),
      way = this.view && this.curb()?.way
    return {
      at: this.venueAt,
      hall: hallOf(this.venue.id),
      doors: (this.view?.gates ?? []).map((g) => ({
        way: this.wayTo(g.station),
        weight: g.people < 20 ? 0 : g.peak + 2 * lost(g.station) + 0.15 * g.people,
      })),
      w,
      h,
      busy: this.keepOut,
      curb: way ? onWay(way, way.len, 0) : null,
    }
  }
  get venuePoint(): Pt {
    return this.venueAt
  }
  project(p: Pt): Seen {
    return this.see(p[0], p[1])
  }
  /** 车站在平面上的位置 */
  spot(i: number): Pt {
    return this.pos[i]
  }
  station(i: number): Seen {
    return this.project(this.pos[i])
  }
  /** 找最近的车站 */
  pick(x: number, y: number, within = 16): number {
    let best = -1,
      bd = within * within
    if (this.low > 0) return best
    for (let i = 0; i < this.pos.length; i++) {
      if (this.net.pack.stations[i].x == null || (this.view && this.view.demand[i] <= 0)) continue
      const [a, b] = this.station(i)
      const d = (a - x) ** 2 + (b - y) ** 2
      if (d < bd) {
        bd = d
        best = i
      }
    }
    return best
  }

  private begin(c: HTMLCanvasElement): CanvasRenderingContext2D {
    const g = c.getContext('2d')!
    const dpr = c.width / this.size.w
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, this.size.w, this.size.h)
    return g
  }
  private spare(g: CanvasRenderingContext2D) {
    for (const [l, t, r, b] of this.marks) g.clearRect(l - 2, t - 2, r - l + 4, b - t + 4)
  }
  private trace(g: CanvasRenderingContext2D, pts: Pt[]) {
    let pen = false
    for (const p of pts) {
      const [x, y, f] = this.see(p[0], p[1])
      if (f) pen ? g.lineTo(x, y) : g.moveTo(x, y)
      pen = f > 0
    }
  }
  /** 画一条要看清楚的路，字也给它让开 */
  private mark(g: CanvasRenderingContext2D, pts: Pt[]) {
    this.trace(g, pts)
    const on = pts.map((p) => this.see(...p))
    on.forEach((q, i) => i && q[2] && on[i - 1][2] && this.litter.line(on[i - 1], q))
  }

  /** 底下那一层。要排在 drawLive 后面：站牌摆好了，才知道路名该让开哪里 */
  drawBack() {
    const g = this.begin(this.back)
    this.see = lens(this.cam)
    const city = this.fade
    // 高德打底时，全城的路上还薄薄留一层光点，两张图是同一个镜头；落到站口，路和楼都看高德的
    this.cloud?.draw(this.cam, {
      hot: this.venue?.id,
      own: city,
      over: 1 - this.veil,
      dim: Math.max(this.veil, GLOW * city),
      reveal: this.reveal,
      origin: this.venueAt,
    })
    if (this.external) {
      g.globalAlpha = 1 - city
      // 高德底图上也用点云里那座灯火通明的场馆，形状还没读进来时先画旧的
      if (city < 1 && !drawShell(g, this.cam, this.venue.id)) drawVenue(g, this.cam, this.venue.id)
      if (city < 1 && !this.moving) drawNames(g, this.cam, this.venue.id, [...this.keepOut, ...this.near.over])
      this.spare(g)
      return
    }
    if (this.cloud?.ok) {
      if (city < 1) {
        g.globalAlpha = 1 - city
        drawShell(g, this.cam, this.venue.id)
        if (!this.moving) drawNames(g, this.cam, this.venue.id, [...this.keepOut, ...this.near.over])
        g.globalAlpha = 1
      }
      return
    }
    if (city < 1) {
      g.fillStyle = night.land
      g.fillRect(0, 0, this.size.w, this.size.h)
      drawBlocks(g, this.cam, this.venue.id, { moving: this.moving, keepOut: [...this.keepOut, ...this.near.over] })
    }
    if (city <= 0) return
    g.globalAlpha = city
    g.fillStyle = night.land
    g.fillRect(0, 0, this.size.w, this.size.h)
    g.lineJoin = 'round'
    g.lineCap = 'round'
    g.strokeStyle = night.road
    g.lineWidth = Math.min(9, Math.max(2, this.cam.k / 170000))
    g.beginPath()
    for (const r of this.base.road) this.trace(g, r)
    g.stroke()
    g.beginPath()
    for (const r of this.base.shore) this.trace(g, r)
    g.fillStyle = night.water
    g.fill('evenodd')
    g.strokeStyle = night.water
    g.lineWidth = Math.min(4, Math.max(1, this.cam.k / 300000))
    g.beginPath()
    for (const r of this.base.river) this.trace(g, r)
    g.stroke()
    g.globalAlpha = 1
  }

  /** 画面放大多少，线和点跟着粗多少 */
  private get z() {
    return Math.min(2.2, Math.max(0.62, this.cam.k / 460000))
  }
  drawLive() {
    const g = this.begin(this.live)
    if (!this.net) return
    this.see = lens(this.cam)
    const t = this.clock,
      v = this.view,
      z = this.z
    g.lineCap = 'round'
    g.lineJoin = 'round'
    if (this.fade > 0) {
      this.litter.clear(this.cam.w, this.cam.h)
      g.save()
      if (this.wave != null) {
        const [x, y] = this.project(this.venueAt)
        g.beginPath()
        g.arc(x, y, this.wave * M * this.cam.k, 0, 7)
        g.clip()
      }
      // 单看一条路时，线网和灯先收起来
      if (!this.solo) this.drawRails(g, z, t)
      if (v && this.crowd) {
        // 接驳车的路压在灯上面：灯最密的地方正是它要穿过去的地方
        if (!this.solo) this.drawLamps(g, t)
        this.drawShuttleLines(g, z)
        if (this.solo) drawSolo(g, this.solo, this.see, z)
        if (this.whole) this.drawRoute(g, z)
      }
      if (!this.whole) {
        this.drawTrains(g, z, t)
        this.drawRoute(g, z)
        if (this.crowd && this.flow) this.drawRiders(g, z, t)
        if (v) this.drawBuses(g, z, t)
      }
      this.drawPicked(g)
      g.restore()
      this.drawBowl(g, t)
      if (this.route.length) this.overBowl(g, z)
      g.globalAlpha = 1
    }
    if (v) {
      if (this.low > 0) this.drawNear(g, t)
      else this.hold(0, (this.tag = this.drawLabels(g, t)), this.project(this.venueAt))
    }
    this.spare(g)
  }

  // ───────── 全城 ─────────
  /** 线网：坐的人越多越粗；末班开过的一段暗下去。高德的底图上路已经够多，没人坐的线再让一让 */
  private drawRails(g: CanvasRenderingContext2D, z: number, t: number) {
    const all = Math.max(1, this.view?.totals.demand ?? 1),
      dotted = !this.external && !!this.cloud?.ok
    for (const s of this.segs) {
      const lit = this.whole ? 1 : Math.min(1, Math.max(0, (s.last + 3 - t) / 6)),
        share = Math.min(1, s.flow / all / 0.08)
      const wide = (1 + 11 * Math.sqrt(s.flow / all)) * z
      g.lineWidth = lerp(0.9 * z, wide, 0.35 + 0.65 * lit)
      g.beginPath()
      this.trace(g, s.path.pts)
      // 点云里有轨道的点：末班开过，线就灭成点，不用再垫一条暗的
      if (!dotted) {
        g.strokeStyle = night.dead
        g.globalAlpha = this.fade
        g.stroke()
      }
      if (lit > 0.02) {
        g.globalAlpha = this.fade * lit * (this.external ? 0.42 + 0.58 * share : 0.55 + 0.45 * share)
        g.strokeStyle = night.rail
        g.stroke()
      }
    }
  }
  private inside(x: number, y: number, more = 60) {
    return x > -more && y > -more && x < this.size.w + more && y < this.size.h + more
  }

  /** 灯。整夜：亮的到家了，红的没赶上。某一刻：亮的是现在走出场馆还到得了，过了末班就灭 */
  private drawLamps(g: CanvasRenderingContext2D, t: number) {
    const v = this.view!,
      c = this.crowd!
    const s = Math.min(6.5, Math.max(1.6, 0.66 * CELL * this.cam.k)),
      big = s + Math.max(0.7, s * 0.22)
    // 灯有明有暗，远看才像一座城
    const songs = this.songs,
      colors = songs ? night.songs : [night.out, ...night.lamps, night.bus, night.lost],
      kinds = () => colors.map((): number[] => []),
      others = kinds(),
      own = kinds(),
      RED = songs ? 0 : colors.length - 1
    const turn = this.whole && !songs ? this.turn : null,
      now = performance.now()
    for (const [i, x] of c.dots.entries()) {
      const [a, b, f] = this.see(x.home[0], x.home[1])
      // 标题、图例的字底下不画灯
      if (!f || !this.inside(a, b, 9) || this.keepOut.some((q) => hit([a, b, a, b], q))) continue
      this.litter.add(a, b)
      if (songs) {
        others[songs.tiers[x.d]].push(a, b)
        continue
      }
      if (turn && now < turn.at[i] + POP) {
        // 还没轮到的照旧，刚换过来的亮一下
        const old = now < turn.at[i],
          as = old ? turn.from[i] : fateOf(x)
        others[as === 2 ? RED : as === 1 ? RED - 1 : old ? 1 + x.tone : 1].push(a, b)
        continue
      }
      const lost = this.whole ? x.lost < Infinity : t >= x.lost,
        on = this.whole || (v.cliffExit[x.d] >= 0 && t < v.cliffExit[x.d] + x.lag),
        as = lost ? RED : this.whole && x.bus ? RED - 1 : on ? 1 + x.tone : 0
      ;(x.d === this.selected ? own : others)[as].push(a, b)
    }
    const put = (kinds: number[][], alpha: number) => {
      g.globalAlpha = this.fade * alpha
      kinds.forEach((xs, i) => {
        const q = i === RED ? big : s
        g.fillStyle = colors[i]
        for (let j = 0; j < xs.length; j += 2) g.fillRect(xs[j] - q / 2, xs[j + 1] - q / 2, q, q)
      })
    }
    // 点开一个片区，别处的灯退后，只有它和去它那里的路亮着
    put(others, this.selected >= 0 && !songs ? 0.35 : 1)
    put(own, 1)
  }

  /** 点中或指着的片区 */
  private drawPicked(g: CanvasRenderingContext2D) {
    const on = this.songs ? this.home : this.selected
    for (const d of new Set([on, this.hover]))
      if (d >= 0) {
        const [x, y] = this.station(d)
        g.strokeStyle = night.ink
        g.lineWidth = 1.25
        g.globalAlpha = this.fade * (d === on ? 1 : 0.6)
        g.beginPath()
        g.arc(x, y, this.reach(d) + 5, 0, 7)
        g.stroke()
      }
  }
  private reach(d: number) {
    return Math.max(4, (this.crowd?.spread[d] ?? 0) * this.cam.k)
  }
  private drawRoute(g: CanvasRenderingContext2D, z: number) {
    const w = Math.min(1.3, z)
    g.globalAlpha = this.fade
    for (const l of this.route) {
      const tr = this.net.trips[l.trip]
      if (!tr) continue
      const i = tr.stops.indexOf(l.from),
        j = tr.stops.indexOf(l.to, i + 1)
      if (i < 0 || j < 0) continue
      g.beginPath()
      for (let q = i; q < j; q++)
        for (const { seg } of this.between(tr.line, tr.stops[q], tr.stops[q + 1])) this.mark(g, seg.path.pts)
      g.strokeStyle = night.land
      g.lineWidth = 6.5 * w
      g.stroke()
      g.strokeStyle = this.net.pack.lines[l.line].c
      g.lineWidth = 3.6 * w
      g.stroke()
    }
    // 上车、换乘、下车的站
    for (const l of this.route)
      for (const st of [l.from, l.to]) {
        const [x, y] = this.station(st)
        g.fillStyle = night.land
        g.strokeStyle = night.ink
        g.lineWidth = 1.6
        g.beginPath()
        g.arc(x, y, 3.6 * w, 0, 7)
        g.fill()
        g.stroke()
      }
  }

  /** 看台画得比真场馆大得多，会盖住附近那几站：点中片区的路线在看台上再描一遍 */
  private overBowl(g: CanvasRenderingContext2D, z: number) {
    const [x, y] = this.project(this.venueAt)
    g.save()
    g.beginPath()
    g.ellipse(x, y, this.ring + 3, this.ring * FLAT + 3, 0, 0, 7)
    g.clip()
    this.drawRoute(g, z)
    g.restore()
  }

  /** 某一刻列车在哪、朝哪边，世界坐标；不在线上是 null */
  private trainAt(id: number, t: number, net = this.net): [number, number, number, number] | null {
    const tr = net.trips[id],
      n = tr.stops.length
    if (t < tr.dep[0] || t > tr.arr[n - 1]) return null
    let lo = 0,
      hi = n - 2
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1
      if (t >= tr.dep[m]) lo = m
      else hi = m - 1
    }
    const parts = passes(net.pack, tr.line, tr.stops[lo], tr.stops[lo + 1])
    if (!parts.length) return null
    const span = Math.max(0.2, tr.arr[lo + 1] - tr.dep[lo])
    // 分钟级时刻，进出站做一点缓动
    const u = Math.min(1, Math.max(0, (t - tr.dep[lo]) / span))
    const e = u * u * (3 - 2 * u) * 0.5 + u * 0.5
    const f = e * parts.length,
      k = Math.min(parts.length - 1, Math.floor(f)),
      path = this.segs[parts[k][0]].path,
      rev = parts[k][1]
    const p = along(path, f - k, rev),
      q = along(path, Math.min(1, f - k + 0.02), rev),
      r = along(path, Math.max(0, f - k - 0.02), rev)
    const dx = q[0] - r[0],
      dy = q[1] - r[1],
      m = Math.hypot(dx, dy) || 1
    return [p[0], p[1], dx / m, dy / m]
  }

  /** 没载着散场观众的车，只画一小截 */
  private drawTrains(g: CanvasRenderingContext2D, z: number, t: number) {
    g.globalAlpha = this.fade
    g.strokeStyle = night.train
    g.lineCap = 'butt'
    g.lineWidth = 1.7 * Math.min(1.5, z)
    g.beginPath()
    const half = 2.6 * Math.min(1.8, z)
    for (let id = 0; id < this.net.trips.length; id++) {
      const p = this.trainAt(id, t)
      if (!p) continue
      const [x, y, f] = this.see(p[0], p[1])
      if (!f || !this.inside(x, y)) continue
      g.moveTo(x - p[2] * half, y - p[3] * half)
      g.lineTo(x + p[2] * half, y + p[3] * half)
    }
    g.stroke()
    g.lineCap = 'round'
  }

  /** 路上的人：车上有多少人，就有多少点三个一排跟着车走；换乘的人站在站边上 */
  private drawRiders(g: CanvasRenderingContext2D, z: number, t: number) {
    const s = 1.7 * Math.min(1.7, z),
      gap = s + 0.7,
      unit = this.crowd!.unit
    // 一排点之间隔几分钟的路，按车速每分钟 0.58 公里折算
    const lag = gap / (0.58 * KM * this.cam.k)
    g.globalAlpha = this.fade
    g.fillStyle = night.ink
    for (const m of movingAt(this.flow!, this.ran, t)) {
      const n = dotsOf(m.n, unit, m.trip),
        // 车刚从场馆边上开出来时，后面的人还在站里
        since = this.ran.trips[m.trip].dep[this.board.get(m.trip)!]
      for (let col = 0; col * 3 < n; col++) {
        const p = this.trainAt(m.trip, Math.max(since, t - col * lag), this.ran)
        if (!p) break
        const [x, y, f] = this.see(p[0], p[1])
        if (!f || !this.inside(x, y)) continue
        for (let i = col * 3; i < Math.min(n, col * 3 + 3); i++) {
          const side = ((i % 3) - 1) * gap
          g.fillRect(x - p[3] * side - s / 2, y + p[2] * side - s / 2, s, s)
        }
      }
    }
    for (const [st, people] of changingAt(this.flow!, t)) {
      const [x, y] = this.station(st),
        n = dotsOf(people, unit, st),
        wide = Math.max(3, Math.ceil(Math.sqrt(n)))
      for (let i = 0; i < n; i++)
        g.fillRect(
          x + ((i % wide) - (wide - 1) / 2) * gap - s / 2,
          y + (Math.floor(i / wide) - (n / wide - 1) / 2) * gap - s / 2,
          s,
          s,
        )
    }
  }

  /** 看台画多大。一个座位占几像素、画多大一块 */
  private get seatSize() {
    const { w, h } = this.cam,
      scale = Math.min(1.15, Math.max(0.6, Math.min(w / 1000, h / 640))) * Math.max(1, Math.min(1.6, this.z))
    // 坐满的看台最宽就这么大：哪一场打开都一样大，红的占几成才好比
    const n = this.bySeat.length,
      edge = n ? seatAt(n - 1) : null,
      // 派了接驳车，圆盘让小一些：车大多开往城里近处，不缩就全盖在下面
      small = this.view?.shuttle ? 0.6 : 1,
      pitch = Math.min(2.08, edge ? BOWL / Math.hypot(edge[0], edge[1] / FLAT) : 9) * scale * small
    return { pitch, s: pitch * 0.72 }
  }
  /** 第 i 个座位此刻：空着、坐着人，还是坐着走不掉的人 */
  private seatState(i: number, t: number): 0 | 1 | 2 {
    const d = this.bySeat[i]
    if (!d) return 0
    if (this.whole ? d.lost < Infinity : t >= d.lost) return 2
    return this.whole || (d.lost === Infinity && t >= d.go) ? 0 : 1
  }
  /** 看台：一个座位和一盏灯一样多人。白的还没上车，红的赶不上了 */
  private drawBowl(g: CanvasRenderingContext2D, t: number) {
    if (!this.venue) return
    const [x, y] = this.project(this.venueAt),
      { pitch, s } = this.seatSize
    const kind: number[][] = [[], []]
    let top = -1
    // 看返场时，看台上只留一首也听不了的那些人
    const turn = this.whole && this.turning ? this.turn : null,
      ms = performance.now(),
      now = this.songs
        ? this.crowd!.dots.filter((q) => !this.songs!.tiers[q.d]).length
        : turn
          ? this.crowd!.dots.filter((q, i) => (ms < turn.at[i] ? turn.from[i] === 2 : q.lost < Infinity)).length
          : this.bySeat.length
    for (let i = 0; i < now; i++) {
      const as = this.songs || turn ? 2 : this.seatState(i, t)
      if (!as) continue
      kind[as - 1].push(i)
      top = i
    }
    // 看整夜时，坐地铁到了家的人也留着座位，暗一档：红的占多大一块，就是几成的人赶不上
    const went = this.whole && !this.songs ? this.bySeat.length : 0
    top = Math.max(top, went - 1)
    const edge = top < 0 ? null : seatAt(top),
      r = (this.ring = (edge ? Math.hypot(edge[0], edge[1] / FLAT) + 1.6 : FIELD) * pitch)
    g.fillStyle = night.land
    g.globalAlpha = 0.9 * this.fade
    g.beginPath()
    g.ellipse(x, y, r + 2, r * FLAT + 2, 0, 0, 7)
    g.fill()
    g.globalAlpha = this.fade
    // 场地
    g.strokeStyle = night.label
    g.lineWidth = 1
    g.beginPath()
    g.ellipse(x, y, (FIELD - 2) * pitch, (FIELD - 2) * FLAT * pitch, 0, 0, 7)
    g.stroke()
    // 正在落下来：座位上的人由近景接着画
    if (this.low > 0 && this.scene) return
    if (went) {
      g.fillStyle = night.lamp
      g.globalAlpha = 0.34 * this.fade
      for (let i = kind[1].length; i < went; i++) {
        const p = seatAt(i)
        g.fillRect(x + p[0] * pitch - s / 2, y + p[1] * pitch - s / 2, s, s)
      }
    }
    for (const [k, color] of [night.ink, night.lost].entries()) {
      g.fillStyle = color
      for (const i of kind[k]) {
        const p = seatAt(i)
        // 点开一个片区，看台上也只亮着去那里的人
        g.globalAlpha = this.fade * (this.selected < 0 || this.songs || this.bySeat[i].d === this.selected ? 1 : 0.35)
        g.fillRect(x + p[0] * pitch - s / 2, y + p[1] * pitch - s / 2, s, s)
      }
    }
  }

  private pathTo(stop: number): Poly {
    const real = this.routes.get(stop)
    if (real) return real
    let p = this.straight.get(stop)
    if (!p) this.straight.set(stop, (p = poly([this.venueAt, this.pos[stop]])))
    return p
  }
  private drawShuttleLines(g: CanvasRenderingContext2D, z: number) {
    const sh = this.view!.shuttle
    if (!sh) return
    for (const s of sh.stops) {
      const miss = this.late.has(s.stop),
        one = this.solo?.stop === s.stop
      g.strokeStyle = miss ? night.lost : night.bus
      g.globalAlpha = (this.solo && !one ? 0.2 : 0.95) * this.fade
      const wide = (2.4 + Math.min(3, s.riders / 700) + (one || miss || this.redone ? 1 : 0)) * Math.max(0.9, z)
      // 先垫一圈地面色，和底下的路、灯分得开
      g.save()
      g.strokeStyle = night.land
      g.lineWidth = wide + 3.5
      g.beginPath()
      this.mark(g, this.pathTo(s.stop).pts)
      g.stroke()
      g.restore()
      g.lineWidth = wide
      g.beginPath()
      this.mark(g, this.pathTo(s.stop).pts)
      g.stroke()
      // 此刻缓行、拥堵的几段画在绿线中间，两边还露着绿；接不上末班的整条是红的，不再画
      g.lineWidth = Math.max(1.2, wide * 0.5)
      for (const [k, pts] of miss ? [] : (this.slow.get(s.stop) ?? [])) {
        g.strokeStyle = night.jam[k]
        g.beginPath()
        this.trace(g, pts)
        g.stroke()
      }
      g.lineWidth = wide
      g.strokeStyle = miss ? night.lost : night.bus
      const [x, y] = this.station(s.stop)
      g.fillStyle = night.land
      g.beginPath()
      g.arc(x, y, 5.5 * z, 0, 7)
      g.fill()
      g.stroke()
    }
  }
  private drawBuses(g: CanvasRenderingContext2D, z: number, t: number) {
    const sh = this.view!.shuttle
    if (!sh) return
    for (const r of sh.runs) {
      const go = (t - r.dep) / (r.arr - r.dep),
        back = (t - r.arr - 4) / (r.arr - r.dep)
      if (go < 0 || back > 1 || (go > 1 && back < 0)) continue
      const out = go <= 1
      const [x, y] = this.project(along(this.pathTo(r.stop), out ? go : back, !out))
      g.globalAlpha = this.fade * (out ? 1 : 0.35)
      g.fillStyle = night.bus
      g.beginPath()
      g.arc(x, y, (out ? 2.8 : 2) * z, 0, 7)
      g.fill()
      if (out) {
        g.strokeStyle = night.land
        g.lineWidth = 1
        g.stroke()
      }
    }
  }

  /** 返回场馆名后面、放按钮的地方 */
  private drawLabels(g: CanvasRenderingContext2D, t: number): Pt {
    const v = this.view!,
      bowl = this.ring,
      { w: W, h: H } = this.cam,
      far = (d: number) =>
        this.wave != null &&
        Math.hypot(this.pos[d][0] - this.venueAt[0], this.pos[d][1] - this.venueAt[1]) > this.wave * M
    const S = this.net.pack.stations
    const boxes: Box[] = [...this.keepOut]
    /** 名字用正文色，人数接在后面用自己的颜色。写成了就返回字占的地方 */
    const place = (
      name: string,
      count: string,
      at: Pt,
      o: { size: number; tone?: string; weight?: number; gap: number; must?: boolean; button?: boolean; dim?: boolean },
    ): Box | null => {
      const font = `${o.weight ?? 400} ${o.size}px ${FONT}`,
        strong = `600 ${o.size}px ${FONT}`
      g.font = font
      const w1 = g.measureText(name).width
      g.font = strong
      const w = w1 + (count ? 5 + g.measureText(count).width : 0),
        spot = spotFor(
          { at, gap: o.gap, w: w + (o.button ? BUTTON : 0), h: o.button ? 30 : o.size * 1.3 },
          [W, H],
          boxes,
          (b) => this.litter.under(b),
          this.wrote.get(name),
          o.must,
        )
      if (!spot) return null
      this.wrote.set(name, spot.i)
      boxes.push(spot.box)
      const x = spot.box[0] + 4,
        y = (spot.box[1] + spot.box[3]) / 2,
        alpha = o.dim ? 0.6 : 1
      g.textBaseline = 'middle'
      g.lineJoin = 'round'
      g.fillStyle = g.strokeStyle = night.land
      g.lineWidth = 4
      g.globalAlpha = 0.85
      // 底下有灯，垫一小块地面色；没有灯，描个边就够
      if (this.litter.under(spot.box) > 0.12) g.fillRect(x - 4, spot.box[1], w + 8, spot.box[3] - spot.box[1])
      else {
        g.font = font
        g.strokeText(name, x, y)
        g.font = strong
        if (count) g.strokeText(count, x + w1 + 5, y)
      }
      g.globalAlpha = alpha
      g.font = font
      g.fillStyle = night.ink
      g.fillText(name, x, y)
      if (count) {
        g.font = strong
        g.fillStyle = o.tone ?? night.lost
        g.fillText(count, x + w1 + 5, y)
      }
      return [x, spot.box[1], x + w, spot.box[3]]
    }
    const [vx, vy] = this.project(this.venueAt)
    boxes.push([vx - bowl, vy - bowl * FLAT, vx + bowl, vy + bowl * FLAT])
    // 字不压在别处的红点上
    for (const d of this.songs ? [] : this.order.slice(0, 60)) {
      if (v.stranded[d] < 15) break
      const [x, y] = this.station(d),
        r = this.reach(d) * 0.8
      boxes.push([x - r, y - r, x + r, y + r])
    }
    // 单看一条路时，场馆的名字别压住两头的圈
    for (const e of this.solo?.ends ?? []) {
      const [x, y] = this.project(e.at)
      boxes.push([x - 10, y - 10, x + 10, y + 10])
    }
    // 场馆名后面还要放一个按钮
    const own = place(shortName(this.venue.name), '', [vx, vy], {
        size: 16,
        weight: 500,
        gap: bowl + 9,
        must: true,
        button: true,
      }),
      tag: Pt = own ? [own[2] + 10, (own[1] + own[3]) / 2] : [vx + bowl + 9, vy]
    this.rest = {
      r: bowl,
      side: !own || own[0] > vx ? [1, 0] : own[2] < vx ? [-1, 0] : [0, tag[1] < vy ? -1 : 1],
    }
    const of = (d: number): Pt => {
      const [x, y] = this.station(d)
      return [x, y]
    }
    if (this.solo) {
      for (const e of this.solo.ends) {
        const [x, y] = this.project(e.at),
          // 点落在看台里面的，字写到看台外面去
          inside = Math.hypot(x - vx, y - vy) < bowl + 12
        place(e.name, e.count, [x, y], {
          size: 15,
          weight: 500,
          tone: this.solo.stop < 0 ? night.ink : this.late.has(this.solo.stop) ? night.lost : night.bus,
          gap: inside ? bowl + 16 : 13,
          must: true,
        })
      }
      return tag
    }
    const songs = this.songs
    for (const d of new Set([songs ? this.home : this.selected, this.hover]))
      if (d >= 0)
        place(
          placeText(S[d].n),
          songs ? songs.say(d) : this.whole && v.stranded[d] >= 1 ? about(v.stranded[d]) : '',
          of(d),
          {
            size: 15,
            weight: 500,
            tone: songs && songs.tiers[d] ? night.lamp : undefined,
            gap: this.reach(d) + 11,
            must: true,
          },
        )
    // 点中的片区怎么走：上车、换乘的站写出名字；坐不到家门口的，下车的站也写
    for (const d of new Set([...this.route.map((l) => l.from), ...this.route.slice(-1).map((l) => l.to)]))
      if (d !== (songs ? this.home : this.selected)) place(placeText(S[d].n), '', of(d), { size: 13, gap: 9 })
    if (songs) {
      // 坐地铁的人多的片区写上还能听几首；一首也听不了、只剩一两首的先写
      const most = this.cam.k > 900000 ? 34 : W < 640 ? 7 : Math.min(15, Math.round((W * H) / 52000)),
        // 换乘的站已经写过名字；住处那个圈别压住
        named = new Set([this.home, this.hover, ...this.route.flatMap((l) => [l.from, l.to])]),
        ring = this.home >= 0 ? this.reach(this.home) + 7 : 0,
        big = this.quiet ? [] : [...this.order].sort((a, b) => weight(songs, v, b) - weight(songs, v, a))
      if (ring) {
        const [x, y] = of(this.home)
        boxes.push([x - ring, y - ring, x + ring, y + ring])
      }
      let n = 0
      for (const d of big.slice(0, 220)) {
        if (n >= most) break
        const [x, y] = of(d)
        if (named.has(d) || !this.inside(x, y, 0)) continue
        const tone = songs.tiers[d] ? night.lamp : undefined
        if (place(placeText(S[d].n), songs.say(d), [x, y], { size: 13, tone, gap: this.reach(d) + 5 })) n++
      }
      return tag
    }
    if (v.shuttle)
      for (const s of v.shuttle.stops) {
        const n = this.late.get(s.stop),
          [x, y] = of(s.stop),
          off = Math.hypot(x - vx, y - vy)
        const name = placeText(S[s.stop].n),
          count = n ? `${n} 班接不上` : about(s.riders),
          tone = n ? night.lost : night.bus,
          // 挨着看台的，字写到看台外面去，不压场馆的名字和按钮
          gap = off < bowl + 18 ? bowl + 14 : 11
        // 两个去处挨得近，字就离远一点写，别叠在一起；实在没有空地才照旧写
        if (![0, 16, 34].some((more) => place(name, count, [x, y], { size: 13, tone, gap: gap + more })))
          place(name, count, [x, y], { size: 13, tone, gap, must: true })
      }
    const zoomed = this.cam.k > 900000,
      dim = this.selected >= 0
    if (this.whole) {
      // 人数最多的几个片区写出名字和人数；放大以后多写一些
      const most = zoomed ? 30 : W < 640 ? 6 : 9,
        // 小场子一共才几十人赶不上，三五个人的片区也写出来
        least = zoomed ? 1 : Math.min(10, Math.max(3, v.totals.stranded * 0.06))
      let n = 0
      for (const d of this.order.slice(0, zoomed ? 200 : 40)) {
        if (n >= most || v.stranded[d] < least) break
        const [x, y] = of(d)
        if (d === this.selected || d === this.hover || !this.inside(x, y) || far(d)) continue
        if (place(placeText(S[d].n), about(v.stranded[d]), [x, y], { size: 13, gap: this.reach(d) + 5, dim })) n++
      }
      return tag
    }
    const bins = v.strandedGrid.length / v.demand.length
    const b = Math.min(bins - 1, Math.max(0, Math.round((t - v.t0) / v.gridStep)))
    let n = 0
    for (const d of this.order) {
      if (n >= (zoomed ? 30 : W < 640 ? 6 : 10)) break
      const lost = v.strandedGrid[d * bins + b]
      if (lost < 20 && !zoomed) continue
      const [x, y] = of(d)
      if (!this.inside(x, y, 0) || d === this.selected || d === this.hover) continue
      if (place(placeText(S[d].n), lost >= 1 ? about(lost) : '', [x, y], { size: 13, gap: this.reach(d) + 5, dim })) n++
    }
    return tag
  }

  // ───────── 场馆近景 ─────────
  /** 从场馆走到这一站的路：先用高德步行规划的，再用街区里的步道，都没有就照横平竖直的街猜一条 */
  private wayTo(station: number): Way {
    const name = this.net.pack.stations[station].n,
      hall = hallOf(this.venue.id),
      asked = this.walks.get(name)?.map((p) => this.meters(p)),
      real = (asked && tidy(asked)) ?? walkLine(this.venue.id, name)?.pts.map((p) => this.meters(p))
    // 场馆画在站口外的，高德的走法从原来那个点量起：先走到那里
    return wayOf(leaving(hall, real ? (this.aside ? [[0, 0], ...real] : real) : corner(this.meters(this.pos[station]))))
  }
  private meters(p: Pt): Pt {
    return [(p[0] - this.venueAt[0]) / M, (p[1] - this.venueAt[1]) / M]
  }
  /** 接驳车从哪里开。没选上客点，就从场馆边上朝人最多的那个去处开，不画假的停车场 */
  private curb(): Curb | null {
    const v = this.view!,
      p = v.scenario.pickup,
      hall = hallOf(this.venue.id)
    if (!v.shuttle?.runs.length) return null
    const spot = p && this.meters(world(p.lng, p.lat)),
      stops = [...v.shuttle.stops].sort((a, b) => b.riders - a.riders)
    let way: Way
    if (spot && Math.hypot(...spot) > 1) way = wayOf(leaving(hall, corner(spot)))
    else {
      const out = leaving(
          hall,
          this.pathTo(stops[0].stop).pts.map((q) => this.meters(q)),
        ),
        [a, b] = [out[0], out[1] ?? out[0]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      way = wayOf([a, [a[0] + ((b[0] - a[0]) / l) * 60, a[1] + ((b[1] - a[1]) / l) * 60]])
    }
    const n = way.x.length - 1,
      from: Pt = [this.venueAt[0] + way.x[n] * M, this.venueAt[1] + way.y[n] * M]
    this.busWays = new Map(
      stops.map((s) => {
        // 高德的路线从场馆中心或上客点算起，离上客点太近的那一截不要
        const rest = this.pathTo(s.stop).pts.filter((q) => Math.hypot(q[0] - from[0], q[1] - from[1]) > 60 * M),
          far = rest.length ? rest : [this.pos[s.stop]]
        return [s.stop, poly([from, ...far])]
      }),
    )
    return { way, walk: p?.walk ?? SHUTTLE_DEFAULT.walk }
  }
  /** 手已经放到「看站口」上了，先把人摆好，落下去的头一下不顿 */
  warm() {
    if (this.stale && this.view) this.arrange()
  }
  /** 近景的人和站牌摆好 */
  private arrange() {
    this.stale = false
    const v = this.view!,
      f = this.flow
    this.scene = null
    this.lasts = []
    if (!f?.gates.length || !this.crowd) return
    this.lasts = f.gates.map((g) => lastsOf(this.ran, f, g.station))
    this.scene = sceneOf(
      v,
      f,
      this.crowd.unit,
      hallOf(this.venue.id),
      f.gates.map((g) => this.wayTo(g.station)),
      this.curb(),
    )
  }
  private fixed(g: CanvasRenderingContext2D, cam = this.cam) {
    return fixedOn(
      g,
      cam,
      this.venueAt,
      hallOf(this.venue.id),
      shortName(this.venue.name),
      stayText(last(this.flow?.noTrain)),
      this.keepOut,
    )
  }
  private stands: { n: number; of: string; seats: Float32Array } | null = null
  private drawNear(g: CanvasRenderingContext2D, t: number) {
    if (this.stale) this.arrange()
    const v = this.view!,
      f = this.flow,
      hall = hallOf(this.venue.id),
      { pitch, s } = this.seatSize,
      [cx, cy] = this.project(this.venueAt)
    // 封了站、撤了车，新结果先到、人流后到的那一会儿，站数对不上，牌子先不画
    this.signs =
      this.scene && f && fits(this.scene, v) ? signsAt(this.scene, f, v, this.ran, this.lasts, t, this.whole) : []
    // 刚打开时只标在排队的，最多两处；播放起来、动过以后别的站再出来
    if (this.hush) {
      const wait = this.signs.filter((x) => /^排队/.test(x.count)).sort((a, b) => b.size - a.size)
      this.signs = (wait.length && !this.seen ? wait.slice(0, 2) : this.signs).map((x) => ({ ...x, notes: [] }))
    }
    if (this.seen)
      this.signs = this.signs.map((x) => {
        const r = seenOf(x.name.split(' ')[0])
        return r
          ? {
              ...x,
              count: `千舆 ${r.seen}%，推演 ${r.ours}%`,
              tone: r.off ? 'lost' : 'ink',
              notes: [],
              size: r.seen,
            }
          : x
      })
    this.stay = f && !this.hush ? valueOf(f.noTrain, this.whole ? Infinity : t - f.t0) : 0
    // 流水还没到：先画坐满的看台，按走出场馆的人数空掉座位
    let seated: { seats: Float32Array; n: number } | null = null
    if (!this.scene) {
      const n = this.bySeat.length
      if (this.stands?.n !== n || this.stands.of !== this.venue.id)
        this.stands = { n, of: this.venue.id, seats: stand(hall, n) }
      const i = Math.min(v.exitCum.length - 1, Math.max(0, Math.round(t - v.t0))),
        all = v.exitCum[v.exitCum.length - 1] || 1
      seated = { seats: this.stands.seats, n: this.whole ? 0 : Math.round(n * (1 - v.exitCum[i] / all)) }
    }
    const trains: Train[] = []
    if (!this.whole) {
      const net = f ? this.ran : this.net,
        load = new Map(f ? movingAt(f, net, t).map((m) => [m.trip, m.n]) : []),
        last = new Set(this.lasts.flat().map((l) => l.trip)),
        // 只画停在这几个站的线
        lines = new Set(this.lasts.flat().map((l) => l.line))
      for (const [id, { line }] of net.trips.entries()) {
        const p = lines.has(line) ? this.trainAt(id, t, net) : null
        if (!p || Math.hypot(p[0] - this.venueAt[0], p[1] - this.venueAt[1]) > 2.2 * KM) continue
        // 一列车约 120 米
        trains.push({
          body: [-60, -20, 20, 60].map((d) => [p[0] + p[2] * d * M, p[1] + p[3] * d * M]),
          as: last.has(id) ? 'last' : (load.get(id) ?? 0) >= 1 ? 'full' : 'other',
        })
      }
    }
    const rest = this.fixed(g),
      vat = this.project(this.venueAt),
      fly = smooth(this.low),
      [from, to] = this.beside,
      { r, side } = this.rest,
      more = this.ring - r,
      fixed =
        this.low < 1
          ? hungAt(rest, [
              vat[0] + lerp(from[0] + side[0] * more, to[0], fly),
              vat[1] + lerp(from[1] + side[1] * more, to[1], fly),
            ])
          : rest
    this.tag = knobOf(fixed)
    if (this.low === 1) this.hold(1, this.tag, vat)
    this.near.draw({
      g,
      cam: this.cam,
      at: this.venueAt,
      hall,
      name: shortName(this.venue.name),
      stay: this.stay,
      scene: this.scene,
      signs: this.seen && (this.four || this.cam.w < 600) ? [] : this.signs,
      trains,
      buses: this.whole
        ? []
        : (v.shuttle?.runs ?? []).flatMap((r) => {
            const path = this.busWays.get(r.stop),
              u = (t - r.dep) / (r.arr - r.dep)
            return path && u >= 0 && u <= 1 ? [{ path, f: u, riders: r.riders }] : []
          }),
      t,
      whole: this.whole,
      low: this.low,
      seated,
      city: (i) => {
        const as = this.seatState(i, t)
        if (!as) return null
        const p = seatAt(i)
        return { x: cx + p[0] * pitch, y: cy + p[1] * pitch, s, lost: as === 2 }
      },
      shape: outline(this.cam, this.venue.id),
      fixed,
      busy: this.keepOut,
      seen: this.seen,
    })
    if (this.seen && (this.four || this.cam.w < 600) && this.low === 1) this.beside4(g)
  }
  /** 四个圈都在画面里时挨得近，牌子放不下：站名和两个占比直接写在圈旁边 */
  private beside4(g: CanvasRenderingContext2D) {
    const at = this.signs.flatMap((x) => {
      const r = seenOf(x.name.split(' ')[0]),
        gate = this.view!.gates.find((y) => this.net.pack.stations[y.station].n === x.name.split(' ')[0])
      return r && gate
        ? [
            {
              name: x.name.split(' ')[0],
              say: this.cam.w < 600 ? `${r.seen}% 对 ${r.ours}%` : `千舆 ${r.seen}%，推演 ${r.ours}%`,
              off: r.off,
              p: this.station(gate.station),
            },
          ]
        : []
    })
    g.save()
    g.textBaseline = 'middle'
    for (const x of at) {
      // 右边紧挨着另一个圈的，写到左边
      const left = at.some((y) => y !== x && y.p[0] > x.p[0] + 30 && Math.abs(y.p[1] - x.p[1]) < 40),
        tx = x.p[0] + (left ? -26 : 26),
        up = !left ? 0 : this.cam.w < 600 ? -16 : 8
      g.textAlign = left ? 'right' : 'left'
      for (const [text, font, dy] of [
        [x.name, `14px ${FONT}`, -20],
        [x.say, `600 16px ${FONT}`, 0],
      ] as const) {
        g.font = font
        const w = g.measureText(text).width
        g.fillStyle = 'rgba(12,18,21,.82)'
        g.fillRect(left ? tx - w - 5 : tx - 5, x.p[1] + up + dy - 11, w + 10, 22)
        g.fillStyle = x.off && !dy ? night.lost : night.ink
        g.fillText(text, tx, x.p[1] + up + dy)
      }
    }
    g.restore()
  }
}
/** 住在每个片区，稳妥还能听几首返场：第几档，和写在名字后面的「1 首」 */
export interface SongMap {
  tiers: ArrayLike<number>
  say: (d: number) => string
}
/** 先写哪几个片区的名字：住得多的，越听不了几首的越靠前 */
const weight = (m: SongMap, v: View, d: number) => v.demand[d] * [6, 4, 2, 1][m.tiers[d]]
/** 场馆名后面那个按钮占多宽 */
const BUTTON = 82
