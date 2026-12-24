/** 一场活动的全部设定，以及从设定算出结果的入口。浏览器后台线程和命令行共用 */
import {
  buildNetwork,
  leastChange,
  unpackTrips,
  type Network,
  type NetworkPack,
  type Trip,
} from '../../engine/network.ts'
import { buildPlans, distKm, footLinks, glance, type FootLink, type PlanTable } from '../../engine/plans.ts'
import { simulate, type Access, type CrowdParams, type CrowdResult } from '../../engine/crowd.ts'
import {
  estimateDrive,
  extendTrips,
  lastFullTrip,
  planShuttles,
  thicken,
  type Extension,
  type ShuttlePlan,
  SHUTTLE_DEFAULT,
} from '../../engine/levers.ts'
import { makeWorkspace, NEVER, routeTo, scanFrom, type Leg } from '../../engine/scan.ts'
import { lineText, placeText } from '../text/text.ts'
import { venueIn, type Place } from './spot.ts'

export type Service = 'weekday' | 'weekend'

export interface Venue {
  id: string
  name: string
  full: string
  alias?: string[]
  lng: number
  lat: number
  /** 能坐多少人；auto 的没有核对过，这里只是填人数的上限，座位数看 seats */
  capacity: number
  /** 自动估的场馆才写：有公开来源的座位数 */
  seats?: number
  /** 车站和路程是自动估的，没有现场核对，见 spot.ts */
  auto?: true
  /** 常见的一场：多少人、几点散 */
  typical?: { attendance: number; end: number; usual?: number; rush?: Record<string, number>; note?: string }
  access: {
    station: string
    walk: number
    gatePerMin: number
    meters: number
    /** 路程有公布值 */ measured?: boolean
  }[]
  note?: string
  /** 散场放行的现场做法，有公开报道的才写 */
  flow?: string
  /** 查到过的观众常住地：外地占比，和本地观众在各区的占比 */
  origin?: { label: string; source: string; scope: string; visitors: number; districts: Record<string, number> }
}

export interface Scenario {
  venue: string
  service: Service
  /** 具体哪一天，YYYY-MM-DD；填了就按它问高德，也印在协调会单上 */
  date?: string
  /** 这一场叫什么，自己起的。只写在单子、网址和「我的场次」里，不影响人数 */
  name?: string
  /** 散场时刻，分钟 */
  end: number
  /** 请主办方提前散场时才有：原定几点散。end 是提前以后的，不做安排时按原定算 */
  orig?: number
  attendance: number
  metroShare: number
  /** 外地观众比例：散场后回市区酒店，而不是回家 */
  visitorShare: number
  clearMin: number
  earlyShare: number
  baseLoad: number
  /** 主要站口（放行最快的那个站）的进站速度，1 = 默认 */
  gateFactor: number
  /** 其余站口的进站速度，1 = 默认。两样分开，是因为闸机全开往往只在一个站 */
  gateRest: number
  /** 照自己那场的客流定过的站口：站名 → 平时每分钟放多少人，换掉我们估的。见 analysis/tune.ts */
  gateAs?: Record<string, number>
  /** 散场时请地铁把站口放开：站名 → 每分钟放进多少人。开闸、免检、多开口都行，写的是要达到的速度 */
  gateTo?: Record<string, number>
  /** 站口给赶末班的人单开一条通道：照排就会没车的人里，有多少会走它。0 是没开 */
  lane: number
  /** 散场人流走路每分钟多少米。默认取北京市地方标准 DB11/1666-2019 的中间：最拥挤的公共空间 69，体育场馆集中退场 46 */
  pace: number
  /** 延时加开：线路名 → 分钟 */
  extend: Record<string, number>
  /** 只延一个方向的线：线路名 → 第几个方向（0 是线路表上从头开到尾）。没写的线两个方向都延 */
  oneWay?: Record<string, number>
  /** 官方公告的延时：某线在某站延到几点；to 写明只延往哪个方向（终点站名） */
  notice?: Notice[]
  /** 场馆站每条线每个方向加开的空车临客列数 */
  specials: number
  buses: number
  busStops: number
  /** 地铁照惯例会加开的临客：场馆周边每条线每个方向几列，均匀插在图定车之间。公告写了间隔的线看 rush，不看它 */
  usual: number
  /** 公告的活动运行图：线路名 → 散场时几分钟一班 */
  rush?: Record<string, number>
  /** 这些加密的车从散场后 10 分钟起，撑到散场后几分钟；0 是没有加密。公告都只写「散场阶段」，没写到几点 */
  rushMin: number
  /** 我们另外请地铁把加密再多撑几分钟：接在 rushMin 后面。没有加密的场次不管用 */
  rushMore?: number
  /** 自己谈下来的价：包一辆车多少元。没填按参考价 BUS_YUAN。只管钱，不影响人数 */
  busYuan?: number
  /** 一个引导员多少元。没填就是没填，不替人编一个 */
  crewYuan?: number
  /** 网约车上车点同时能停几辆。没填按 CAB_BAYS；只管算多久接得完，不影响人数 */
  cabBays?: number
  /** 一辆网约车从进车位到开走几分钟。没填按 CAB_MIN */
  cabMin?: number
  /** 不看各站排队、只按平时最快的路走的人占多少 */
  blind: number
  /** 坐到离家那一站几公里以内，就算能到家（骑车或短途打车接上） */
  lastMile: number
  /** 观众偏向住得近：每远这么多公里，来的意愿降到约三分之一；0 = 全市一样 */
  near: number
  /** 主办方的售票分布：区 → 占比。没写的区按人口分剩下的份额；空 = 全按人口 */
  tickets?: Record<string, number>
  /** 场馆走到各站的路程（米），高德步行规划给的；没有就用按直线估的 */
  walks?: Record<string, number>
  /** 接驳车在哪上客；没选就从场馆中心点算 */
  pickup?: Pickup
  /** 当晚封站、不能进的车站，按公告填 */
  closed?: string[]
  /** 接驳车不停的站；没写就用默认的几个 */
  noStop?: string[]
  /** 自己排除的去处：交管不让停、不想往那边开的站。和上面默认不停的合在一起 */
  skip?: string[]
  /** 接驳去处已经写进协调会单时，只开往这几个站（站号），不再重新挑 */
  onlyStops?: number[]
  /** 加开空车按几点散场排的；没写就跟着散场时刻走 */
  specialEnd?: number
  /** 外部数据更新的次数；变了就要重算 */
  rev?: number
  // 下面三项只在「依据」页单独试算时才写，见 apart.ts。平时没有，就照没有这回事算
  /** 进了闸机，走到站台几分钟 */
  inside?: number
  /** 换乘至少留几分钟；同台换乘除外 */
  change?: number
  /** 走出场馆时还有车、排队才会赶不上的人，几成肯听引导去坐接驳车。出门时就没车的人不看它，都算去坐 */
  heed?: number
}

