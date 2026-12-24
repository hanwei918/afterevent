/** 从场馆周边每个车站、每一分钟出发的行程表。只跟路网有关，换了散场参数不用重算 */
import type { Network } from './network.ts'
import { NEVER, makeWorkspace, scanFrom } from './scan.ts'

export interface StationPlan {
  station: number
  /** [分钟][目的站] → 最早到达时刻 */
  arrive: Int32Array[]
  /** [分钟][目的站] → 第一趟车；步行即到或本站是 -1 */
  firstTrip: Int32Array[]
  /** [分钟][目的站] → 途中在另一个场馆站换上的车，会占掉那边的位子；没有是 -1 */
  viaTrip: Int32Array[]
  /** 车次 → 在本站的发车时刻 */
  depAt: Map<number, number[]>
  /** 这一分钟该上车的目的站：第一趟车正好此刻发出，或者就在本站 */
  due: Int32Array[]
  /** 这一分钟起再也到不了的目的站 */
  dead: Int32Array[]
  /** 目的站 → 最晚几点进到站台还能到；到不了是 -1 */
  cliff: Int32Array
  /** [分钟][站台] → 最早几点能在那里上车；到不了的记成最大的数。再加开几趟车时，靠它认出哪些分钟不用重扫 */
  ready: Int16Array[]
}
export interface PlanTable {
  t0: number
  t1: number
  stations: StationPlan[]
}

/** 相邻站之间走得到的，算作「坐到隔壁站再走回去」 */
export interface FootLink {
  from: number
  to: number
  min: number
}

export function footLinks(net: Network, maxKm = 1.2, metersPerMin = 75, detour = 1.3): FootLink[] {
  const out: FootLink[] = []
  const s = net.pack.stations
  for (let a = 0; a < s.length; a++)
    for (let b = 0; b < s.length; b++) {
      if (a === b || s[a].x == null || s[b].x == null) continue
      const km = distKm(s[a].x!, s[a].y!, s[b].x!, s[b].y!)
      if (km <= maxKm) out.push({ from: a, to: b, min: Math.ceil((km * 1000 * detour) / metersPerMin) })
    }
  return out
}

export function distKm(x1: number, y1: number, x2: number, y2: number): number {
  const r = Math.PI / 180
  const dx = (x2 - x1) * r * Math.cos(((y1 + y2) / 2) * r),
    dy = (y2 - y1) * r
  return Math.hypot(dx, dy) * 6371
}

/** 加开了几趟车以后，某一分钟的走法会不会变。ready 是没加开时各站台最早几点能上车。
 *  坐得上某趟加开的车，又能比原来更早（或一样早）站到哪个站台，才可能变；不然这一分钟怎么走都和原来一样 */
function changedBy(net: Network, had: number): (ready: Int16Array) => boolean {
  const { platforms } = net.pack
  const add = net.trips.slice(had).map((t) => ({
    dep: t.dep,
    arr: t.arr,
    at: t.stops.map((s) => net.platformsAt[s].find((p) => platforms[p][1] === t.line && platforms[p][2] === t.dir)!),
  }))
  return (ready) =>
    add.some(({ at, dep, arr }) => {
      let on = false
      for (let k = 0; k + 1 < at.length; k++) {
        on ||= ready[at[k]] <= dep[k]
        if (!on) continue
        const q = at[k + 1],
          xs = net.xferTo[q],
          ms = net.xferMin[q]
        if (arr[k + 1] <= ready[q]) return true
        for (let j = 0; j < xs.length; j++) if (arr[k + 1] + ms[j] <= ready[xs[j]]) return true
      }
      return false
    })
}

/** base：没加开时的路网和行程表（stations 和 foot 要一样），net 是在它后面多接了几趟车，也可以就是它。
 *  加开影响不到的那些分钟直接沿用，只扫会变的和它没有的；结果和从头算一样 */