export interface Pickup {
  name: string
  lng: number
  lat: number
  /** 从场馆走过去几分钟 */ walk: number
}
export interface Notice {
  line: string
  station: string
  until: number
  to?: string
}

export interface Packs {
  networks: Record<Service, NetworkPack>
  /** 核对过的几个排在前面；别处当场馆时，第一次用到会现拼一个添在后面 */
  venues: Venue[]
  /** 常办活动、还没逐项核对的地方 */
  places?: Place[]
  /** 站名 → 3 公里内常住人口 */
  population: Record<string, number>
  /** 站名 → 外地观众住宿权重 */
  hotels: Record<string, number>
  /** 站名 → 所在区 */
  district?: Record<string, string>
}

/** 决定一晚开哪些车的那几项 */
export type NetPart = Pick<
  Scenario,
  'service' | 'extend' | 'oneWay' | 'specials' | 'venue' | 'end' | 'notice' | 'closed' | 'specialEnd'
> &
  Partial<Pick<Scenario, 'usual' | 'rush' | 'rushMin' | 'rushMore' | 'change'>>

/** 走路就能到的范围，不算地铁客流 */
export const WALK_HOME_KM = 2.5
export const HEADWAY = 10
/** 天安门、长安街一带默认不派接驳车：那里停大巴要另外审批。这是我们的假设，可以在「怎么办」里改 */
export const NO_STOP = [
  '木樨地',
  '南礼士路',
  '复兴门',
  '西单',
  '天安门西',
  '天安门东',
  '王府井',
  '东单',
  '建国门',
  '永安里',
  '前门',
]
/** 外地观众选酒店：每远这么多公里，住过去的人降到约三分之一。假设，没有实测 */
export const HOTEL_NEAR_KM = 15
/** 49 座大巴，按坐到八成半算 */
export const BUS_LOAD = 42
/** 包一辆车一晚的参考价：北京经开区 2025 年 3 月包车成交价（4 到 8 小时） */
export const BUS_YUAN = 1800
/** 自动估的场馆，一个方向一晚送不到 60 人（一车半）就不派车：不值得为二十来人跑一趟跨城的车。假设，可以改。
 *  五个核对过的场馆不受这条限制，排出来的和原来一样 */
export const AUTO_WAY = 60
/** 首班接驳车不早于散场后几分钟：再早，上客点还没有几个人 */
export const BUS_FROM = 10
/** 晚散对照看的几个时刻：比原定晚几分钟 */
export const LATER = [0, 10, 20, 30]
export interface Late {
  end: number
  none: number
  plan: number
  /** 晚散时地铁加密仍照原来的钟点收，剩多少人（照这张单；没有安排时就是不做安排）。没有加密、或者没晚，就没有这个数 */
  hold?: number
}
/** 临客集中投放的时段：散场后第几分钟到第几分钟 */
export const SPECIAL_WINDOW = [12, 70] as const
/** 活动运行图从散场后几分钟开始排 */
export const RUSH_FROM = 10

export const DEFAULTS: Omit<Scenario, 'venue' | 'attendance'> = {
  service: 'weekend',
  end: 22 * 60,
  metroShare: 0.4,
  visitorShare: 0.5,
  clearMin: 35,
  earlyShare: 0.05,
  baseLoad: 0.3,
  gateFactor: 1,
  gateRest: 1,
  lane: 0,
  pace: 58,
  extend: {},
  specials: 0,
  buses: 0,
  busStops: 4,
  near: 0,
  usual: 0,
  rushMin: 60,
  blind: 0.1,
  lastMile: 3,
}

/** 我们提的对策一样都不做：延时、加空车、接驳车、赶末班通道、说定的放行速度、加密多撑一会儿。活动加密是地铁自己的安排，不在这里 */
export const BARE = {
  extend: {},
  oneWay: undefined,
  specials: 0,
  buses: 0,
  lane: 0,
  gateTo: undefined,
  rushMore: undefined,
  skip: undefined,
} satisfies Partial<Scenario>
/** 加密撑到散场后几分钟：地铁自己的，加上我们另外请的。没有加密的是 0 */
export const rushTo = (s: Partial<Pick<Scenario, 'rushMin' | 'rushMore'>>): number =>
  s.rushMin! > 0 ? s.rushMin! + (s.rushMore ?? 0) : 0
/** 包一辆车按多少元算：填了自己的价就按自己的 */
export const busFee = (s: Pick<Scenario, 'busYuan'>): number => s.busYuan ?? BUS_YUAN
/** 单价不影响人数：比对是不是同一套设定时，把它抹掉 */
export const unpriced = <T extends Partial<Scenario>>(s: T): T => ({
  ...s,
  busYuan: undefined,
  crewYuan: undefined,
  cabBays: undefined,
  cabMin: undefined,
})
/** 原定几点散；没说要提前的，就是 end */
export const planned = (s: Pick<Scenario, 'end' | 'orig'>): number => Math.max(s.orig ?? s.end, s.end)
/** 比原定早散几分钟 */
export const sooner = (s: Pick<Scenario, 'end' | 'orig'>): number => planned(s) - s.end
/** 早散 n 分钟要改的两项；n 填 0 是照原定散 */
export const endEarly = (s: Pick<Scenario, 'end' | 'orig'>, n: number): Pick<Scenario, 'end' | 'orig'> => ({
  end: planned(s) - n,
  orig: n > 0 ? planned(s) : undefined,
})
/** 什么对策都不做的这一场：散场时刻也回到原定的 */
export const bareOf = (s: Scenario): Scenario => ({ ...s, ...BARE, ...endEarly(s, 0) })
/** 有没有选任何一样对策 */
export const hasMoves = (s: Scenario): boolean =>
  sooner(s) > 0 ||
  s.buses > 0 ||
  s.specials > 0 ||
  s.lane > 0 ||
  (s.rushMore ?? 0) > 0 ||
  Object.values(s.gateTo ?? {}).some((x) => x > 0) ||
  Object.values(s.extend).some((m) => m > 0)