export function buildPlans(
  net: Network,
  stations: number[],
  opt: {
    t0?: number
    t1?: number
    foot?: FootLink[]
    base?: { net: Network; plans: PlanTable }
  } = {},
): PlanTable {
  const t0 = opt.t0 ?? 20 * 60,
    t1 = opt.t1 ?? net.tMax
  const foot = opt.foot ?? footLinks(net)
  const ws = makeWorkspace(net)
  const nS = net.nStations
  const base = opt.base,
    had = base?.net.trips.length ?? 0,
    changed = base && changedBy(net, had)
  const watch = new Uint8Array(net.nPlatforms)
  for (const s of stations) for (const p of net.platformsAt[s]) watch[p] = 1
  return {
    t0,
    t1,
    stations: stations.map((station) => {
      const was = base?.plans.stations.find((x) => x.station === station),
        depAt = new Map<number, number[]>(was?.depAt)
      for (let i = was ? had : 0; i < net.trips.length; i++) {
        const t = net.trips[i]
        for (let k = 0; k + 1 < t.stops.length; k++)
          if (t.stops[k] === station) {
            if (!depAt.has(i)) depAt.set(i, [])
            depAt.get(i)!.push(t.dep[k])
          }
      }
      const cliff = new Int32Array(nS).fill(-1),
        me: StationPlan = {
          station,
          arrive: [],
          firstTrip: [],
          viaTrip: [],
          depAt,
          due: [],
          dead: [],
          cliff,
          ready: [],
        }
      for (let t = t0; t <= t1; t++) {
        const i = base ? t - base.plans.t0 : -1,
          row = was?.ready[i]
        if (was && row && !changed!(row)) {
          me.arrive.push(was.arrive[i])
          me.firstTrip.push(was.firstTrip[i])
          me.viaTrip.push(was.viaTrip[i])
          me.due.push(was.due[i])
          me.dead.push(was.dead[i])
          me.ready.push(row)
          for (let d = 0; d < nS; d++) if (was.arrive[i][d] < NEVER) cliff[d] = t
          continue
        }
        const r = scanFrom(net, [{ station, at: t }], ws, undefined, watch)
        const up = new Int16Array(net.nPlatforms)
        for (let p = 0; p < up.length; p++) up[p] = Math.min(ws.ready[p], 0x7fff)
        me.ready.push(up)
        const rail = r.arrive.slice()
        for (const f of foot) {
          const a = rail[f.from] + f.min
          if (rail[f.from] < NEVER && a < r.arrive[f.to]) {
            r.arrive[f.to] = a
            r.firstTrip[f.to] = r.firstTrip[f.from]
            r.viaTrip![f.to] = r.viaTrip![f.from]
          }
        }
        const go: number[] = [],
          no: number[] = []
        for (let d = 0; d < nS; d++) {
          if (r.arrive[d] >= NEVER) {
            no.push(d)
            continue
          }
          cliff[d] = t
          const f = r.firstTrip[d]
          if (f < 0 || depAt.get(f)?.find((x) => x >= t) === t) go.push(d)
        }
        me.arrive.push(r.arrive)
        me.firstTrip.push(r.firstTrip)
        me.viaTrip.push(r.viaTrip!)
        me.due.push(Int32Array.from(go))
        me.dead.push(Int32Array.from(no))
      }
      return me
    }),
  }
}

/** 先粗看一眼，不排整张表：net 在 base 后面多接了几趟车，每个场馆站到各处最晚几点进站还来得及、哪些地方能比原来早到。
 *  隔几分钟才扫一行，所以最晚的时刻可能宽几分钟，不会窄 */
export function glance(
  net: Network,
  base: { net: Network; plans: PlanTable },
  foot: FootLink[],
  every = 3,
): { cliff: Int32Array; sooner: Uint8Array }[] {
  const changed = changedBy(net, base.net.trips.length),
    ws = makeWorkspace(net),
    { t0 } = base.plans
  return base.plans.stations.map((was) => {
    const cliff = was.cliff.slice(),
      sooner = new Uint8Array(net.nStations)
    for (let t = t0; t <= net.tMax; t += every) {
      const row = was.ready[t - t0],
        old = was.arrive[t - t0]
      if (row && !changed(row)) continue
      const { arrive } = scanFrom(net, [{ station: was.station, at: t }], ws)
      const see = (d: number, at: number) => {
        cliff[d] = Math.max(cliff[d], t + every - 1)
        if (at < (old ? old[d] : NEVER)) sooner[d] = 1
      }
      for (let d = 0; d < arrive.length; d++) if (arrive[d] < NEVER) see(d, arrive[d])
      for (const f of foot) if (arrive[f.from] < NEVER) see(f.to, arrive[f.from] + f.min)
    }
    return { cliff, sooner }
  })
}