/** 这个地方最多按多少人算。五个场馆按公布的座位数，和问答里说的「最多约 9.1 万人」是同一个数；
 *  自己挑的地方不知道坐得下多少，按默认的再放宽两成半 */
export const roomOf = (v: Pick<Venue, 'capacity' | 'auto'>): number =>
  v.auto ? Math.round((v.capacity * 1.25) / 1000) * 1000 : v.capacity

/** 某个场馆常见的一场 */
export const typical = (
  v: Venue,
): Pick<
  Scenario,
  | 'attendance'
  | 'end'
  | 'usual'
  | 'rush'
  | 'tickets'
  | 'visitorShare'
  | 'walks'
  | 'pickup'
  | 'closed'
  | 'date'
  | 'gateAs'
> => ({
  gateAs: undefined,
  walks: undefined,
  pickup: undefined,
  closed: undefined,
  date: undefined,
  tickets: v.origin?.districts,
  visitorShare: v.origin?.visitors ?? DEFAULTS.visitorShare,
  attendance: v.typical?.attendance ?? Math.round((v.capacity * 0.75) / 1000) * 1000,
  end: v.typical?.end ?? DEFAULTS.end,
  usual: v.typical?.usual ?? 0,
  rush: v.typical?.rush,
})

/** 改一条线的延时，返回要改的两项。minutes 填 0 是取消；dir 是只延第几个方向，不写就是两头都延 */
export function withLine(
  s: Pick<Scenario, 'extend' | 'oneWay'>,
  line: string,
  minutes: number,
  dir?: number,
): Pick<Scenario, 'extend' | 'oneWay'> {
  const { [line]: _, ...extend } = s.extend,
    { [line]: __, ...way } = s.oneWay ?? {}
  if (minutes > 0) {
    extend[line] = minutes
    if (dir != null) way[line] = dir
  }
  return { extend, oneWay: Object.keys(way).length ? way : undefined }
}
/** 多延一条线、一个方向，至少要多送走不做安排时赶不上的 3%，才值得去求地铁；人少的场次至少 10 人。假设，可以改 */
export const lineBar = (base: number): number => Math.max(10, base * 0.03)

/** 只多延这一条线，换回多少人 */
export interface LineGain {
  line: string
  /** 两头都延：多送走几人、要多开几列 */
  saved: number
  trains: number
  /** 只延一头各怎么样；只试靠前的几条 */
  ways?: { dir: number; text: string; saved: number; trains: number }[]
  /** 只要延第几个方向就够，另一头延了也几乎不多送；两头都有用就没有这一项 */
  only?: number
}

/** 「只要延往瀛海方向，多开 3 列」「两个方向都延，多开 6 列」 */
export const gainNote = (r: LineGain): string => {
  const w = r.ways?.find((x) => x.dir === r.only)
  return w ? `只要延${w.text}，多开 ${w.trains} 列` : `两个方向都延，多开 ${r.trains} 列`
}

/** 真延了时的线，按线名排好：先点哪条后点哪条，结果都一样 */
const extended = (s: Pick<Scenario, 'extend'>): [string, number][] =>
  Object.entries(s.extend)
    .filter(([, m]) => m > 0)
    .sort()

/** 行车时间按上客点分开存 */
export const driveKey = (s: Pick<Scenario, 'venue' | 'pickup'>): string =>
  s.pickup ? `${s.venue}|${s.pickup.lng},${s.pickup.lat}` : s.venue

export interface Solved {
  crowd: CrowdResult
  shuttle: ShuttlePlan | null
  /** 接驳车送走的人也算送到 */
  stranded: number
  byBus: number
}

export class Model {
  private nets = new Map<string, Network>()
  private plans = new Map<string, PlanTable>()
  /** 平时的时刻表扫出来的行程表，加开的都拿它当底 */
  private plainPlans = new Map<string, PlanTable>()
  private foot = new Map<string, FootLink[]>()
  private trips = new Map<Service, Trip[]>()
  /** 高德实时行车分钟，按场馆；没有就用估算 */
  liveDrive = new Map<string, Map<number, number>>()
  packs: Packs
  constructor(packs: Packs) {
    this.packs = packs
  }

  venue(id: string): Venue {
    const v = venueIn(this.packs, id)
    if (!v) throw new Error(`没有这个场馆：${id}`)
    return v
  }
  stationId(service: Service, name: string): number {
    const i = this.packs.networks[service].stations.findIndex((s) => s.n === name)
    if (i < 0) throw new Error(`没有这个车站：${name}`)
    return i
  }
  lineId(service: Service, name: string): number {
    const i = this.packs.networks[service].lines.findIndex((l) => l.n === name)
    if (i < 0) throw new Error(`没有这条线：${name}`)
    return i
  }
  /** 某条线的某个方向怎么叫：「往瀛海方向」；环线叫「内环」「外环」。末班常在半路收车，所以按这个方向开得最远的车叫 */
  wayText(service: Service, line: string, dir: number): string {
    const id = this.lineId(service, line),
      net = this.packs.networks[service]
    if (net.lines[id].loop) return net.lines[id].dirs[dir]
    const far = this.baseTrips(service)
      .filter((t) => t.line === id && t.dir === dir)
      .reduce<Trip | null>((a, t) => (a && a.stops.length >= t.stops.length ? a : t), null)
    if (!far) return net.lines[id].dirs[dir]
    return `往${placeText(net.stations[far.stops[far.stops.length - 1]].n).replace(/^(?=\d)/, ' ')}方向`
  }
  /** 这条线延的是哪一头：「8 号线往瀛海方向」。两头都延的只写线名；别的线只延一头时写「17 号线双向」，免得看混 */
  extendName(s: Pick<Scenario, 'service' | 'oneWay'>, line: string): string {
    const way = s.oneWay ?? {},
      both = Object.keys(way).length ? '双向' : ''
    return `${lineText(line)}${way[line] == null ? both : this.wayText(s.service, line, way[line])}`
  }
  /** 今晚这条线只有哪一头收得晚：公告延的和自己请延的合起来看。两头都晚是 undefined */
  laterWay(s: Pick<Scenario, 'service' | 'extend' | 'oneWay' | 'notice'>, line: string): number | undefined {
    const id = this.lineId(s.service, line),
      { lines, stations } = this.packs.networks[s.service]
    const dirs = lines[id].dirs.flatMap((_, dir) => {
      const last = lastFullTrip(this.baseTrips(s.service), id, dir),
        end = last && stations[last.stops[last.stops.length - 1]].n
      return (s.extend[line] > 0 && (s.oneWay?.[line] ?? dir) === dir) ||
        s.notice?.some((x) => x.line === line && (!x.to || x.to === end))
        ? [dir]
        : []
    })
    return dirs.length === 1 ? dirs[0] : undefined
  }
  private km = new Map<Service, Float32Array>()
  /** 站与站的直线公里数，按行排开；没有坐标的记无穷 */
  stationKm(service: Service): Float32Array {
    let k = this.km.get(service)
    if (k) return k
    const st = this.packs.networks[service].stations,
      n = st.length
    k = new Float32Array(n * n).fill(Infinity)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (st[i].x != null && st[j].x != null) k[i * n + j] = distKm(st[i].x!, st[i].y!, st[j].x!, st[j].y!)
    this.km.set(service, k)
    return k
  }
  baseTrips(service: Service): Trip[] {
    let t = this.trips.get(service)
    if (!t) this.trips.set(service, (t = unpackTrips(this.packs.networks[service])))
    return t
  }
  /** 下车后的最后一段：1.2 公里内走路，再远骑车或打车，直线 3 公里约 23 分钟 */
  footOf(service: Service, km = 1.2): FootLink[] {
    const key = `${service}|${km}`
    let f = this.foot.get(key)
    if (!f) {
      const net = this.timetable(service)
      const walk = footLinks(net, Math.min(km, 1.2)),
        k = net.nStations,
        on = new Set(walk.map((x) => x.from * k + x.to))
      this.foot.set(
        key,
        (f = [
          ...walk,
          ...(km > 1.2
            ? footLinks(net, km, 200)
                .filter((x) => !on.has(x.from * k + x.to))
                .map((x) => ({ ...x, min: x.min + 3 }))
            : []),
        ]),
      )
    }
    return f
  }

  private netKey(s: NetPart): string {
    const e = extended(s)
      .map(([l, m]) => `${l}${m}/${s.oneWay?.[l] ?? ''}`)
      .join(',')
    const n = (s.notice ?? []).map((x) => `${x.line}@${x.station}@${x.until}@${x.to ?? ''}`).join(',')
    const near = s.venue ? this.gates(s).map((a) => a.station) : [],
      r = this.dense(s)
    // 临客和活动运行图都跟着散场时刻走，所以有它们时 end 也进键
    return `${s.service}|${e}|${n}|${s.specials ? `${s.specials}@${near[0]}@${s.specialEnd ?? s.end}` : ''}|${r.length ? `${near}@${s.end}@${r.map((x) => `${x.name}${x.headway ?? `+${x.count}`}`)}@${rushTo(s)}` : ''}${s.change ? `|换乘${s.change}` : ''}`
  }
  /** 当晚哪几条线加密、多密：公告写了间隔的照公告，没写的按惯例加几列 */
  private dense(s: NetPart): { name: string; station: number; headway?: number; count?: number }[] {
    if (!s.venue || !(s.rushMin! > 0)) return []
    const pack = this.packs.networks[s.service],
      seen = new Set<string>(),
      out: { name: string; station: number; headway?: number; count?: number }[] = []
    // 一条线经过几个场馆站时，按离场馆最近的那个站排
    for (const a of this.gates(s)) {
      const station = this.stationId(s.service, a.station)
      for (const l of pack.lines) {
        if (!l.seq.includes(station) || seen.has(l.n) || l.own) continue
        seen.add(l.n)
        const headway = s.rush?.[l.n]
        if (headway) out.push({ name: l.n, station, headway })
        else if (!s.rush && s.usual) out.push({ name: l.n, station, count: s.usual })
      }
    }
    return out
  }
  /** 照惯例加开的车，每条线两个方向各几列 */
  rushOf(s: NetPart): { line: string; headway?: number; each: number[] }[] {
    const net = this.network(s),
      by = new Map<string, number[]>()
    for (const t of net.trips) {
      if (!t.rush) continue
      const n = net.pack.lines[t.line].n
      if (!by.has(n))
        by.set(
          n,
          net.pack.lines[t.line].dirs.map(() => 0),
        )
      by.get(n)![t.dir]++
    }
    return this.dense(s)
      .filter((x) => by.has(x.name))
      .map((x) => ({ line: x.name, headway: x.headway, each: by.get(x.name)! }))
  }
  /** 平时的时刻表，什么都没加开 */
  private timetable(service: Service, change?: number): Network {
    return this.network({ service, extend: {}, specials: 0, change } as unknown as Scenario)
  }
  network(s: NetPart): Network {
    const key = this.netKey(s)
    let n = this.recall(this.nets, key)
    if (n) return n
    const plain = this.packs.networks[s.service],
      pack = s.change ? leastChange(plain, s.change) : plain
    const exts: Extension[] = extended(s).map(([l, minutes]) => ({
      line: this.lineId(s.service, l),
      minutes,
      headway: HEADWAY,
      dir: s.oneWay?.[l],
    }))
    const all = this.baseTrips(s.service),
      told: Extension[] = []
    for (const x of s.notice ?? []) {
      // 「延到 1:00」是说这一站的末班：每个方向各自补到那时
      const line = this.lineId(s.service, x.line),
        st = this.stationId(s.service, x.station)
      pack.lines[line].dirs.forEach((_, dir) => {
        const last = lastFullTrip(all, line, dir),
          k = last ? last.stops.indexOf(st) : -1
        if (!last || k < 0 || k === last.stops.length - 1) return
        if (x.to && pack.stations[last.stops[last.stops.length - 1]].n !== x.to) return
        told.push({ line, dir, minutes: 0, until: x.until, station: st, headway: HEADWAY })
      })
    }
    const heads = (l: number) => pack.lines[l].dirs.length,
      planned = extendTrips(all, heads, told)
    // 活动运行图是地铁自己的安排，只照公布的时刻表加密。我们请的延时说好 10 分钟一趟，不能跟着多出车来
    const rush = thicken(
      planned,
      this.dense(s).flatMap((x) => {
        const line = this.lineId(s.service, x.name)
        return pack.lines[line].dirs.map((_, dir) => ({
          station: x.station,
          line,
          dir,
          from: s.end + RUSH_FROM,
          to: s.end + rushTo(s),
          headway: x.headway,
          count: x.count,
        }))
      }),
    )
    const asked = exts.length ? [...extendTrips(all, heads, [...told, ...exts]), ...rush.slice(planned.length)] : rush
    // 我们加的空车插在前面几样都排好以后，哪段最空插哪段
    const from = (s.specialEnd ?? s.end) + SPECIAL_WINDOW[0],
      to = (s.specialEnd ?? s.end) + SPECIAL_WINDOW[1]
    const trips = s.specials
      ? thicken(
          asked,
          this.specialFrom(s).map((x) => ({ ...x, from, to, count: s.specials, special: true })),
        )
      : asked
    // 平时那张表只排一次，加开的车往后接
    n = buildNetwork(pack, trips, trips.length > all.length ? this.timetable(s.service, s.change) : undefined)
    this.remember(this.nets, key, n, 24)
    return n
  }
  private remember<T>(m: Map<string, T>, k: string, v: T, max: number) {
    m.set(k, v)
    if (m.size > max) m.delete(m.keys().next().value!)
  }
  /** 取记着的。用过的挪到最后，满了先丢最久没用的 */
  private recall<T>(m: Map<string, T>, k: string): T | undefined {
    const v = m.get(k)
    if (v === undefined) return v
    m.delete(k)
    m.set(k, v)
    return v
  }

  /** 当晚能进的车站；全封了就当没填 */
  gates(s: Pick<Scenario, 'venue' | 'closed' | 'gateAs'>): Venue['access'] {
    const as = s.gateAs,
      own = this.venue(s.venue).access,
      all = as ? own.map((a) => ({ ...a, gatePerMin: as[a.station] ?? a.gatePerMin })) : own,
      open = all.filter((a) => !s.closed?.includes(a.station))
    return open.length ? open : all
  }
  /** 主要站口：当晚能进的站里放行最快的那个，一样快就取离场馆近的 */
  mainGate(s: Pick<Scenario, 'venue' | 'closed' | 'gateAs'>): Venue['access'][number] {
    return this.gates(s).reduce((a, b) => (b.gatePerMin > a.gatePerMin ? b : a))
  }
  access(s: Scenario): Access[] {
    const main = this.mainGate(s).station
    return this.gates(s).map((a) => ({
      station: this.stationId(s.service, a.station),
      // 站内这几分钟加在走路上：队伍整个往后挪几分钟，到站台的时刻和进了闸机再走几乎一样
      walk: Math.max(1, Math.round((s.walks?.[a.station] ?? a.meters) / s.pace)) + (s.inside ?? 0),
      // 说定了要放到多快的站照说定的算；本来就更快的不会变慢
      gatePerMin: Math.max(
        a.gatePerMin * (a.station === main ? s.gateFactor : (s.gateRest ?? 1)),
        s.gateTo?.[a.station] ?? 0,
      ),
    }))
  }
  planTable(s: Scenario): PlanTable {
    // 行程表从散场前半小时算起；按 30 分钟分档，拖动散场时刻时能复用
    const t0 = Math.min(Math.floor((s.end - 30) / 30) * 30, 22 * 60)
    const key = `${this.netKey(s)}|${s.venue}|${s.closed ?? ''}|${t0}|${s.lastMile}`
    let p = this.recall(this.plans, key)
    if (p) return p
    // 加开只改得动一小部分分钟，其余的照搬平时的表；平时的表散场早晚也共用，只补没扫过的那几行
    const at = `${s.service}|${s.venue}|${s.closed ?? ''}|${s.lastMile}|${s.change ?? ''}`,
      net = this.timetable(s.service, s.change),
      stations = this.access(s).map((a) => a.station),
      foot = this.footOf(s.service, s.lastMile),
      had = this.plainPlans.get(at)
    let plans = had
    if (!plans || plans.t0 > t0) plans = buildPlans(net, stations, { t0, foot, base: had && { net, plans: had } })
    this.remember(this.plainPlans, at, plans, 6)
    p = buildPlans(this.network(s), stations, { t0, foot, base: { net, plans } })
    this.remember(this.plans, key, p, 24)
    return p
  }

  /** 观众散场后要去哪：本地观众按常住人口，外地观众按住宿分布；步行范围内的不算 */
  weights(s: Scenario): Float64Array {
    const v = this.venue(s.venue)
    const st = this.packs.networks[s.service].stations
    const far = st.map((x) => (x.x == null ? false : distKm(v.lng, v.lat, x.x, x.y!) > WALK_HOME_KM))
    const norm = (src: Record<string, number>, pull: (x: (typeof st)[number]) => number = () => 1) => {
      const w = st.map((x, i) => (far[i] ? Math.max(0, src[x.n] ?? 0) * pull(x) : 0))
      const sum = w.reduce((a, b) => a + b, 0)
      return sum > 0 ? w.map((x) => x / sum) : null
    }
    let local =
      norm(
        this.packs.population,
        s.near > 0 ? (x) => Math.exp(-distKm(v.lng, v.lat, x.x!, x.y!) / s.near) : undefined,
      ) ?? st.map((_, i) => (far[i] ? 1 : 0))
    const sold = Object.entries(s.tickets ?? {}).filter(([, x]) => x > 0),
      zone = this.packs.district
    if (sold.length && zone) {
      // 有售票分布时：写明的区按给定份额，区内仍按人口摊到站；没写明的区分剩下的
      const total = sold.reduce((a, [, x]) => a + x, 0),
        k = total > 1 ? 1 / total : 1
      const share = new Map(sold.map(([d, x]) => [d, x * k])),
        rest = Math.max(0, 1 - total * k)
      const sum = new Map<string, number>()
      st.forEach((x, i) => {
        const d = share.has(zone[x.n]) ? zone[x.n] : ''
        sum.set(d, (sum.get(d) ?? 0) + local[i])
      })
      local = st.map((x, i) => {
        const d = share.has(zone[x.n]) ? zone[x.n] : '',
          all = sum.get(d) ?? 0
        return all > 0 ? (local[i] / all) * (d ? share.get(d)! : rest) : 0
      })
    }
    // 外地观众多半住得离场馆不远，所以酒店越远权重越低
    const hotel = norm(this.packs.hotels, (x) => Math.exp(-distKm(v.lng, v.lat, x.x!, x.y!) / HOTEL_NEAR_KM)) ?? local
    return Float64Array.from(local, (x, i) => x * (1 - s.visitorShare) + hotel[i] * s.visitorShare)
  }

  params(s: Scenario): CrowdParams {
    return {
      attendance: s.attendance,
      metroShare: s.metroShare,
      end: s.end,
      clearMin: s.clearMin,
      earlyShare: s.earlyShare,
      baseLoad: s.baseLoad,
      blind: s.blind,
      lane: s.lane,
    }
  }

  drive(s: Scenario): Float64Array {
    const v = this.venue(s.venue)
    const out = estimateDrive(this.network(s), s.pickup?.lng ?? v.lng, s.pickup?.lat ?? v.lat)
    const live = this.liveDrive.get(driveKey(s))
    if (live?.size) {
      // 没查到的站，用已查到的比值把估算整体校一下
      const ratio = [...live]
        .filter(([i]) => out[i] > 0 && Number.isFinite(out[i]))
        .map(([i, m]) => m / out[i])
        .sort((a, b) => a - b)
      const k = ratio.length ? Math.min(2.2, Math.max(0.5, ratio[ratio.length >> 1])) : 1
      for (let i = 0; i < out.length; i++) out[i] *= k
      for (const [i, m] of live) out[i] = m
    }
    return out
  }

  private early = new Map<string, Int32Array>()
  /** 行程表开始之前就断了的片区，最晚几点走出场馆；19 点以后都到不了是 -1。只跟平时的时刻表有关 */
  earlyLast(s: Scenario): Int32Array {
    const key = `${s.service}|${s.venue}|${s.closed ?? ''}|${s.lastMile}|${JSON.stringify(s.walks ?? '')}|${s.pace}|${s.inside ?? ''}|${s.change ?? ''}`
    const hit = this.early.get(key)
    if (hit) return hit
    const net = this.timetable(s.service, s.change),
      foot = this.footOf(s.service, s.lastMile),
      ws = makeWorkspace(net)
    const out = new Int32Array(net.nStations).fill(-1)
    for (const a of this.access(s))
      for (let t = 22 * 60; t >= net.pack.meta.keepFrom; t--) {
        const r = scanFrom(net, [{ station: a.station, at: t }], ws).arrive
        let open = 0
        for (let d = 0; d < out.length; d++) if (r[d] < NEVER) out[d] = Math.max(out[d], t - a.walk)
        for (const f of foot) if (r[f.from] < NEVER) out[f.to] = Math.max(out[f.to], t - a.walk)
        for (let d = 0; d < out.length; d++) if (out[d] < 0) open++
        if (!open) break
      }
    this.early.set(key, out)
    return out
  }

  private crowds = new Map<string, CrowdResult>()
  private solves = new Map<string, Solved>()
  private lefts = new Map<string, number>()
  /** 行车时间是第几批：换了一批，派车要重算 */
  private batch = new WeakMap<object, number>()
  private batches = 0
  /** 同一套设定只仿真一次，按它认。不派接驳车时，跟接驳车有关的设定不算在内 */
  private keyOf(s: Scenario): string {
    const metro = {
      ...unpriced(s),
      extend: this.netKey(s),
      oneWay: undefined,
      date: undefined,
      rev: undefined,
      orig: undefined,
      rushMore: undefined,
    }
    if (!(s.buses > 0))
      return JSON.stringify({
        ...metro,
        buses: 0,
        busStops: 0,
        pickup: undefined,
        noStop: undefined,
        skip: undefined,
        onlyStops: undefined,
        heed: undefined,
      })
    const live = this.liveDrive.get(driveKey(s))
    if (live && !this.batch.has(live)) this.batch.set(live, ++this.batches)
    return JSON.stringify({ ...metro, live: live && this.batch.get(live) })
  }
  /** 只问还剩多少人。配方案、比三档时会反复问到同一套，算过的直接给 */
  left(s: Scenario): number {
    return this.lefts.get(this.keyOf(s)) ?? this.solve(s).stranded
  }

  /** x 是在 s 上再加开几班车：最多能让多少本来赶不上的人赶上。只看哪些片区的走法变了、走出场馆时还有没有车，不管挤不挤得上。
   *  不用仿真，配方案时先拿它给各条线排个队 */
  atMost(s: Scenario, x: Scenario): number {
    const c = this.crowd(s),
      was = this.network(s),
      id = (t: Trip) => `${t.line}/${t.dir}/${t.dep[0]}/${t.stops[0]}/${t.stops.length}`,
      had = new Set(was.trips.filter((t) => t.extra).map(id)),
      more = this.network(x).trips.filter((t) => t.extra && !had.has(id(t)))
    const seen = glance(
        buildNetwork(was.pack, [...was.trips, ...more], was),
        { net: was, plans: this.planTable(s) },
        this.footOf(s.service, s.lastMile),
      ),
      gates = this.access(s)
    let sum = 0
    for (const [exit, m] of c.strandedByExit)
      for (let d = 0; d < m.length; d++)
        if (m[d] > 0 && seen.some((y) => y.sooner[d]) && seen.some((y, k) => exit + gates[k].walk <= y.cliff[d]))
          sum += m[d]
    return sum
  }

  /** 只算地铁这一段 */
  crowd(s: Scenario): CrowdResult {
    const key = this.keyOf({ ...s, buses: 0 })
    let c = this.recall(this.crowds, key)
    if (c) return c
    c = simulate(this.network(s), this.planTable(s), {
      access: this.access(s),
      params: this.params(s),
      weights: this.weights(s),
    })
    this.remember(this.crowds, key, c, 6)
    return c
  }

  private bus(s: Scenario, crowd: CrowdResult): ShuttlePlan {
    const net = this.network(s),
      heed = s.heed ?? 1
    return planShuttles({
      net,
      foot: this.footOf(s.service, s.lastMile),
      // 不肯听的人照旧去排队，车只等肯来的
      crowd:
        heed < 1
          ? {
              ...crowd,
              strandedByExit: new Map(
                [...crowd.strandedByExit].map(([x, m]) => [
                  x,
                  m.map((n, d) => (x > crowd.cliffExit[d] ? n : n * heed)),
                ]),
              ),
            }
          : crowd,
      drive: this.drive(s),
      only: s.onlyStops,
      // 封没封都排除：封掉的站也不能当接驳终点
      exclude: [
        ...this.venue(s.venue).access.map((a) => this.stationId(s.service, a.station)),
        ...[...(s.noStop ?? NO_STOP), ...(s.skip ?? [])].flatMap((n) =>
          net.pack.stations.flatMap((x, i) => (x.n === n || x.n.startsWith(`${n}(`) ? [i] : [])),
        ),
      ],
      params: {
        ...SHUTTLE_DEFAULT,
        seats: BUS_LOAD,
        buses: s.buses,
        maxStops: s.busStops,
        lastMileKm: s.lastMile,
        walk: s.pickup?.walk ?? SHUTTLE_DEFAULT.walk,
        until: Math.max(SHUTTLE_DEFAULT.until, s.end + 120),
        notBefore: s.end + BUS_FROM,
        minWay: this.venue(s.venue).auto ? AUTO_WAY : 0,
      },
    })
  }
  /** 连同接驳车一起算。派车以后，把上了接驳车的人从地铁队伍里拿掉，其余的人照原来选的站走，再完整仿真一遍 */
  solve(s: Scenario): Solved {
    const key = this.keyOf(s)
    let r = this.recall(this.solves, key)
    if (r) return r
    r = this.dispatch(s)
    this.remember(this.solves, key, r, 6)
    this.remember(this.lefts, key, r.stranded, 5000)
    return r
  }
  private dispatch(s: Scenario): Solved {
    const crowd = this.crowd(s)
    if (s.buses <= 0 || crowd.totals.stranded < 1)
      return { crowd, shuttle: null, stranded: crowd.totals.stranded, byBus: 0 }
    const shuttle = this.bus(s, crowd)
    // 赶不上的人太少、太散，一班也发不出去，就当没派
    if (!shuttle.runs.length) return { crowd, shuttle: null, stranded: crowd.totals.stranded, byBus: 0 }
    const after = simulate(this.network(s), this.planTable(s), {
      access: this.access(s),
      params: this.params(s),
      weights: this.weights(s),
      divert: shuttle.divert,
      choice: crowd.choice,
    })
    return { crowd: after, shuttle, stranded: after.totals.stranded, byBus: shuttle.riders }
  }
  /** 把接驳去处锁成这一场排出来的那几个：换假设、换散场时刻重算时，还是照同一张单执行 */
  locked(s: Scenario): Scenario {
    if (s.onlyStops) return s
    const sh = s.buses > 0 ? this.solve(s).shuttle : null
    return { ...s, specialEnd: s.end, ...(sh && { onlyStops: sh.stops.map((x) => x.stop) }) }
  }
  /** 晚散几分钟，不做安排和照这张单各剩多少人。去处和空车时刻都不变 */
  late(s: Scenario, k: number): Late {
    const has = hasMoves(s),
      end = s.end + k
    const none = this.crowd({ ...bareOf(s), end }).totals.stranded
    const x = { ...(has ? this.locked(s) : bareOf(s)), end },
      held = k > 0 && s.rushMin > 0 && this.rushOf(s).some((y) => y.headway)
    return {
      end,
      none,
      plan: has ? this.solve(x).stranded : none,
      ...(held && { hold: this.left({ ...x, rushMin: Math.max(0, s.rushMin - k) }) }),
    }
  }
  /** 现场没人引导时：观众不知道自己会被排队耽误，只有走出场馆时已经没车的人才去坐接驳车 */
  unguided(s: Scenario): number {
    const crowd = this.crowd(s)
    return s.buses <= 0 || crowd.totals.stranded < 1 ? 0 : this.bus({ ...s, heed: 0 }, crowd).riders
  }
  /** 加开的空车从哪站始发：经过最近那个场馆站的每条线、每个方向，从这个方向上最先经过的场馆站开出 */
  private specialFrom(
    s: Pick<Scenario, 'venue' | 'service' | 'closed'>,
  ): { station: number; line: number; dir: number }[] {
    const pack = this.packs.networks[s.service],
      gates = this.gates(s).map((a) => this.stationId(s.service, a.station))
    return pack.lines.flatMap((l, line) =>
      l.seq.includes(gates[0])
        ? l.dirs.flatMap((_, dir) => {
            const last = lastFullTrip(this.baseTrips(s.service), line, dir)
            if (!last || l.own) return []
            const at = l.loop ? gates[0] : last.stops.find((x) => gates.includes(x))
            return at == null ? [] : [{ station: at, line, dir }]
          })
        : [],
    )
  }
  /** 加开的空车停在哪站、走哪几条线 */
  specialAt(s: Pick<Scenario, 'venue' | 'service' | 'closed'>): { station: string; lines: string[] } {
    const a = this.gates(s)[0].station,
      id = this.stationId(s.service, a)
    return { station: a, lines: this.packs.networks[s.service].lines.filter((l) => l.seq.includes(id)).map((l) => l.n) }
  }

  /** 不同散场时刻各留下多少人 */
  curve(
    s: Scenario,
    from: number,
    to: number,
    step: number,
    each?: (end: number, stranded: number) => void,
  ): { end: number; stranded: number }[] {
    const out: { end: number; stranded: number }[] = []
    for (let end = from; end <= to; end += step) {
      const stranded = this.solve({ ...s, end }).stranded
      out.push({ end, stranded })
      each?.(end, stranded)
    }
    return out
  }

  /** 这条线有哪几头可延，给手动选方向用 */
  ways(service: Service, line: string): { dir: number; text: string }[] {
    return this.packs.networks[service].lines[this.lineId(service, line)].dirs.map((_, dir) => ({
      dir,
      text: this.wayText(service, line, dir),
    }))
  }
  /** 比平时多开几列车：每条线每个方向，数最忙的一段多了几趟。有的线最后几趟半路就收车，加开的也分前后两截，
   *  后半截是到那一站的车接着开到头（见 goOn），不是另外的车，不重复算；活动运行图加的也不算，那是地铁自己的安排。写了 line，就只数这条线延时多开的，不含空车 */
  extras(s: Scenario, line?: string): number {
    const { trips, pack } = this.network(s),
      by = new Map<string, number>(),
      most = new Map<string, number>()
    for (const t of trips) {
      if (!t.extra || t.rush || (line && (t.empty || pack.lines[t.line].n !== line))) continue
      const way = `${t.line}/${t.dir}`
      for (let k = 1; k < t.stops.length; k++) {
        const at = `${way}/${t.stops[k - 1]}/${t.stops[k]}`,
          n = (by.get(at) ?? 0) + 1
        by.set(at, n)
        if (n > (most.get(way) ?? 0)) most.set(way, n)
      }
    }
    return [...most.values()].reduce((a, n) => a + n, 0)
  }
  /** 延这条线，哪几趟平时半路就收的车要接着往下开：「3 趟到高楼金不收车，接着开到环球度假区」。每班都开到头的线是空的 */
  goOn(s: Scenario, line: string): string[] {
    const { trips, pack } = this.network(s),
      l = pack.lines[this.lineId(s.service, line)],
      name = (i: number) => placeText(pack.stations[i].n)
    return l.dirs.flatMap((_, dir) => {
      const from = new Map<number, Trip[]>()
      for (const t of trips)
        if (t.extra && !t.empty && !t.rush && pack.lines[t.line] === l && t.dir === dir)
          from.set(t.stops[0], [...(from.get(t.stops[0]) ?? []), t])
      // 头一截从线路起点开出；环线没有起点，按先开的算
      const nth = ([x, ts]: [number, Trip[]]) => (l.loop ? ts[0].dep[0] : (dir ? -1 : 1) * l.seq.indexOf(x))
      return [...from]
        .sort((a, b) => nth(a) - nth(b))
        .slice(1)
        .map(([x, ts]) => `${ts.length} 趟到${name(x)}不收车，接着开到${name(ts[0].stops[ts[0].stops.length - 1])}`)
    })
  }
  /** 逐条线试：只多延这一条，能多送走多少人。先试最有希望的；试完再看靠前的几条是哪一头管用。每试一种给一次，按多送的人数排好 */
  *ranking(s0: Scenario, minutes: number): Generator<LineGain[]> {
    const s = { ...s0, buses: 0 },
      base = this.left(s),
      had = this.extras(s),
      bar = lineBar(base)
    const gain = (x: Scenario) => ({ saved: base - this.left(x), trains: this.extras(x) - had })
    const out: LineGain[] = [],
      now = () => out.sort((a, b) => b.saved - a.saved).slice()
    const all: { line: string; x: Scenario; most: number }[] = []
    for (const { n } of this.packs.networks[s.service].lines) {
      const x = { ...s, ...withLine(s, n, Math.max(minutes, s.extend[n] ?? 0)) }
      all.push({ line: n, x, most: this.atMost(s, x) })
      yield now()
    }
    for (const { line, x } of all.sort((a, b) => b.most - a.most)) {
      out.push({ line, ...gain(x) })
      yield now()
    }
    for (const r of now().slice(0, 8)) {
      if (r.saved < 5) break
      const x = all.find((y) => y.line === r.line)!.x
      const ways = this.ways(s.service, r.line).map((w) => ({
        ...w,
        ...gain({ ...x, ...withLine(x, r.line, x.extend[r.line], w.dir) }),
      }))
      // 另一头去掉几乎不差，才说「只要延这一头」
      const best = ways.reduce((a, b) => (b.saved > a.saved ? b : a)),
        lose = r.saved - best.saved
      out[out.indexOf(r)] = { ...r, ways, ...(lose < bar && lose <= r.saved * 0.1 && { only: best.dir }) }
      yield now()
    }
  }
  /** 同上，一次算完 */
  rankLines(s: Scenario, minutes: number): LineGain[] {
    return [...this.ranking(s, minutes)].pop() ?? []
  }

  /** 某个片区：几点走出场馆，怎么坐，最后一段怎么走 */
  journey(s: Scenario, dest: number, exitAt: number, exact = false): Journey | null {
    const net = this.network(s)
    let best: { arrive: number; from: number; a: Access; min: number } | null = null
    const near: { from: number; min: number }[] = [
      { from: dest, min: 0 },
      ...(exact ? [] : this.footOf(s.service, s.lastMile).filter((f) => f.to === dest)),
    ]
    for (const a of this.access(s)) {
      const r = scanFrom(net, [{ station: a.station, at: exitAt + a.walk }])
      for (const f of near) {
        const at = r.arrive[f.from] + f.min
        if (r.arrive[f.from] < NEVER && (!best || at < best.arrive)) best = { arrive: at, from: f.from, a, min: f.min }
      }
    }
    if (!best) return null
    const r = routeTo(net, [{ station: best.a.station, at: exitAt + best.a.walk }], best.from)!
    return {
      ...r,
      arrive: best.arrive,
      walk: best.a.walk,
      station: best.a.station,
      off: best.from,
      last: best.min,
      lastKm: best.from === dest ? 0 : this.stationKm(s.service)[best.from * net.nStations + dest],
    }
  }
  /** 从指定的场馆站进站，一直坐到目的站，最晚几点到站台；到不了是 -1 */
  enterLast(s: Scenario, station: string, dest: number): number {
    const net = this.network(s),
      id = this.stationId(s.service, station),
      ws = makeWorkspace(net)
    for (let t = net.tMax; t >= net.pack.meta.keepFrom; t--)
      if (scanFrom(net, [{ station: id, at: t }], ws).arrive[dest] < NEVER) return t
    return -1
  }
  /** 一直坐到本站（不靠骑车打车接）最晚几点走出场馆；到不了是 -1 */
  strictLast(s: Scenario, dest: number, from: number): number {
    for (let t = from; t >= s.end - 90; t--) if (this.journey(s, dest, t, true)) return t
    return -1
  }
}
export interface Journey {
  arrive: number
  legs: Leg[]
  walk: number
  station: number
  /** 在哪站下车 */ off: number
  /** 最后一段几分钟、多少公里 */ last: number
  lastKm: number
}
export { NEVER }
