/** 把算好的结果写成现场能照着做的协调会单。
 *  对外播报只说去哪、怎么走，不报「几点前离开」，也不催：几万人听见倒计时会跑。精确时刻只写给指挥看。
 *  这里是全本；一张纸的协调会单和各岗位的一页在 brief.ts */
import {
  BUS_LOAD,
  busFee,
  HEADWAY,
  NO_STOP,
  planned,
  rushTo,
  sooner as minsEarly,
  type Late as LateRow,
  type Model,
  type Scenario,
} from '../state/scenario.ts'
import type { BusRun, View } from '../state/view.ts'
import { caseOn, type Doors } from '../analysis/cases.ts'
import { bandOf } from '../analysis/doubt.ts'
import type { Draw } from '../state/worker.ts'
import { clock as hm } from '../../engine/network.ts'
import { distKm } from '../../engine/plans.ts'
import { ALIGHT, CUSHION, SHUTTLE_DEFAULT } from '../../engine/levers.ts'
import { makeWorkspace, NEVER, routeTo, scanFrom } from '../../engine/scan.ts'
import { walkTable } from '../../engine/walk.ts'
import {
  dueText,
  overdue,
  shortDate,
  STAGES,
  todayOf,
  workdaysBefore,
  CHANGE_WORKDAYS,
  type Stage,
} from '../analysis/due.ts'
import { about, at, bareText, dateText, lineText, placeText, tidy, worse } from '../text/text.ts'
import { brief, briefText } from './brief.ts'
import { AUTO_NOTE } from '../state/spot.ts'
import { cabsOf, cabsSay, type Cabs } from '../analysis/cabs.ts'
import type { Door } from '../live/doors.ts'

export { at }

/** 还有车：时间够，末班前要挤，散场就没车 */
export type State = 'ok' | 'rush' | 'gone'
export interface Group {
  line: string
  color: string
  people: number
  state: State
  /** 不排队的极限：这条线上最早一成、最晚一成的人几点前要走出场馆 */
  from: number
  to: number
  /** 算上排队，最晚几点走出场馆还稳妥；-1 是一散场就不稳。按不派接驳车时的队伍算 */
  safe: number
  /** 从几点起走过去，多数人已经赶不上：引导员从这时起不再往车站引 */
  stop: number
  areas: string[]
  /** 同一条线上末班早二十分钟以上的那几站 */
  sooner: string[]
  /** 照仿真，坐上接驳车的有几个人 */
  bus: number
  /** 照仿真，这条线的人分别在哪个站进站 */
  via: { station: string; people: number }[]
  /** 场馆周边没有这条线时，多数人在哪站换过来 */
  change?: string
  /** 同一条线两头的末班差二十分钟以上时，分成早断和晚断两段 */
  parts?: Group[]
  /** 有哪些片区（站号） */
  ds: number[]
  /** 最后一段几乎都坐同一个方向时，是哪个方向 */
  dir?: number
}
/** 大屏的一行：叫谁、去哪。站名清单都在这里和方向牌上，广播不念 */
export interface Board {
  /** 今晚延长；坐接驳车；没有地铁了；直接去车站；时间充足 */
  kind: 'longer' | 'bus' | 'off' | 'go' | 'ok'
  /** 做什么 */
  head: string
  /** 叫的是哪些线、哪些站；空的是「其他人都这样」 */
  text: string
  /** 接驳车：开往哪个站，点了哪些片区 */
  stop?: string
  names?: string[]
  /** 和上一版不一样 */
  fresh?: boolean
}
export interface Row {
  at: number
  until?: number
  who: string
  act: string
  /** 广播这一版的全部词，最多三句 */
  say?: string[]
  /** 第几句 */
  nums?: number[]
  /** 广播和大屏的第几版 */
  ver?: number
  /** 大屏这一版的全部内容 */
  board?: Board[]
  /** 和上一版比，大屏撤掉了哪几行 */
  cut?: string[]
  /** 引导员、车队照着做的几条：带到哪块牌子、做什么；管去哪些片区的人。岗位那一页用 */
  steps?: Step[]
}
export interface Step {
  do: string
  who: string[]
}
/** 到站以后怎么走：换哪条线，最晚哪一班车还接得上；或者下车后自己走 */
export interface Onward {
  names: string[]
  areas: number
  people: number
  /** 要换的线和方向；没有就是下车后骑车或打车 */
  line?: string
  toward?: string
  /** 换过去也坐不到本站，最后一段还要骑车或打车 */
  half?: boolean
  /** 最晚哪一班接驳车还接得上；这一波都接得上时不写 */
  until?: number
  /** 再晚的班次：下车后只能自己走，还是干脆不接 */
  after?: 'self' | 'none'
  /** 最后接得上的那一班，到站后还剩几分钟 */
  spare?: number
}
export interface Wave {
  stop: string
  first: number
  last: number
  runs: number
  every: number
  riders: number
  to: string[]
  areas: number
  next: Onward[]
  /** 最后几公里能自己解决，按多少公里算 */ near: number
}
export type Late = LateRow & { lost: string[] }
export interface Last {
  line: string
  toward: string
  at: number
}
/** 接驳车的一个方向：方向牌照着写，车队照着发，司机照着开 */
export interface Stop {
  stop: string
  riders: number
  runs: number
  /** 单程几分钟 */
  drive: number
  first: number
  last: number
  /** 按每辆车的第一趟分，这个方向几辆 */
  cars: number
  /** 逐班：几点发，几号车 */
  deps: { at: number; car: number }[]
  /** 广播里怎么叫，方向牌上写最大的字；空的是广播没有单独叫 */
  call: string[]
  /** 这个方向的全名单，人多的在前。大屏滚动放，牌子上写不下 */
  names: string[]
  /** 几点起名单上撤掉哪些片区：再发的车到站已经接不上 */
  drops: { at: number; names: string[] }[]
  /** 方向牌怎么写。中间隔很久才又发车的，去的地方多半不同，牌子做成两面，到点翻过来 */
  faces: Face[]
  /** 离场馆不远的去处：为什么不让人自己走到附近的站 */
  why?: string
  /** 司机导航的终点 */
  to: { name: string; lng: number; lat: number }
}
/** 方向牌的一面 */
export interface Face {
  /** 几点翻到、或者撤掉这一面；第一面从散场就用 */
  from: number
  until: number
  /** 这一面管的车几点开始发 */
  first: number
  /** 这一面管的车最后一班几点发，一共几班 */
  last: number
  runs: number
  /** 大字：广播里叫的名字；广播没单独叫的，写人最多的两处 */
  big: string[]
  /** 小字：和大字加起来最多几个大站，前面写是哪条线 */
  small: { line: string; names: string[] }[]
  /** 到站以后换哪条线；until 是最晚几点发的车还接得上，不写就是坐这一面最后一班也接得上。空的是下车就到，或者骑车、打车 */
  change: { line: string; until?: number }[]
  /** 大字里几点要划掉哪几个：再发的车接不上了 */
  cut: { at: number; names: string[] }[]
}
/** 高德路况复核的结论。都是拿它的行车时间把发车表走一遍，我们自己算出来的；它给的分钟数和路线不写进单子 */
export interface Check {
  /** 几点查的，自零点起的分钟 */
  at: number
  /** 发车表一个字不改，剩多少人；一共几班，几班到站时接不上末班 */
  left: number
  runs: number
  late: number
  /** 接不上的：去哪、表上几点发的那几班、多少人 */
  by: { stop: string; at: number[]; lost: number }[]
  /** 从哪个停车场起步；从场馆中心点算的是空的 */
  from: string | null
  /** 查的不是散场那个时段，或者不是同一类日子 */
  off: boolean
  /** 发车表已经按这个路况重排过 */
  redone?: true
}
/** 照平时的路要从散场人流里穿过去的方向。via 是核过的途经点，只写进当次的导航码 */
export interface Around {
  stop: string
  via: [number, number] | null
}
/** 一页单、人手和费用要用的数 */
export interface Core {
  venue: string
  full: string
  /** 这一场叫什么，没起名就没有 */
  name?: string
  date?: string
  /** 坐到离家最近那一站几公里以内，算能到家 */
  home: number
  /** 制表这天 */
  today: string
  /** 公告里提了、班次没公布的公交专线：要找公交集团问什么 */
  askBus: string | null
  service: '周末' | '工作日'
  end: number
  /** 原定几点散；请主办方提前散场时才有 */
  orig: number | null
  attendance: number
  /** 不做安排（照原定时刻散）、照本单各剩多少人 */
  none: number
  plan: number
  /** 有没有配对策：早散、延时、空车、接驳车、放开站口、赶末班的通道 */
  any: boolean
  /** 车站和路程是自动估的，没有核对过 */
  auto: boolean
  /** 照本单的八成情形；还没算完是空的 */
  range: (Span & { mid?: number; was?: Span }) | null
  /** 已经公告的延时；要是不延，剩多少人 */
  told: { line: string; station: string; until: number }[]
  without: number | null
  /** 请地铁延的线：叫法（「8 号线双向」「8 号线往瀛海方向」）、几分钟、多开几列 */
  longer: { name: string; minutes: number; trains: number }[]
  /** 散场时照活动运行图加密的线，几分钟一班；撑到几点，空的是一直到末班。more 是其中另外请地铁多撑的几分钟，没请就没有 */
  dense: { lines: { name: string; every: number }[]; until: number | null; more?: number } | null
  /** 请地铁把站口放快：哪个站、每分钟放进多少人 */
  wider: { station: string; perMin: number }[]
  /** 站口给赶末班的人留了一条通道 */
  lane: boolean
  /** 请地铁备的空车：哪几条线，一共几列。每个方向从哪站发，看 metro 的 from */
  empties: { lines: string[]; trains: number } | null
  /** 派几辆大巴，其中几辆机动，要同时停几辆上客；上客点没定是空的 */
  buses: number
  idle: number
  bays: number
  pickup: string | null
  walk: number
  /** 高德查来的上客点，给司机的导航码用；手填的没有。单子要打印、要存，高德的坐标不能留在上面，
   *  所以只记名字和场馆在哪：扫了码，在场馆附近搜这个名字 */
  meet: { name: string; near: { lng: number; lat: number } } | null
  /** 单程时间从哪来，一句话 */
  drive: string
  /** 高德路况复核的结论；没查过是空的 */
  check: Check | null
  around: Around[]
  /** 剩下的人怎么回：高德几点查的、一句话。没查过是空的 */
  ride: { at: number; say: string } | null
  /** 每个站离检票口最近的口，高德列出来的。没接高德、或者这一场有公告，是空的：有公告的一律照公告 */
  mouths: Record<string, Door> | null
  /** 单价：包车每辆、引导员每人多少元。own 是自己填的，没填就按参考价；引导员没填是空的 */
  yuan: { bus: number; own: boolean; crew: number | null }
  /** 剩下的人都叫网约车，要几车次、多久接得完 */
  cabs: Cabs
  /** 一辆车都没有、延时没批、加密早收 10 分钟、站口没放开、最近的站封了：别的照本单，各剩多少人。没算是空的 */
  nobus: number | null
  refused: number | null
  /** 延时没批，接驳车也跟着改派去别处，剩多少人；没有接驳车就没有这个数 */
  swap: number | null
  /** 定了提前散、又没提前成，接驳车跟着原定时刻改点，剩多少人；没定提前散、没有接驳车就没有这个数 */
  kept: number | null
  early: number | null
  /** 地铁一列都不加，剩多少人 */
  bare: number | null
  slow: number | null
  shut: { station: string; left: number } | null
  /** 最晚拖到几点必须叫停：散到这一刻，换哪组假设都有一成以上坐地铁的人赶不上（不做安排时算的） */
  limit: number | null
  /** 路上堵、接驳车单程慢一半：照原来的发车表走，剩多少人；哪几个方向从几点那一班起多半接不上末班 */
  jam: { left: number; stops: { stop: string; from: number }[] } | null
  /** 广播或大屏几点换版，第一版不算 */
  turns: number[]
  /** 几点起走到哪个站都没车了；周边最后一班是哪一班 */
  quit: number | null
  final: (Last & { station: string }) | null
}
export interface Runsheet {
  title: string
  core: Core
  facts: [string, string][]
  verdict: string
  /** 开演前要定的事，按最晚哪天定排先后 */
  before: { what: string; who: string; by: string; stage: Stage }[]
  /** 提前发给观众的提醒 */
  sms: string | null
  late: Late[]
  rows: Row[]
  gates: {
    station: string
    people: number
    peak: number
    peakAt: number
    lasts: Last[]
    /** 公告写明的当晚出入口；没有公告就没有这一项 */ doors?: Doors
  }[]
  /** 进站后仍赶不上末班、要从站内引出来的人数：各站进站的减去坐到家的。不足 20 人算 0 */
  stuck: number
  groups: Group[]
  waves: Wave[]
  /** 接驳人数的前提：没人引导时能送走多少 */
  premise: string | null
  stops: Stop[]
  /** 请地铁办的几件。from 是加开的车从哪站、几点发、往哪开 */
  metro: { what: string; detail: string; from?: string }[]
  rest: { people: number; areas: { name: string; people: number; hub: string | null }[] }
  sign: string[]
  /** 过了零点那一天怎么写 */
  next: string
  /** 单子末尾的说明 */
  note: string
}
type Span = { low: number; high: number }
export interface Extra {
  /** 八成情形的范围。was 是同一批假设下不做安排的范围，cut 是按本单少了多少，least 是少得最少的一组 */
  band?: (Span & { mid?: number; was?: Span; cut?: Span & { least: number } }) | null
  /** 晚散几分钟，不做安排和照本单各剩多少人 */
  late?: LateRow[]
  /** 有公告延时的场次：要是不延，会有多少人赶不上 */
  without?: number | null
  /** 请地铁延时、备空车没批下来、别的照本单执行，会剩多少人 */
  refused?: number | null
  /** 没批下来，接驳车也按不延时重新派，会剩多少人 */
  swap?: number | null
  /** 没提前成，接驳车按原定时刻重新排，会剩多少人 */
  kept?: number | null
  /** 活动运行图的加密早收 10 分钟、别的照本单执行，会剩多少人；一列都不加，会剩多少人 */
  early?: number | null
  bare?: number | null
  /** 最晚拖到几点必须叫停，见 cutoff.ts */
  limit?: number | null
  /** 站口没放开、赶末班的通道没留、别的照本单执行，会剩多少人 */
  slow?: number | null
  /** 现场没人引导时，接驳车能送走多少人 */
  unguided?: number | null
  /** 离场馆最近的站当晚封了、别的照本单执行，会剩多少人 */
  shut?: { station: string; left: number } | null
  /** 接驳车单程时间从哪来。接了高德时由 live.ts 的 driveSay 给，句末不带句号 */
  drive?: string
  /** 高德的几样：路况复核、剩下的人怎么回、各站离得最近的口。只有打开网页、接了高德时才有 */
  check?: Check | null
  around?: Around[]
  ride?: Core['ride']
  mouths?: Core['mouths']
  /** 单价改了人数不用重算，v 里可能还是旧的，另外给；没给就用 v 里的 */
  fee?: Pick<Scenario, 'name' | 'busYuan' | 'crewYuan' | 'cabBays' | 'cabMin'>
  /** 今天是哪天，YYYY-MM-DD；不写就是真的今天 */
  today?: string
}

/** 换假设重算的结果，整理成单子上要写的几个范围 */
export function spanOf(xs: Draw[]): NonNullable<Extra['band']> {
  const cut = xs.map((x) => ({ stranded: x.plain - x.stranded }))
  return {
    ...bandOf(xs),
    was: bandOf(xs.map((x) => ({ stranded: x.plain }))),
    cut: { ...bandOf(cut), least: Math.min(...cut.map((x) => x.stranded)) },
  }
}

export const CALM = '请不要奔跑，听从现场引导。'
const CARS = '网约车上车点',
  DAY = 24 * 60
/** 这么晚散，坐地铁的比例多半偏高：依据都是 22 点前后散场的场次。要另找车的人数只当上限说 */
const LATE_END = 23 * 60
/** 木樨地到永安里两头，沿长安街延长线的 1 号线各站。默认不排除，大巴能不能停要先问 */
const AVENUE = [
  '古城',
  '八角游乐园',
  '八宝山',
  '玉泉路',
  '五棵松',
  '万寿路',
  '公主坟',
  '军事博物馆',
  '国贸',
  '大望路',
  '四惠',
  '四惠东',
]
/** 一块方向牌最多写几个站名：再多，走着路的人看不完，举牌的人也找不到 */
export const SIGN_MAX = 6
/** 路上堵的时候，接驳车单程按平时的几倍算。和接了高德以后的复核用同一个数 */
const JAM = 1.5
/** 一句广播最多念几个字：再长，几万人的场子里后半句就听不清了 */
const SAY_MAX = 32
/** 念出来有几个字，标点和空格不算 */
export const spoken = (x: string): number => x.replace(/[^\p{L}\p{N}]/gu, '').length
const list = (xs: string[]) => xs.join('、')
const sum = <T>(xs: Iterable<T>, f: (x: T) => number) => {
  let n = 0
  for (const x of xs) n += f(x)
  return n
}
/** 广播里叫的一个名字：线名或站名，of 是哪个方向的车、哪条线 */
type Name = { text: string; place: boolean; of: string }
/** 名字一个一个往广播里加，念不下就不加了。线名在前，站名在后。got 是加进去的那几个 */
function fitSay(xs: Name[], say: (names: string) => string): { say: string; got: Name[] } {
  const got: Name[] = [],
    join = (ys: Name[]) =>
      `${list([...ys.filter((y) => !y.place), ...ys.filter((y) => y.place)].map((y) => y.text))}${ys.some((y) => y.place) ? '一带' : ''}`
  for (const x of xs)
    if (got.length < 5 && !got.some((y) => y.text === x.text) && spoken(say(join([...got, x]))) <= SAY_MAX) got.push(x)
  return { say: got.length ? say(join(got)) : '', got }
}
/** 带年份的日期，跨零点时往后推一天 */
const fullDate = (d: string, plus = 0): string => {
  const x = new Date(`${d}T12:00:00`)
  x.setDate(x.getDate() + plus)
  const k = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  return `${x.getFullYear()} 年 ${dateText(k)}`
}
export const nextDay = (d?: string): string => (d ? fullDate(d, 1).replace(/^\d+ 年 | 周.*/g, '') : '次日')

/** 还没有人去坐接驳车时的排队情况。派车以后剩下的人排得松，拿那个数当「几点前要走」会说晚 */
type Queue = { stranded: Float64Array; failFrom: Int32Array; sureUntil: Int32Array }
const queues = new WeakMap<View, Queue>()
function queueOf(model: Model, v: View): Queue {
  let q = queues.get(v)
  if (!q) queues.set(v, (q = v.shuttle ? model.crowd(v.scenario) : v))
  return q
}
/** 看谁要赶，照站口没留通道时的队伍看：留了通道才赶得上的人，正是要叫去走通道的 */
const slowOf = (model: Model, v: View): Queue =>
  v.scenario.lane > 0 ? model.crowd({ ...v.scenario, lane: 0 }) : queueOf(model, v)

/** 按「回家的最后一条线」分组：同一条线上的人，听同一句广播。散场前后就断了的排在最后 */
export function groups(model: Model, v: View): Group[] {
  const s = v.scenario,
    pack = model.packs.networks[s.service],
    nA = v.gates.length,
    q0 = queueOf(model, v),
    slow = slowOf(model, v),
    S = pack.stations
  const m = new Map<string, number[]>(),
    change = new Map<number, string>(),
    dirs = new Map<number, number>()
  for (let d = 0; d < v.demand.length; d++) {
    if (v.demand[d] <= 0 || v.cliffExit[d] < 0) continue
    const j = model.journey(s, d, v.cliffExit[d])
    if (!j || !j.legs.length) continue
    const line = pack.lines[j.legs[j.legs.length - 1].line].n
    // 在哪站换上这条线。同一条线上从短交路换到长交路不算换线：到了终点跟着等下一班就行
    let k = j.legs.length - 1
    while (k > 0 && j.legs[k - 1].line === j.legs[k].line) k--
    if (k > 0) change.set(d, bareText(S[j.legs[k].from].n))
    dirs.set(d, j.legs[k].dir)
    if (!m.has(line)) m.set(line, [])
    m.get(line)!.push(d)
  }
  const make = (line: string, ds: number[]): Group => {
    const on = new Set(pack.lines.find((l) => l.n === line)!.seq),
      add = (f: (d: number) => number) => sum(ds, f)
    const people = add((d) => v.demand[d])
    // 起止取人数加权的分位，避免被个别站拉偏
    const q = (key: (d: number) => number, f: number) => {
      let c = 0
      const o = [...ds].sort((a, b) => key(a) - key(b))
      for (const d of o) {
        c += v.demand[d]
        if (c >= people * f) return key(d)
      }
      return key(o[o.length - 1])
    }
    const cliff = (d: number) => v.cliffExit[d],
      alive = add((d) => (cliff(d) >= s.end + 8 ? v.demand[d] : 0)) / people,
      bus = add((d) => v.bus[d]),
      miss = add((d) => slow.stranded[d]) / people,
      to = q(cliff, 0.9)
    const via = v.gates
      .map((g, a) => ({ station: S[g.station].n, people: add((d) => v.sent[d * nA + a]) }))
      .filter((x) => x.people >= 1)
      .sort((a, b) => b.people - a.people)
    // 播报时只点这条线自己的站，下车后骑车去的那些站听了会糊涂
    const own = ds.filter((d) => on.has(d)),
      big = (xs: number[], n: number) =>
        [...xs]
          .sort((a, b) => v.demand[b] - v.demand[a])
          .slice(0, n)
          .map((d) => placeText(bareText(S[d].n)))
    const early = own.filter((d) => cliff(d) < to - 20),
      swap = new Map<string, number>(),
      /** 最晚几点走出场馆还稳妥 */
      sure = (x: Queue) =>
        Math.min(
          q(cliff, 0.1),
          q((d) => x.sureUntil[d], 0.1),
        )
    for (const d of ds) if (change.has(d)) swap.set(change.get(d)!, (swap.get(change.get(d)!) ?? 0) + v.demand[d])
    const most = [...swap].sort((a, b) => b[1] - a[1])[0],
      dir = [0, 1].find((k) => add((d) => (dirs.get(d) === k ? v.demand[d] : 0)) >= people * 0.95)
    return {
      line,
      color: pack.lines.find((l) => l.n === line)!.c,
      people,
      // 场馆还没走空就过了「建议不晚于」的，也算要赶：和指挥表上的时刻说法一致
      state: alive < 0.3 ? 'gone' : miss > 0.08 || sure(slow) < s.end + s.clearMin ? 'rush' : 'ok',
      from: q(cliff, 0.1),
      to,
      safe: sure(q0),
      stop: q((d) => Math.min(q0.failFrom[d], cliff(d) + 1), 0.5),
      areas: big(own.length ? own : ds, 4),
      sooner: sum(early, (d) => v.demand[d]) >= people * 0.04 ? big(early, 3) : [],
      bus,
      via,
      ds,
      ...(most && most[1] >= people * 0.7 && { change: most[0] }),
      ...(dir != null && { dir }),
    }
  }
  return [...m]
    .map(([line, ds]) => {
      const g = make(line, ds)
      // 早断的一头在散场后不久就没车，另一头还有很久：拆成两段说，不然早断的人会白走一趟
      const o = [...ds].sort((a, b) => v.cliffExit[a] - v.cliffExit[b])
      let c = 0,
        cut = -1,
        gap = 14
      /** 人还没走完就断了的，都要单独说 */
      const soon = Math.max(60, s.clearMin * 1.6)
      const few = Math.max(g.people * 0.09, (v.totals.demand || 1) * 0.004)
      for (let i = 0; i + 1 < o.length; i++) {
        c += v.demand[o[i]]
        const wide = v.cliffExit[o[i + 1]] - v.cliffExit[o[i]]
        if (
          wide > gap &&
          c >= few &&
          g.people - c >= few &&
          v.cliffExit[o[i]] <= s.end + soon &&
          v.cliffExit[o[i + 1]] >= s.end + 8
        ) {
          gap = wide
          cut = i
        }
      }
      return cut < 0 ? g : { ...g, parts: [make(line, o.slice(0, cut + 1)), make(line, o.slice(cut + 1))] }
    })
    .filter((g) => g.people >= 20)
    .sort((a, b) => Number(a.state === 'gone') - Number(b.state === 'gone') || b.people - a.people)
}

/** 几条线的人去哪几个站进站：分到一成以上或五百人以上的站都要点到，不然人会都往一两个站压。
 *  场馆以往公布过分流次序的，照那个次序说 */
export function gateOf(gs: Pick<Group, 'via'>[], flow = ''): string {
  const m = new Map<string, number>()
  for (const g of gs) for (const x of g.via) m.set(x.station, (m.get(x.station) ?? 0) + x.people)
  const all = sum(m.values(), (x) => x),
    rank = (n: string) => {
      const i = flow.indexOf(n)
      return i < 0 ? 999 : i
    }
  const by = [...m].filter(([, n], i) => i >= 0 && (n >= all * 0.1 || n >= 500)).sort((a, b) => b[1] - a[1])
  if (!by.length) return '地铁站'
  const names = by.map(([n]) => n)
  if (flow) names.sort((a, b) => rank(a) - rank(b))
  return names.length < 3
    ? names.map((n) => `${n}站`).join('或')
    : `${names.slice(0, -1).join('、')}或${names[names.length - 1]}站`
}
/** 散场几分钟内就断的，从头就按没车说 */
const SOON_MIN = 8
/** 到 t 这一刻，这段线是不是按没车说。协调会单和问答的广播都用它，不能一边叫人去车站、一边说没车 */
const cutBy = (g: Group, t: number) => g.state === 'gone' || g.stop <= t
/** 「建议不晚于」那一格写什么。有准时刻的写时刻，没有的只用三个短词，各处叫法一样 */
export const leaveText = (g: Pick<Group, 'state' | 'to' | 'safe'>, end: number): string =>
  g.state === 'gone' ? (g.to < end ? '已经没车' : '很快没车') : g.safe < end + 5 ? '散场就得走' : hm(g.safe)
/** 接驳车管得着这条线：至少两成人坐得上 */
const served = (g: Group) => g.bus >= g.people * 0.2

type LastTrain = { station: number; walk: number; line: string; toward: string; at: number }
/** 场馆周边每个站、每条线、每个方向的末班：从当晚的车次里直接找，不看有没有人坐。加开的车都插在两班之间，不会是末班 */
function lastsOf(model: Model, v: View): LastTrain[] {
  const net = model.network(v.scenario),
    S = net.pack.stations,
    walk = new Map(model.access(v.scenario).map((a) => [a.station, a.walk])),
    m = new Map<string, LastTrain>()
  for (const t of net.trips)
    for (let k = 0; k < t.stops.length - 1; k++) {
      const st = t.stops[k]
      if (!walk.has(st)) continue
      const id = `${st}|${t.line}|${t.dir}`,
        had = m.get(id)
      if (!had || t.dep[k] > had.at)
        m.set(id, {
          station: st,
          walk: walk.get(st)!,
          line: net.pack.lines[t.line].n,
          toward: S[t.stops[t.stops.length - 1]].n,
          at: t.dep[k],
        })
    }
  return [...m.values()].sort((a, b) => b.at - a.at)
}

/** 坐某一班接驳车到站后，去某个片区怎么走 */
type Way = { how: 'rail' | 'half'; line: string; toward: string } | { how: 'self' | 'door' | 'none' }
interface Dir {
  stop: number
  name: string
  runs: BusRun[]
  /** 片区 → 照仿真坐这个方向的人数 */
  ride: Map<number, number>
  way: (d: number, r: BusRun) => Way
  spare: (d: number, r: BusRun) => number
}

/** 每个接驳方向：都去哪，到站后怎么走。和派车时用同一个口径，到站后另留几分钟余量 */
function dirsOf(model: Model, v: View): Dir[] {
  if (!v.shuttle) return []
  const s = v.scenario,
    net = model.network(s),
    S = net.pack.stations,
    ws = makeWorkspace(net),
    foot = model.footOf(s.service, s.lastMile)
  const into = new Map<number, number[]>()
  for (const f of foot) {
    if (!into.has(f.to)) into.set(f.to, [])
    into.get(f.to)!.push(f.from)
  }
  return v.shuttle.stops.map((x) => {
    const runs = v.shuttle!.runs.filter((r) => r.stop === x.stop).sort((a, b) => a.dep - b.dep),
      ride = new Map<number, number>()
    for (const r of runs) for (const [d, n] of r.byDest) ride.set(d, (ride.get(d) ?? 0) + n)
    const scans = new Map<number, Int32Array>(),
      scan = (t: number) => {
        let a = scans.get(t)
        if (!a) scans.set(t, (a = scanFrom(net, [{ station: x.stop, at: t }], ws).arrive.slice()))
        return a
      }
    const ready = (r: BusRun) => Math.ceil(r.arr / 5) * 5 + ALIGHT + CUSHION
    const reach = (d: number, t: number): 'rail' | 'half' | null => {
      const a = scan(t)
      return a[d] < NEVER ? 'rail' : (into.get(d) ?? []).some((e) => a[e] < NEVER) ? 'half' : null
    }
    const near = (d: number) => S[d].x != null && distKm(S[x.stop].x!, S[x.stop].y!, S[d].x!, S[d].y!) <= s.lastMile
    const memo = new Map<string, Way>()
    const way = (d: number, r: BusRun): Way => {
      if (d === x.stop) return { how: 'door' }
      const t = ready(r),
        id = `${d}|${t}`,
        hit = memo.get(id)
      if (hit) return hit
      const how = reach(d, t)
      let w: Way = near(d) ? { how: 'self' } : { how: 'none' }
      // 离接驳站不远又坐不到本站的，下车直接骑车，不绕去换地铁
      if (how === 'rail' || (how === 'half' && !near(d))) {
        const ends = how === 'rail' ? [d] : into.get(d)!.filter((e) => scan(t)[e] < NEVER)
        const j = ends
          .map((e) => routeTo(net, [{ station: x.stop, at: t }], e))
          .filter((y) => y?.legs.length)
          .sort((a, b) => a!.arrive - b!.arrive)[0]
        if (j) {
          const tr = net.trips[j.legs[0].trip]
          w = { how, line: net.pack.lines[j.legs[0].line].n, toward: S[tr.stops[tr.stops.length - 1]].n }
        }
      }
      memo.set(id, w)
      return w
    }
    // 真到了站台，离接不上还有几分钟
    const spare = (d: number, r: BusRun) => {
      const how = reach(d, ready(r))
      let t = Math.ceil(r.arr) + ALIGHT
      const t0 = t
      while (how && reach(d, t + 1) && t - t0 < 30) t++
      return t - t0
    }
    return { stop: x.stop, name: placeText(S[x.stop].n), runs, ride, way, spare }
  })
}

/** 同一个方向的车，中间断开 15 分钟以上就算两波 */
function wavesOf(model: Model, v: View, dirs: Dir[]): Wave[] {
  const S = model.packs.networks[v.scenario.service].stations,
    out: Wave[] = []
  for (const x of dirs) {
    const cut: BusRun[][] = []
    for (const r of x.runs) {
      const w = cut[cut.length - 1]
      if (w && r.dep - w[w.length - 1].dep <= 15) w.push(r)
      else cut.push([r])
    }
    for (const w of cut) {
      const to = new Map<number, number>()
      for (const r of w) for (const [d, n] of r.byDest) to.set(d, (to.get(d) ?? 0) + n)
      const by = [...to].sort((a, b) => b[1] - a[1]),
        riders = sum(w, (r) => r.riders),
        end = w[w.length - 1]
      // 按下车后要换的第一条线分组。每个片区看它最后接得上的是哪一班
      const kinds = new Map<
        string,
        { how: Way; ds: { d: number; n: number; until: number; run: BusRun; after: Way['how'] }[] }
      >()
      for (const [d, n] of by) {
        const ok = w.filter((r) => {
            const y = x.way(d, r).how
            return y === 'rail' || y === 'half'
          }),
          run = ok[ok.length - 1],
          way = x.way(d, run ?? w[0])
        if (way.how === 'none') continue
        // 同一条线上，有的片区后面的班次就接不上了，有的一直接得上，分开写
        const id =
          way.how === 'rail' || way.how === 'half'
            ? `${way.how}|${way.line}|${way.toward}|${(run?.dep ?? end.dep) < end.dep ? (x.way(d, end).how === 'none' ? 'none' : 'self') : 'all'}`
            : way.how
        if (!kinds.has(id)) kinds.set(id, { how: way, ds: [] })
        kinds.get(id)!.ds.push({ d, n, until: run?.dep ?? end.dep, run: run ?? end, after: x.way(d, end).how })
      }
      const sets = [...kinds.values()].flatMap(({ how, ds }) => {
        // 断的时刻差六分钟以上的再拆开，免得早断的跟着晚断的说
        const cut: (typeof ds)[] = []
        for (const y of [...ds].sort((a, b) => a.until - b.until)) {
          const c = cut[cut.length - 1]
          if (c && y.until - c[0].until <= 6) c.push(y)
          else cut.push([y])
        }
        return cut.map((c) => ({ how, ds: c.sort((a, b) => b.n - a.n) }))
      })
      const next: Onward[] = sets
        .filter((k) => k.how.how !== 'door')
        .map(({ how, ds }) => {
          const people = sum(ds, (y) => y.n),
            names = ds.map((y) => placeText(S[y.d].n)),
            base = { names, areas: ds.length, people }
          if (how.how !== 'rail' && how.how !== 'half') return base
          const early = ds.reduce((a, y) => (y.until < a.until ? y : a))
          return {
            ...base,
            line: lineText(how.line),
            toward: placeText(how.toward),
            half: how.how === 'half',
            ...(early.until < end.dep && {
              until: early.until,
              after: early.after === 'none' ? ('none' as const) : ('self' as const),
            }),
            spare: x.spare(early.d, early.run),
          }
        })
        .filter(
          (y) =>
            y.people >=
            ('until' in y && y.until
              ? Math.max(5, riders * 0.02)
              : Math.max(3, riders * ('half' in y && y.half ? 0.08 : 0.03))),
        )
        .sort((a, b) => b.people - a.people)
      // 去处很散时，只写人最多的几组
      const main = next.filter((y) => y.until == null).slice(0, 3),
        stopping = next.filter((y) => y.until != null).slice(0, 4)
      out.push({
        stop: x.name,
        first: w[0].dep,
        last: end.dep,
        runs: w.length,
        every: w.length > 1 ? (end.dep - w[0].dep) / (w.length - 1) : 0,
        riders,
        to: by.slice(0, 5).map(([d]) => placeText(S[d].n)),
        areas: by.filter(([, n]) => n >= 1).length,
        near: v.scenario.lastMile,
        next: next.filter((y) => stopping.includes(y) || main.includes(y)),
      })
    }
  }
  return out.sort((a, b) => a.first - b.first)
}
const pace = (w: Wave) => (w.runs === 1 ? '' : w.every < 1.5 ? '，连续发' : `，平均 ${Math.round(w.every)} 分钟一班`)
const some = (xs: string[], n = 3) => (xs.length > n + 1 ? `${list(xs.slice(0, n))}等 ${xs.length} 个片区` : list(xs))
/** 到站以后怎么走，一组一句 */
export function onwardText(w: Wave): string[] {
  // 几组人卡在同一班上时，请地铁接应的话只写一次
  const tight = w.next.find((x) => x.line && x.spare != null && x.spare < 8)
  return w.next.map((x) =>
    tidy(
      `去${some(x.names)}，${after(x, w.near)}${x === tight ? `。最晚接得上的那一班只多 ${x.spare} 分钟，请地铁留人接应` : ''}`,
    ),
  )
}
function after(x: Onward, near: number): string {
  if (!x.line) return `下车后骑车或打车，都在 ${near} 公里以内`
  const when =
    x.until == null
      ? ''
      : `；${hm(x.until)} 以后发的班次${x.after === 'self' ? '到站时地铁已经收车，要骑车或打车' : '接不上，不再接这些人'}`
  return `换${x.line}往${x.toward}${x.half ? '，最后一段骑车或打车' : ''}${when}`
}
export const toText = (w: Pick<Wave, 'to' | 'areas'>): string =>
  w.areas > w.to.length + 3 ? `${w.to.slice(0, 3).join('、')}等 ${w.areas} 个片区` : w.to.join('、')

/** 广播和引导员哪几个时刻换词。换得勤现场跟不上，换得少就有人听到不对的话：
 *  喊早了，还赶得上的人会被劝去打车；喊晚了，有人白走一趟车站。在最多四次、隔开至少十分钟的排法里，挑听错的人最少的。
 *  返回每次的时刻，和这一次管到哪一刻断的线 */
export function whenToChange(events: { at: number; n: number }[], end: number): [number, number][] {
  if (!events.length) return []
  const all = sum(events, (y) => y.n) || 1,
    slots = Array.from({ length: 12 }, (_, i) => Math.round(end / 5) * 5 + 10 + i * 5)
  const miss = (t: number, at: number) => (at > t ? 3 * Math.max(0, at - t - 3) : Math.max(0, t - at - 5))
  let best: number[] = [],
    low = Infinity
  const go = (from: number, ts: number[]) => {
    if (ts.length) {
      const cost =
        sum(events, (y) => (y.n + all * 0.01) * Math.min(...ts.map((t) => miss(t, y.at)))) + all * 0.15 * ts.length
      if (cost < low - 1e-9) {
        low = cost
        best = ts
      }
    }
    if (ts.length < 4) for (let i = from; i < slots.length; i++) go(i + 2, [...ts, slots[i]])
  }
  go(0, [])
  const seen = best.map(() => -1)
  for (const y of events) {
    const c = best.map((t) => miss(t, y.at)),
      k = c.indexOf(Math.min(...c))
    seen[k] = Math.max(seen[k], y.at)
  }
  return best.flatMap((t, k) => (seen[k] < 0 ? [] : [[t, Math.max(...seen.slice(0, k + 1))] as [number, number]]))
}

/** 把挨得近的时刻并成一次，广播员和引导员才跟得上 */
function cluster<T extends { at: number }>(xs: T[], span: number, max = 99): T[][] {
  const out: T[][] = []
  for (const x of [...xs].sort((a, b) => a.at - b.at)) {
    const c = out[out.length - 1]
    if (c && x.at - c[0].at <= span) c.push(x)
    else out.push([x])
  }
  while (out.length > max) {
    let k = 1
    for (let i = 2; i < out.length; i++) if (out[i][0].at - out[i - 1][0].at < out[k][0].at - out[k - 1][0].at) k = i
    out[k - 1].push(...out[k])
    out.splice(k, 1)
  }
  return out
}

/** 路上堵、单程慢一半：发车表不改，每一班到站时还接不接得上 */
function jamOf(model: Model, v: View, dirs: Dir[]): Core['jam'] {
  if (!v.shuttle) return null
  const s = v.scenario,
    drive = new Map(v.shuttle.stops.map((x) => [x.stop, x.driveMin])),
    from = new Map<number, number>()
  const { lost } = walkTable({
    net: model.network(s),
    foot: model.footOf(s.service, s.lastMile),
    runs: v.shuttle.runs,
    minutes: (x) => drive.get(x)! * JAM,
    lastMileKm: s.lastMile,
    turnaround: SHUTTLE_DEFAULT.turnaround,
    // 一车人过半接不上，从这一班起就不该再叫人上车
    each: (r, n) => {
      if (n < r.riders / 2) from.delete(r.stop)
      else if (!from.has(r.stop)) from.set(r.stop, r.dep)
    },
  })
  return {
    left: v.totals.strandedAll + lost,
    stops: dirs
      .flatMap((x) => (from.has(x.stop) ? [{ stop: x.name, from: from.get(x.stop)! }] : []))
      .sort((a, b) => a.from - b.from),
  }
}

/** 到站以后换哪几条线，人多的在前。同一个片区早一班和晚一班换的线可能不同，按每一班坐了谁来数。
 *  最晚哪一班还接得上：看坐这条线的人，八成人都还接得上的最后一班 */
function changeOf(x: Dir, runs: BusRun[]): Face['change'] {
  const last = runs[runs.length - 1],
    by = new Map<string, Map<number, { n: number; at: number }>>(),
    all = sum(runs, (r) => r.riders)
  for (const r of runs)
    for (const d of new Set(runs.flatMap((y) => y.byDest.map(([k]) => k)))) {
      const w = x.way(d, r)
      if (w.how !== 'rail' && w.how !== 'half') continue
      const l = lineText(w.line),
        m = by.get(l) ?? new Map<number, { n: number; at: number }>(),
        on = r.byDest.find(([k]) => k === d)?.[1] ?? 0
      m.set(d, { n: (m.get(d)?.n ?? 0) + on, at: r.dep })
      by.set(l, m)
    }
  return [...by]
    .map(([line, m]) => ({ line, xs: [...m.values()].sort((a, b) => a.at - b.at), n: sum(m.values(), (y) => y.n) }))
    .sort((a, b) => b.n - a.n)
    .filter((y, i) => y.n >= all * (i ? 0.15 : 0.05))
    .slice(0, 3)
    .map(({ line, xs, n }) => {
      let c = 0
      const until = xs.find((y) => (c += y.n) > n * 0.2)!.at
      return { line, ...(until < last.dep && { until }) }
    })
}

/** 这几样只跟这一份结果有关，算一次留着：补上晚散表、误差范围时不用重算 */
type Parts = { gs: Group[]; dirs: Dir[]; waves: Wave[]; lasts: LastTrain[]; jam: Core['jam'] }
const kept = new WeakMap<View, Parts>()
function partsOf(model: Model, v: View): Parts {
  let p = kept.get(v)
  if (!p) {
    const dirs = dirsOf(model, v)
    p = {
      gs: groups(model, v),
      dirs,
      waves: wavesOf(model, v, dirs),
      lasts: lastsOf(model, v),
      jam: jamOf(model, v, dirs),
    }
    kept.set(v, p)
  }
  return p
}

export function runsheet(model: Model, base: View, v: View, x: Extra = {}): Runsheet {
  const s = v.scenario,
    e = s.end,
    venue = model.venue(s.venue),
    pack = model.packs.networks[s.service],
    S = pack.stations,
    n = (d: number) => placeText(S[d].n)
  const { gs, dirs, waves, lasts, jam } = partsOf(model, v),
    segs = gs.flatMap((g) => g.parts ?? [g]),
    bus = v.shuttle,
    all = v.totals.demand || 1,
    q0 = queueOf(model, v)
  /** 去处旁边就有走得到的站时，把两边的时间摆出来：走过去几分钟，坐车几分钟 */
  const whyOf = (stop: number, drive: number): { why?: string } => {
    const near = model
        .gates(s)
        .map((g) => ({ g, i: model.stationId(s.service, g.station) }))
        .map((x) => ({ ...x, km: distKm(S[x.i].x!, S[x.i].y!, S[stop].x!, S[stop].y!) }))
        .sort((a, b) => a.km - b.km)[0],
      ride = Math.round((s.pickup?.walk ?? SHUTTLE_DEFAULT.walk) + drive)
    return near && near.km <= 2 && near.g.walk - ride >= 5
      ? {
          why: `${n(stop)}不远：走到旁边的${placeText(near.g.station)}站约 ${near.g.walk} 分钟，坐车连走到上客点约 ${ride} 分钟`,
        }
      : {}
  }
  const net = model.network(s),
    notice = s.notice ?? [],
    /** 一条线延时多开的车。活动运行图加密的不算 */
    more = (l: string) => net.trips.filter((t) => t.extra && !t.empty && !t.rush && pack.lines[t.line].n === l),
    /** 「朱辛庄 22:50、23:00、23:10 往瀛海」：从哪站、几点发、往哪开 */
    departs = (xs: typeof net.trips): string => {
      const by = new Map<string, number[]>()
      for (const t of xs) {
        const k = [t.stops[0], t.stops[t.stops.length - 1]].map((i) => placeText(S[i].n)).join('|')
        by.set(k, [...(by.get(k) ?? []), t.dep[0]])
      }
      return [...by]
        .map(([k, ts]) => {
          const [a, b] = k.split('|'),
            at = ts.sort((p, q) => p - q).map(hm)
          return `${a} ${at.length > 3 ? `${at[0]} 到 ${at[at.length - 1]} 共 ${at.length} 列` : list(at)} 往${b}`
        })
        .join('；')
    },
    ext = Object.entries(s.extend)
      .filter(([, m]) => m > 0)
      .map(([l, m]) => {
        const both = s.oneWay?.[l] == null,
          /** 公告里已经延的，车也在里面，要减掉 */
          had = notice.some((y) => y.line === l) ? model.extras({ ...s, extend: {}, oneWay: undefined }, l) : null
        return {
          both,
          /** 写全：「8 号线双向」「8 号线往瀛海方向」 */
          name: both ? `${lineText(l)}双向` : model.extendName(s, l),
          /** 省着写：条条都延两头时只有线名 */
          short: model.extendName(s, l),
          minutes: m,
          trains: model.extras(s, l) - (had ?? 0),
          /** 公告已经定下的加开，不算在我们请地铁多开的里面 */
          already: had ?? 0,
          /** 平时半路就收、这晚要接着开到头的几趟 */
          on: model.goOn(s, l),
          ...(!had && { from: departs(more(l)) }),
        }
      }),
    extText = list(ext.map((y) => `${y.name}延时 ${y.minutes} 分钟`)),
    /** 地铁自己为这一场多开的车：照活动运行图加密的，没公布过运行图的按惯例加几列 */
    denser = model.rushOf(s),
    dense = denser.flatMap((y) => (y.headway ? [{ name: lineText(y.line), every: y.headway }] : [])),
    usual = denser.some((y) => !y.headway),
    /** 说定要放到多快的站口；本来就更快的不用提 */
    gate0 = model.access({ ...s, gateTo: undefined }),
    wider = model
      .gates(s)
      .map((y, k) => ({ station: y.station, perMin: s.gateTo?.[y.station] ?? 0, was: gate0[k].gatePerMin }))
      .filter((y) => y.perMin > y.was),
    lane = s.lane > 0,
    /** 我们请地铁备的空车。地铁自己加密的那些不算；加密得没有空档时，一列也插不进去 */
    spare = net.trips.filter((t) => t.empty && !t.rush),
    spareLines = [...new Set(spare.map((t) => lineText(pack.lines[t.line].n)))]
  const where = s.pickup?.name ?? '接驳车上客点',
    walk = s.pickup?.walk ?? SHUTTLE_DEFAULT.walk,
    left = v.totals.strandedAll,
    /** 没办成时真的会多剩人，才写「会有约多少人赶不上」。和协调会单同一个判断，差不到 50 人也不写 */
    extra = (n?: number | null): n is number => n != null && worse(left, n) && n - left >= 50,
    late0 = e >= DAY,
    /** 延时没批的后果。车照这张单开和车改派以后差得多，两个数都要写 */
    noLater = !extra(x.refused)
      ? ''
      : bus && x.swap != null && x.refused - x.swap >= 50
        ? `：车照这张单开，剩约 ${about(x.refused)} 人；车跟着改派，剩约 ${about(x.swap)} 人`
        : `：${bus ? '照样派车，也' : ''}会有约 ${about(x.refused)} 人赶不上`,
    note = caseOn(s),
    /** 离检票口最近的口。这一场有公告的，一律照公告，高德的不写 */
    mouths = note?.doors?.length ? null : (x.mouths ?? null),
    doors = (note?.doors ?? []).filter((y) => v.gates.some((g) => S[g.station].n === y.station)),
    doorsText = doors
      .map((y) => `${y.station}站${y.from == null ? '' : ' '}${doorText(y)}（公告见${y.src[0]}）`)
      .join('；'),
    // 进了站的人，要么坐上能到家的车，要么在站台上等到没车
    inside = sum(v.gates, (g) => g.people) - v.totals.home,
    stuck = inside >= 20 ? inside : 0
  const told = notice.map(
    (y) =>
      `${lineText(y.line)}${y.station}站${y.to ? `往${y.to}方向` : '双向'}延到${y.until >= DAY ? '次日 ' : ' '}${hm(y.until)}`,
  )
  const gone = segs.filter((g) => g.state === 'gone'),
    alive = segs.filter((g) => g.state !== 'gone')
  const used = new Set(v.gates.filter((g) => g.people >= 20).map((g) => g.station)),
    busy = lasts.filter((y) => used.has(y.station) || !used.size)
  /** 过了这一刻，走到哪个站都没有车了 */
  const quit = Math.max(0, ...busy.map((y) => y.at - y.walk)),
    out = Math.min(e + s.clearMin * 1.6, quit - 3),
    /** 场子基本走空。再往后换词只为零星几个人，整条线地叫反而叫错，改成一个个问 */
    empty = Math.max(e + 10, Math.floor(e + s.clearMin * 1.6)),
    /** 一散场，走到哪个站都赶不上了 */
    none = segs.every((g) => cutBy(g, e + SOON_MIN)),
    closed = !lasts.length || lasts[0].at <= e,
    /** 加密撑到几点；一直到末班的是空的 */
    until = e + rushTo(s) < quit ? e + rushTo(s) : null,
    denseText = `${list(dense.map((y) => `${y.name} ${y.every} 分钟一班`))}`,
    /** 另外请地铁多撑几分钟；平时就撑到末班的，没有什么可多撑 */
    plusMin = dense.length && e + s.rushMin < quit ? (s.rushMore ?? 0) : 0,
    rushText = plusMin
      ? `平时撑到 ${hm(e + s.rushMin)}，请${until ? `多撑 ${plusMin} 分钟，到 ${hm(until)}` : '一直撑到末班'}`
      : until
        ? `撑到 ${hm(until)}`
        : '一直到末班'

  /** 判断一段线断没断。at 再细看到一个站：这时走过去，去这一站的人多半赶不上 */
  type Dead = ((y: Group) => boolean) & { at?: (d: number) => boolean; skip?: Set<number> }
  const deadBy = (seen: number): Dead =>
    Object.assign((g: Group) => cutBy(g, seen), {
      at: (d: number) => Math.min(q0.failFrom[d], v.cliffExit[d] + 1) <= seen,
    })
  /** 说整条线接不上以前先核一遍：这条线自己的站，按客流至少六成都断了才算；不算换乘站（去宋家庄的人不会说自己
   *  去亦庄线），要断了九成。还有一成人走得到，就只点断了的那几站，不然还有车的那一头也被叫去打车 */
  const most = (line: string, dead: Dead): boolean => {
    const own = [...new Set(pack.lines.find((l) => l.n === line)!.seq)].filter((d) => v.demand[d] > 0),
      only = own.filter((d) => pack.lines.filter((l) => l.seq.includes(d)).length < 2),
      lost = new Set(
        segs
          .filter(dead)
          .flatMap((y) => y.ds)
          .filter((d) => dead.at?.(d) ?? true),
      ),
      share = (ds: number[]) =>
        sum(
          ds.filter((d) => lost.has(d)),
          (d) => v.demand[d],
        ) / (sum(ds, (d) => v.demand[d]) || 1)
    return share(own) >= 0.6 && (!only.length || share(only) >= 0.9)
  }
  /** 一段线里去掉牌子上写着的站再叫，免得同一个站名叫去两个地方；一站不剩的整段不叫 */
  const less = (xs: Group[], signed: Set<number>): Group[] =>
    xs.flatMap((g) => {
      const ds = g.ds.filter((d) => !signed.has(d)),
        seq = pack.lines.find((l) => l.n === g.line)!.seq,
        own = ds.filter((d) => seq.includes(d))
      if (ds.length === g.ds.length) return [g]
      const areas = (own.length ? own : ds).sort((a, b) => v.demand[b] - v.demand[a]).slice(0, 4)
      return ds.length ? [{ ...g, areas: areas.map((d) => placeText(bareText(S[d].n))) }] : []
    })
  /** 只断了几站的，点哪几站：真断了的、牌子上又没写的，人多的先说 */
  const spots = (g: Group, dead?: Dead): string[] => {
    const seq = pack.lines.find((l) => l.n === g.line)!.seq,
      ds = g.ds.filter((d) => dead?.at?.(d) && !dead.skip?.has(d)),
      own = ds.filter((d) => seq.includes(d))
    return ds.length
      ? (own.length ? own : ds)
          .sort((a, b) => v.demand[b] - v.demand[a])
          .slice(0, 4)
          .map((d) => placeText(bareText(S[d].n)))
      : g.areas
  }
  const part = (g: Group, dead?: Dead) => `${lineText(g.line)}的${list(spots(g, dead).slice(0, 4))}一带`
  /** 一段线怎么叫：同一条线的另一头走法不同时，点出是哪几站。要说没车的，把判断没车的办法放在 dead */
  const name = (g: Group, kind: (y: Group) => unknown, dead?: Dead): string => {
    if (dead && !most(g.line, dead)) return part(g, dead)
    const other = segs.find((y) => y.ds !== g.ds && y.line === g.line)
    if (!other || kind(other) === kind(g)) return lineText(g.line)
    return g.people >= other.people
      ? `${lineText(g.line)}（${list(other.areas.slice(0, 4))}一带除外）`
      : `${lineText(g.line)}的${list(g.areas.slice(0, 4))}一带`
  }
  const names = (xs: Group[], kind: (y: Group) => unknown, dead?: Dead) => [
    ...new Set(xs.map((g) => name(g, kind, dead))),
  ]
  /** 只说了几站，不是整条线 */
  const partly = (l: string) => /^[^（]*一带/.test(l)
  /** 整条线放前面，只说几站的放最后，不然分不清哪几站是哪条线的 */
  const along = (xs: string[]) => {
    const some = partly,
      full = xs.filter((l) => !some(l))
    const all = [full.length ? `${list(full)}沿线` : '', ...xs.filter(some)].filter(Boolean)
    return all.length < 2 ? all.join('') : `${all[0]}，还有${all.slice(1).join('，')}`
  }

  // ── 接驳车：哪些片区、从几点起、去哪个方向牌 ──
  /** 广播和牌子上怎么叫一个片区 */
  const call = (d: number) => placeText(bareText(S[d].n))
  /** 从几点起走出场馆的人，坐地铁多半赶不上，要改坐接驳车 */
  const callAt = (d: number) => Math.max(e, Math.min(q0.failFrom[d], v.cliffExit[d] + 1, sooner.get(d) ?? Infinity))
  /** 地铁还没断、车却已经要发的片区：提前到几点喊。不提前，这一波就是空车 */
  const sooner = new Map<number, number>()
  /** 这一段线要按没车说了，车上又留着他们的座位，就一起叫去坐车：不能前脚说没车、后脚空着座位开走 */
  const due = (d: number, seen: number) => callAt(d) <= seen || segs.some((g) => cutBy(g, seen) && g.ds.includes(d))
  /** 哪几个方向的车几点发完，挨得近的一起撤牌 */
  const ends = cluster(
      dirs.map((y) => ({ at: y.runs[y.runs.length - 1].dep + 1, stop: y.name })),
      10,
    ),
    over = new Map(ends.flatMap((c) => c.map((y): [string, number] => [y.stop, c[c.length - 1].at])))
  /** 每个方向从几点起不再接哪些片区：再发的车到站已经接不上了 */
  const cuts = waves.flatMap((w) =>
      cluster(
        w.next
          .filter((o) => o.until != null && o.after === 'none' && o.people >= 10)
          .map((o) => ({ at: o.until! + 1, o })),
        3,
      ).map((c) => ({
        stop: w.stop,
        at: c[0].at,
        // 先去掉括号里的线名再去重：木樨地有两条线的站，名单上只写一遍
        names: [...new Set(c.flatMap(({ o }) => o.names.map(bareText)))],
        to: c.map(({ o }) => o),
      })),
    ),
    drops = new Map<string, { at: number; names: string[] }[]>()
  for (const { stop, at, names } of cuts) drops.set(stop, [...(drops.get(stop) ?? []), { at, names }])
  /** 这一版刚换上五分钟内，这个方向就要撤牌、或者就要把这个片区划掉的，不叫：免得刚换又换 */
  const brief = (stop: string, t: number, d?: number) =>
    d == null
      ? over.get(stop)! <= t + 5
      : !!drops.get(stop)?.some((y) => y.at <= t + 5 && y.names.includes(bareText(call(d))))
  /** 几点走出场馆的人，还能坐上的各个方向；一个片区有几个方向的车时，只喊人最多的那个，免得同一批人听到两块牌子 */
  const ahead = new Map<number, { y: Dir; ds: number[]; riders: number }[]>()
  const callsAt = (t: number) => {
    let hit = ahead.get(t)
    if (hit) return hit
    const left = dirs.map((y) => {
        const m = new Map<number, number>()
        if (!brief(y.name, t))
          for (const r of y.runs)
            if (r.dep >= t + walk)
              for (const [d, k] of r.byDest) if (!brief(y.name, t, d)) m.set(d, (m.get(d) ?? 0) + k)
        return { y, m }
      }),
      mine = new Map<number, Dir>(),
      most = new Map<number, number>()
    for (const { y, m } of left)
      for (const [d, k] of m)
        if (k > (most.get(d) ?? 0)) {
          most.set(d, k)
          mine.set(d, y)
        }
    hit = left.map(({ y, m }) => ({
      y,
      ds: [...m.keys()].filter((d) => mine.get(d) === y).sort((a, b) => y.ride.get(b)! - y.ride.get(a)!),
      riders: sum(m.values(), (k) => k),
    }))
    ahead.set(t, hit)
    return hit
  }
  type Call = ReturnType<typeof callsAt>[number]
  const calls = callsAt(e)
  /** 人够多、值得念出来的片区；人很散时也要念头几个 */
  const big = (c: Call, ds: number[]) => {
    const xs = ds.filter((d) => c.y.ride.get(d)! >= sum(c.y.runs, (r) => r.riders) * 0.03)
    return xs.length >= 4 ? xs : ds.slice(0, 5)
  }
  /** 这一刻喊这个方向时，点哪些片区。走到上客点以后还得有接得上的班次 */
  const naming = (c: Call, t: number, seen: number) => {
    const rail: string[] = [],
      self: string[] = [],
      door: string[] = [],
      ds: number[] = [],
      line = new Set<string>(),
      can = c.ds.filter((d) => due(d, seen))
    for (const d of big(c, can)) {
      const r = c.y.runs.find((y) => y.dep >= t + walk && c.y.way(d, y).how !== 'none')
      if (!r || ds.length >= 5) continue
      const w = c.y.way(d, r)
      if (w.how === 'rail' || w.how === 'half') {
        rail.push(call(d))
        line.add(lineText(w.line))
        // 早一班和晚一班要换的线可能不同，不同就只说换地铁
        for (const y of c.y.runs)
          if (y.dep > r.dep) {
            const z = c.y.way(d, y)
            if (z.how === 'rail' || z.how === 'half') line.add(lineText(z.line))
          }
      } else (w.how === 'self' ? self : door).push(call(d))
      ds.push(d)
    }
    // 念到的只占这个方向的一小半时，提醒大家看牌子
    return {
      rail,
      self,
      door,
      ds,
      line: [...line],
      thin: can.length > ds.length + 5 && sum(ds, (d) => c.y.ride.get(d)!) < sum(can, (d) => c.y.ride.get(d)!) * 0.5,
    }
  }

  // ── 大屏和广播 ──
  // 几万人散场时听不清长句，也记不住一串站名。广播只对要改走法的人说话：去坐接驳车的、地铁没车要打车的；别的人照常进站。
  // 站名清单都在大屏和方向牌上。延时也不念：一听延时，该赶车的人会慢下来；大屏等地铁确认了再写
  const longLines = [
      ...new Set([...notice.map((y) => y.line), ...Object.keys(s.extend).filter((l) => s.extend[l] > 0)]),
    ],
    /** 今晚只有一头收得晚的线，公告和自己请延的合起来看：不说清楚，去另一头的人会以为自己那边也还有车 */
    longWay = Object.fromEntries(longLines.map((l) => [l, model.laterWay(s, l)]).filter(([, d]) => d != null)),
    /** 有只延一头的：另一头也算没有延长，两头都延的要写明 */
    single = Object.keys(longWay).length > 0,
    longer = longLines.map((l) => model.extendName({ service: s.service, oneWay: longWay }, l)),
    near = new Set(v.gates.map((y) => bareText(S[y.station].n)))
  /** 要在哪站换车；场馆边上的站不算 */
  const swapAt = (g: Group) => (g.change && !near.has(g.change) ? g.change : '')
  /** 走出场馆的人在 t 这一刻该听到、看到什么；seen 之前会断的线都按没车说 */
  const moment = (t: number, seen: number) => {
    const off = deadBy(seen),
      on = segs.filter((g) => !off(g)),
      dead = segs.filter(off)
    const dir = callsAt(t)
      .map((c) => ({ c, w: naming(c, t, seen) }))
      .filter(({ w }) => w.ds.length)
      .map(({ c, w }) => {
        // 整条线都没车了、又主要靠这个方向送的，直接说线名，没点到站名的人也知道该往哪走
        const lines = dead.filter(
          (g) =>
            !segs.some((y) => y !== g && y.line === g.line) &&
            most(g.line, off) &&
            g.bus >= g.people * 0.5 &&
            sum(g.ds, (d) => (c.ds.includes(d) ? c.y.ride.get(d)! : 0)) >= g.bus * 0.6 &&
            w.ds.some((d) => g.ds.includes(d)) &&
            w.ds.every((d) => !g.ds.includes(d) || pack.lines.find((l) => l.n === g.line)!.seq.includes(d)),
        )
        return { c, w, lines, own: w.ds.filter((d) => lines.some((g) => g.ds.includes(d))) }
      })
    /** 牌子上写着的片区：说「没车了」「去车站」时要把他们除外 */
    const signed = new Set(
      dir.flatMap(({ c, w }) => [
        ...w.ds,
        ...c.ds.filter(
          (d) =>
            due(d, seen) &&
            c.y.ride.get(d)! >= 10 &&
            c.y.runs.some((r) => r.dep >= t + walk && c.y.way(d, r).how !== 'none'),
        ),
      ]),
    )
    off.skip = signed
    return {
      t,
      on: less(on, signed),
      dead,
      off,
      dir,
      signed,
      /** 这一版要用到几点 */
      till: Math.min(...rounds.map(([x]) => x).filter((x) => x > t), t < empty ? empty : Infinity, quit + 1),
      /** 场子快走空了，不再整条线地叫 */
      ask: t >= Math.max(e + 10, empty - 9) && on.length > 0,
      few: sum(dead, (g) => g.people) > all * 0.5,
      /** 末班还没开走时不说「没有车了」：车还看得见，只是现在走过去赶不上 */
      over: lasts.length && t < lasts[0].at ? '现在走过去，今晚的地铁都赶不上了' : '今晚地铁已经没有车了',
      running: lasts.length > 0 && t < lasts[0].at,
    }
  }
  type Moment = ReturnType<typeof moment>
  /** 大屏上没车要打车的几段线。短信照着写 */
  const carsOf = ({ dead, dir, signed }: Moment): Group[] => {
    const whole = new Set(dir.flatMap((x) => x.lines))
    return less(
      dead.filter((g) => !whole.has(g)),
      signed,
    ).sort((a, b) => a.stop - b.stop)
  }
  /** 每个方向的牌子写什么。人多的大站先写，按线归到一起；车没发完就接不上的不写，免得举着牌子还要划 */
  const facesOf = (x: Dir): Face[] => {
    const k = x.runs.findIndex((r, i) => i > 0 && r.dep - x.runs[i - 1].dep > 15),
      parts = k < 0 ? [x.runs] : [x.runs.slice(0, k), x.runs.slice(k)],
      gone = drops.get(x.name) ?? []
    const out = parts.map((runs, i): Face => {
      const ride = new Map<number, number>(),
        end = runs[runs.length - 1].dep,
        from = i ? turned.get(x.name)! : e,
        until = i < parts.length - 1 ? turned.get(x.name)! : over.get(x.name)!
      for (const r of runs) for (const [d, n] of r.byDest) ride.set(d, (ride.get(d) ?? 0) + n)
      const ds = [...ride].filter(([, n]) => n >= 1).sort((p, q) => q[1] - p[1]),
        out = gone.filter((y) => y.at > runs[0].dep && y.at <= end),
        off = new Set(out.flatMap((y) => y.names)),
        on = (g?: Group) => (g ? lineText(g.line) : ''),
        lineOf = (d: number) => on(gs.find((g) => g.ds.includes(d))),
        said = [...(heard.get(x.name)?.call ?? [])].filter((y) => ds.some(([d]) => call(d) === y || lineOf(d) === y)),
        /** 同一段时间里，别的方向送这一处送得更多：写在那块牌子上，免得两块牌子写同一个站 */
        theirs = (d: number, n: number) =>
          dirs.some(
            (z) =>
              z !== x &&
              sum(z.runs, (r) => (r.dep >= from && r.dep < until ? (r.byDest.find(([y]) => y === d)?.[1] ?? 0) : 0)) >
                n,
          ),
        kept = ds.filter(([d]) => !off.has(call(d))),
        mine = kept.filter(([d, n]) => !theirs(d, n)),
        stay = (mine.length ? mine : kept).map(([d]) => d),
        big = said.length
          ? said.slice(0, 3)
          : [...new Set((stay.length ? stay : ds.map(([d]) => d)).map(call))].slice(0, 2),
        small: Face['small'] = [],
        seen = new Set(big)
      let left = SIGN_MAX - big.filter((y) => !/线$/.test(y)).length
      for (const d of stay) {
        const y = call(d)
        if (left <= 0) break
        if (seen.has(y)) continue
        const had = small.find((z) => z.line === lineOf(d))
        if (had) had.names.push(y)
        else small.push({ line: lineOf(d), names: [y] })
        seen.add(y)
        left--
      }
      return {
        from,
        until,
        first: runs[0].dep,
        last: end,
        runs: runs.length,
        big,
        small,
        change: changeOf(x, runs),
        cut: out
          .map((y) => ({ at: y.at, names: y.names.filter((z) => big.includes(z)) }))
          .filter((y) => y.names.length),
      }
    })
    // 后一拨去的还是那几处，就不用翻面
    const [one, two] = out,
      had = [...one.big, ...one.small.flatMap((y) => [y.line, ...y.names])]
    return two && two.big.every((y) => had.includes(y))
      ? [
          {
            ...one,
            until: two.until,
            last: two.last,
            runs: one.runs + two.runs,
            change: changeOf(x, x.runs),
            cut: [...one.cut, ...two.cut],
          },
        ]
      : out
  }
  /** 站口留了通道的，要赶末班的线后面加这一句。通道口的牌子照大屏这一行写 */
  const quick = lane ? '。到站口走「赶末班」通道' : ''
  /** 大屏这一版：一行一种走法，线名、站名列全 */
  const boardOf = (k: Moment): Board[] => {
    const { on, off, dir, signed, few, over, running, till, ask } = k
    const except = (xs: Group[], names: string[]) =>
      xs.some((g, i) => !partly(names[i]) && g.ds.some((d) => signed.has(d))) ? '。接驳车名单上的片区除外' : ''
    /** 下一版换上以前，这段线就有几站要断了 */
    const soon = (g: Group) => g.ds.filter((d) => v.cliffExit[d] < till - 1)
    const dying = (g: Group) => sum(soon(g), (d) => v.demand[d]) >= g.people * 0.08
    /** 还叫去车站的线，把快断的几站点出来，免得他们照着大屏白走一趟 */
    const warn = (gs: Group[], x: string): string => {
      if (!gs.some(dying)) return x
      const ds = gs.flatMap(soon).filter((d) => !signed.has(d)),
        most = [...new Set(ds)].sort((a, b) => v.demand[b] - v.demand[a]).slice(0, 3),
        who = ds.length < sum(gs, (g) => g.ds.length) * 0.9 ? `${list(most.map(call))}一带` : '',
        note = `${who || (x.endsWith('）') ? '其他站' : '')}先问引导员`
      return x.endsWith('）') ? `${x.slice(0, -1)}，${note}）` : `${x}（${note}）`
    }
    /** 一条线两段走法一样时名字也一样，只写一遍 */
    const once = (xs: Group[], lines: string[]) =>
      [...new Set(lines)].map((l) => {
        const gs = xs.filter((_, i) => lines[i] === l)
        return { gs, text: warn(gs, l) }
      })
    const early = (xs: Group[]) => [...xs].sort((a, b) => a.stop - b.stop)
    const bus = dir.map(({ c, w, lines, own }): Board => {
      const rest = w.ds.filter((d) => !own.includes(d)),
        who = [
          lines.length ? `${list(lines.map((g) => lineText(g.line)))}沿线（${list(own.map(call))}）` : '',
          rest.length ? `${list(rest.map(call))}一带` : '',
        ],
        how = !w.self.length
          ? w.rail.length
            ? `。到站换${w.line.length < 3 ? list(w.line) : '地铁'}`
            : ''
          : !w.rail.length
            ? '。到站后还要骑车或打车'
            : `。到站后，去${list(w.rail)}的换地铁，去${list(w.self)}的要骑车或打车`
      return {
        kind: 'bus',
        head: `接驳车「${c.y.name}」`,
        text: `${who.filter(Boolean).join('，还有')}${how}${w.thin ? '。名单上的其他片区，也在这里上车' : ''}`,
        stop: c.y.name,
        names: w.ds.map(call),
      }
    })
    if (ask) {
      const cars = few ? [] : carsOf(k),
        lines = names(cars, off, off),
        guide = '请先问身边的引导员，再决定去哪个站'
      return [
        ...bus,
        cars.length
          ? {
              kind: 'off',
              head: `地铁接不上了，请到${CARS}`,
              text: `${along(lines)}${except(cars, lines)}。其他方向${guide}`,
            }
          : {
              kind: 'off',
              head: `${few ? `多数方向${running ? '赶不上末班' : '没有地铁'}了，` : ''}${guide}`,
              text: '',
            },
      ]
    }
    if (few) {
      const by = (y: Group) => `${off(y)}|${swapAt(y)}`,
        lines = on.map((g) => name(g, by)),
        go = once(on, lines).map(({ gs, text }) => `${text}${swapAt(gs[0]) ? `，在${swapAt(gs[0])}站换车` : ''}`)
      return [
        ...(on.length
          ? [
              {
                kind: 'go' as const,
                head: `还有地铁，请到${gateOf(on, venue.flow)}`,
                text: `${go.join('；')}${except(on, lines)}${on.some((g) => g.state === 'rush') ? quick : ''}`,
              },
            ]
          : []),
        ...bus,
        {
          kind: 'off' as const,
          head: `${on.length || bus.length ? `其他方向${running ? '多半赶不上末班' : '都没有地铁'}了` : over}，请到${CARS}`,
          text: '',
        },
      ]
    }
    /** 同一条线人少的那一段时间充足、人多的那一段要赶，就一起按要赶的说 */
    const kind = (g: Group): string => {
      const b = segs.find((y) => y.ds !== g.ds && y.line === g.line && y.people > g.people),
        // 用不到下一版就有几站要断的，不能说时间充足
        how = (y: Group) => (y.state === 'ok' && dying(y) ? 'rush' : y.state)
      return off(g) ? 'off' : how(g) === 'ok' && b && !off(b) ? how(b) : how(g)
    }
    const cars = carsOf(k),
      rush = early(on.filter((g) => kind(g) === 'rush')),
      ok = on.filter((g) => kind(g) === 'ok')
    const line = (kind: Board['kind'], xs: Group[], head: string, by: (y: Group) => unknown): Board[] => {
      const lines = xs.map((g) => name(g, by, kind === 'off' ? off : undefined)),
        text = kind === 'off' ? [...new Set(lines)] : once(xs, lines).map((y) => y.text)
      return xs.length ? [{ kind, head, text: `${along(text)}${except(xs, lines)}` }] : []
    }
    return [
      ...(longer.length
        ? [
            {
              kind: 'longer' as const,
              head: '今晚延长',
              text: `${list(longer)}。其他${single ? '方向和' : ''}线路以车站公告为准`,
            },
          ]
        : []),
      ...bus,
      ...line('off', cars, `地铁接不上了，请到${CARS}`, off),
      ...line('go', rush, `直接去${gateOf(rush, venue.flow)}，路上不要停留`, kind).map((y) => ({
        ...y,
        text: y.text + quick,
      })),
      ...line('ok', ok, `时间充足，按引导到${gateOf(ok, venue.flow)}进站`, kind),
    ]
  }
  /** 广播的一版：最多三句，每句念得完。bus 是喊到了哪几个方向的接驳车，cars 是叫去打车的那几处 */
  type Voice = { say: string[]; bus: Name[]; cars: Name[] }
  const voiceOf = ({ t, on, dead, off, dir, signed, few, over, running, ask }: Moment, was: Voice): Voice => {
    const guide = '还没离开的观众，请先问身边的引导员，再决定去哪个站，请不要奔跑。'
    /** 大屏名单上写着的那几个方向，都要到站再换地铁 */
    const onList = `大屏名单上有的坐接驳车${dir.every(({ w }) => w.rail.length) ? '再换地铁' : ''}`
    if (few && ask)
      return {
        say: [
          running ? '现在才走过去，多数方向赶不上末班了。' : '多数线路已经没车了。',
          ...(dir.length ? [`${onList}，没有的先问引导员。`] : []),
          guide,
        ],
        bus: dir.map((x) => ({ text: '', place: false, of: x.c.y.name })),
        cars: [],
      }
    if (few) {
      const gate = gateOf(on, venue.flow),
        left = [
          ...new Set(
            on.map((g) => {
              // 另一头已经没车的，说清是哪个方向，不然那一头的人也会往车站走
              const o = segs.find((y) => y.ds !== g.ds && y.line === g.line)
              return `${lineText(g.line)}${o && off(o) && g.dir != null && o.dir !== g.dir ? model.wayText(s.service, g.line, g.dir) : ''}`
            }),
          ),
        ],
        // 车还在开，只是走过去赶不上：不说没车，已经走到半路的人听了会掉头
        short = `现在走过去还赶得上的，只有${list(left)}，开到哪站看大屏。`,
        // 整条线都赶不上的先说，一听就知道是不是自己；只断了几站的说站名
        lost = fitSay(
          [...dead]
            .sort((a, b) => b.people - a.people)
            .map((g): Name => {
              const l = lineText(g.line)
              return name(g, off, off) === l
                ? { text: l, place: false, of: g.line }
                : { text: spots(g, off)[0], place: true, of: g.line }
            })
            .sort((a, b) => Number(a.place) - Number(b.place)),
          (x) => `现在才走过去，去${x}的多半赶不上末班，走之前先看大屏。`,
        ).say,
        /** 第一版是说给还在场子里的人听的，后面几版先安抚已经走在路上的人 */
        later = t > e && on.length > 0
      return {
        say: [
          ...(later ? ['已经在去车站路上的，请继续往前走。'] : []),
          !on.length
            ? `${over}${dir.length ? '' : `，请到${CARS}`}。`
            : left.length <= 4 && spoken(short) <= SAY_MAX
              ? short
              : lost,
          ...(dir.length
            ? [`${on.length ? '赶不上的，' : ''}${onList}，别的去${CARS}${later ? '，不要奔跑' : ''}。`]
            : on.length
              ? [`赶不上的请到${CARS}${later ? '，不要奔跑，听从现场引导' : ''}。`]
              : []),
          ...(later
            ? []
            : [
                on.length
                  ? `坐地铁的请${gate.length < 8 ? `到${gate}` : '按引导进站'}，不要奔跑，听从现场引导。`
                  : CALM,
              ]),
        ],
        bus: dir.map((x) => ({ text: '', place: false, of: x.c.y.name })),
        cars: [],
      }
    }
    // 每个方向只叫一个名字：整条线靠它送的叫线名，不然叫人最多的那一站。念不下的方向由引导员直接领
    const all = (y: Dir) => sum(y.ride.values(), (k) => k)
    const bus = fitSay(
      [...dir]
        .sort((a, b) => all(b.c.y) - all(a.c.y))
        .map(({ c, w, lines }) => ({
          text: lines.length ? lineText(lines[0].line) : call(w.ds[0]),
          place: !lines.length,
          of: c.y.name,
        })),
      (x) => `去${x}的观众，请跟着方向牌去坐接驳车。`,
    )
    // 接驳车不到家门口，坐到站还要换地铁：说得下就说到哪站、换哪条线，说不下就只说再换地铁
    const ride = dir.filter(({ c }) => bus.got.some((y) => y.of === c.y.name)),
      at =
        ride.length === 1 && ride[0].w.line.length === 1 ? `，到${ride[0].c.y.name}换 ${ride[0].w.line[0].trim()}` : '',
      swap = ride.filter(({ w }) => w.rail.includes(call(w.ds[0]))).length,
      /** 到站时地铁已经收车，最后一段自己走 */
      alone = ride.filter(({ w }) => w.self.includes(call(w.ds[0]))).length,
      tails =
        swap && alone
          ? ['，下车后有的换地铁，有的要打车', '，下车换地铁或打车', '，有的还要打车']
          : alone
            ? [
                alone < ride.length ? '' : '，下车后还要骑车或打车',
                alone < ride.length ? '' : '，下车还要打车',
                '，有的还要打车',
              ]
            : !swap
              ? []
              : swap < ride.length
                ? ['，有的还要换地铁']
                : [at, '，下车再换地铁', '，再换地铁'],
      fit = () => tails.find((x) => x && spoken(bus.say + x) <= SAY_MAX)
    let half = fit()
    // 说不下就把前半句说短，换地铁、打车这件事不能省
    if (!half && (swap || alone)) {
      bus.say = bus.say.replace('的观众，请跟着方向牌去坐接驳车', '的，请跟方向牌坐接驳车')
      half = fit()
    }
    if (half) bus.say = bus.say.replace(/。$/, `${half}。`)
    // 没车的只叫人最多的几处。有几站写在接驳车牌子上的线不叫，免得同一批人听到两种走法
    const gone = dead
        .filter((g) => !g.ds.some((d) => signed.has(d)))
        .sort((a, b) => b.people - a.people)
        .map((g): Name => {
          const l = lineText(g.line)
          return name(g, off, off) === l
            ? { text: l, place: false, of: g.line }
            : { text: spots(g, off)[0], place: true, of: g.line }
        }),
      has = (xs: Name[], x: Name) => xs.some((y) => y.text === x.text),
      // 正在念的都还对、人最多的那处也在里面，就接着念，少换一次词
      cars = fitSay(was.cars.every((x) => has(gone, x)) && gone[0] && has(was.cars, gone[0]) ? was.cars : gone, (x) => {
        return `去${x}的观众，地铁接不上了，请到${CARS}。`
      }),
      say = [bus.say, cars.say].filter(Boolean)
    return {
      say: ask
        ? [...say, guide]
        : [...say, `${say.length ? '其他' : ''}坐地铁的请按引导进站，拿不准的先看大屏，请不要奔跑。`],
      bus: bus.got,
      cars: cars.got,
    }
  }

  // ── 时间安排 ──
  const rows: Row[] = [],
    /** 几月几日几点；没填日期就只写几点 */
    dayAt = (t: number) => (s.date ? `${t >= DAY ? nextDay(s.date) : shortDate(s.date)} ${hm(t)}` : at(t)),
    shift = (x.late ?? []).length > 1
  rows.push({
    at: e - 60,
    who: '现场指挥',
    act: shift
      ? '核对今晚实际几点散。晚了就查「晚散对照表」，看多多少人、哪些线没车；差 10 分钟以上，按新时刻重出一份。'
      : `核对今晚实际几点散。和 ${hm(e)} 差 10 分钟以上，就按新时刻重出一份。`,
  })
  if (told.length) rows.push({ at: e - 60, who: '地铁', act: `核对公告的延时：${told.join('；')}。` })
  if (ext.length)
    rows.push({
      at: e - 60,
      who: '地铁',
      act: `确认${extText}已下达到各站。没确认，本单作废，换成不延时的那一份${noLater}。`,
    })
  /** 每个方向几辆：按每辆车的第一趟分 */
  const lead = dirs.map((y) => ({
      name: y.name,
      k: [...new Set((bus?.runs ?? []).map((r) => r.bus))].filter(
        (b) => bus!.runs.filter((r) => r.bus === b).sort((a, c) => a.dep - c.dep)[0].stop === y.stop,
      ).length,
    })),
    idle = s.buses - sum(lead, (y) => y.k),
    queue = [...lead.filter((y) => y.k).map((y) => `${y.name} ${y.k} 辆`), ...(idle > 0 ? [`机动 ${idle} 辆`] : [])]
  const peak = bus
    ? Math.max(...bus.runs.map((r) => bus.runs.filter((q) => q.dep >= r.dep && q.dep < r.dep + 5).length))
    : 0
  if (bus)
    rows.push({
      at: e - 30,
      who: '接驳车队',
      act: `${s.buses} 辆车到${s.pickup ? s.pickup.name : '上客点'}，按第一趟的方向列队：${queue.join('，')}。车号见逐班发车表。`,
      steps: [{ do: '到上客点列队', who: queue }],
    })
  rows.push({
    at: e - 15,
    who: '引导员',
    act: none
      ? `到位。散场时地铁已经赶不上，不立去车站的牌子。${bus ? `接驳车每个方向一块牌，写明到哪个站、去哪些片区；${CARS}、夜班公交站另立牌` : `只立${CARS}和夜班公交站的牌子`}。`
      : `到位。方向牌写线名和进站的车站${bus ? '；接驳车每个方向一块牌，写明到哪个站、去哪些片区；网约车另立牌' : '，另立网约车的方向牌'}。${doorsText ? `当晚出入口：${doorsText}。` : ''}`,
    steps: [
      { do: '到位', who: ['把方向牌立好，人站到牌子下'] },
      ...(none ? [] : doors.map((y) => ({ do: `去${y.station}站`, who: [doorText(y)] }))),
    ],
  })
  if (wider.length || lane)
    rows.push({
      at: e - 15,
      who: `地铁${lane ? '、引导员' : ''}`,
      act: `${wider.map((y) => `${y.station}站口放到每分钟 ${y.perMin} 人，开闸、免检、多开口都行。`).join('')}${lane ? '每个站口留一条「赶末班」通道，最多占一半闸机。通道口的牌子照大屏「直接去车站」那一行写，换版时跟着换。' : ''}`,
      ...(lane && { steps: [{ do: '站口的「赶末班」通道', who: ['只放大屏「直接去车站」那一行的人'] }] }),
    })
  rows.push({
    at: e,
    who: '场馆、公安',
    act: none
      ? `散场。按场馆疏散方案放行，不往地铁站引。`
      : `散场。按场馆疏散方案放行；去地铁的路上是否分批，由现场指挥按各站排队情况定。${venue.flow && !doors.some((y) => venue.flow!.includes(y.station)) ? `以往做法：${venue.flow}` : ''}`,
  })
  if (dense.length && until)
    rows.push({
      at: until - 10,
      who: '现场指挥、地铁',
      act: `加密说定到 ${hm(until)}${plusMin ? `（平时 ${hm(e + s.rushMin)}）` : ''}。站外还在排队，就请地铁先别收，再撑一会儿${extra(x.early) ? `：早收 10 分钟，赶不上的会多约 ${about(x.early - left)} 人` : ''}。`,
    })
  // 散场后七八分钟内就断的，从头就按接不上说
  const SOON = e + SOON_MIN
  // 散场后哪些片区改坐接驳车、哪条线不再往车站引：并成三四次换词，广播和引导员同时换
  const events = [
    ...calls.flatMap((c) =>
      big(c, c.ds)
        .filter((d) => c.y.ride.get(d)! >= 8)
        .map((d) => ({ at: callAt(d), g: null as Group | null })),
    ),
    ...alive.map((g) => ({ at: g.stop, g })),
  ].filter((y) => y.at > SOON && y.at <= out)
  const rounds = whenToChange(
    events.map((y) => ({ at: y.at, n: y.g ? y.g.people : 0 })),
    e,
  )
  // 换词的时刻排在五分钟的整点上，有的线已经断了几分钟才换：往前挪到断的那一刻，但不早过「建议不晚于」
  const half = (g: Group) => {
    let c = 0
    for (const d of [...g.ds].sort((a, b) => v.cliffExit[a] - v.cliffExit[b]))
      if ((c += v.demand[d]) >= g.people / 2) return v.cliffExit[d]
    return g.to
  }
  rounds.forEach((r, i) => {
    const [t, seen] = rounds[i - 1] ?? [e, SOON],
      xs = alive.filter((g) => g.stop > seen && g.stop <= r[1])
    r[0] = Math.min(
      r[0],
      Math.max(t + 10, Math.min(...xs.map(half)), ...xs.map((g) => (g.people < 50 ? 0 : g.safe - 3))),
    )
  })
  // 和「哪个站都没车了」那一版挤在一起的不单独换
  while (rounds.length && rounds[rounds.length - 1][0] > quit - 3) rounds.pop()
  // 逐波核对：喊到、走到以前就发走三分之一以上的，挪到赶得上首班的那一轮去喊
  const turns: [number, number][] = [[e, SOON], ...rounds]
  for (const y of dirs)
    for (const w of waves.filter((z) => z.stop === y.name)) {
      const runs = y.runs.filter((r) => r.dep >= w.first && r.dep <= w.last),
        ride = new Map<number, number>()
      for (const r of runs) for (const [d, k] of r.byDest) ride.set(d, (ride.get(d) ?? 0) + k)
      const of = (t: number) => callsAt(t).find((c) => c.y === y)!
      const heard = turns.find(([t, till]) => naming(of(t), t, till).ds.some((d) => ride.has(d)))?.[0] ?? Infinity
      if (sum(runs, (r) => (r.dep < heard + walk ? r.riders : 0)) <= w.riders / 3) continue
      const k = Math.max(0, turns.filter(([t]) => t + walk <= w.first).length - 1),
        ds = of(turns[k][0])
          .ds.filter((d) => ride.has(d))
          .sort((a, b) => ride.get(b)! - ride.get(a)!)
      for (const d of ds.slice(0, 5)) sooner.set(d, Math.min(sooner.get(d) ?? Infinity, k ? turns[k][1] : e))
    }
  // 广播和大屏一起编号：到点整版换，不用记哪一句改了
  /** 每一版广播叫了哪个方向、点的哪些片区 */
  const aired: { at: number; stop: string; ds: number[] }[] = []
  /** 广播喊过的方向：第一次喊到时点的是哪些片区，这一晚都怎么叫过。短信和方向牌照着写 */
  const heard = new Map<string, { c: Call; ds: number[]; call: Set<string> }>(),
    first = moment(e, SOON)
  let ver = 0,
    asked = false,
    voice: Voice = { say: [], bus: [], cars: [] },
    screen: Board[] = []
  const show = (t: number, k: Moment) => {
    const next = voiceOf(k, voice),
      { say } = next,
      board = boardOf(k),
      talk = say.join('') !== voice.say.join(''),
      id = (y: Board) => y.stop ?? y.kind,
      cut = screen.filter((y) => !board.some((z) => id(z) === id(y))).map((y) => y.head),
      had = new Set(screen.map((y) => y.head + y.text))
    for (const { of, text } of next.bus) {
      const { c, w } = k.dir.find((x) => x.c.y.name === of)!
      if (!heard.has(of)) heard.set(of, { c, ds: w.ds, call: new Set() })
      if (text) heard.get(of)!.call.add(text)
      aired.push({ at: t, stop: of, ds: w.ds })
    }
    voice = next
    screen = board
    if (!talk && !cut.length && board.every((y) => had.has(y.head + y.text))) return
    ver++
    const wait = !longer.length
      ? ''
      : board[0].kind === 'longer'
        ? '「今晚延长」那一行，地铁确认了再上屏。'
        : k.on.length
          ? '第 1 句等地铁确认了加车再念。'
          : ''
    rows.push({
      at: t,
      who: '大屏、广播',
      act:
        ver === 1
          ? `开始循环：这几句约 ${Math.ceil(sum(say, spoken) / 20) * 5} 秒念完，停 10 秒，再从头念。大屏放第 1 版${dirs.length ? '，下面滚动放接驳车的全名单' : ''}。${wait}`
          : talk
            ? `换第 ${ver} 版，广播和大屏一起换。`
            : `大屏换第 ${ver} 版，广播照念。`,
      ...(talk && { say, nums: say.map((_, i) => i + 1) }),
      ver,
      board: ver === 1 ? board : board.map((y) => (had.has(y.head + y.text) ? y : { ...y, fresh: true })),
      ...(cut.length && { cut }),
    })
    if (!k.ask || asked) return
    asked = true
    rows.push({
      at: t,
      who: '引导员',
      act: `场子快走空了，一个个问要去哪。那条线过了「车次极限」的，引到${CARS}；没过的才带去车站。拿不准的问现场指挥。`,
      steps: [{ do: '一个个问去哪', who: ['有车的才带去车站，拿不准的问现场指挥'] }],
    })
  }
  show(e, first)

  // 两轮换词之间还要办的事：哪个方向发完了，哪些片区接不上了，几点起走到哪个站都没车了
  const todo: { row: Row; hit?: { stops: string[]; names?: string[] }; end?: boolean }[] = []
  for (const c of ends)
    todo.push({
      row: {
        at: c[c.length - 1].at,
        who: '接驳车队、引导员',
        act: `${c.map((y) => `「${y.stop}」`).join('')}方向的车${c.length > 1 ? '都' : ''}发完了，撤下方向牌，请还在排队的人去${CARS}。`,
        steps: [
          {
            do:
              c.length > 1 && c.length === dirs.length
                ? '接驳车的牌子都撤'
                : `撤${c.map((y) => `「${y.stop}」`).join('')}牌`,
            who: [`车发完了，还在排队的人去${CARS}`],
          },
        ],
      },
      hit: { stops: c.map((y) => y.stop) },
    })
  for (const { stop, at, names, to } of cuts)
    todo.push({
      row: {
        at,
        who: '接驳车队、引导员',
        act: `「${stop}」方向不再接要换${[...new Set(to.map((o) => `${o.line}往${o.toward}`))]
          .map(
            (l) =>
              `${l}（${list(
                to
                  .filter((o) => `${o.line}往${o.toward}` === l)
                  .flatMap((o) => o.names.slice(0, 3))
                  .slice(0, 4),
              )}一带）`,
          )
          .join('、')}的人：再发的车到站，已经接不上。大屏的名单上撤掉这几个片区，请他们去${CARS}。`,
        steps: [
          {
            do: `「${stop}」牌下问一声`,
            who: [
              `去${list(names.slice(0, 3))}${names.length > 3 ? `等 ${names.length} 处` : ''}的接不上了，请去${CARS}`,
            ],
          },
        ],
      },
      hit: { stops: [stop], names },
    })
  /** 哪个站都没车以后，人往哪引 */
  const tail = `${dirs.some((y) => y.runs[y.runs.length - 1].dep > quit + walk) ? `${where}或` : ''}${CARS}`
  if (busy.length && (quit > e + 10 || (quit > e && !none)))
    todo.push({
      row: {
        at: quit + 1,
        who: '场馆、引导员',
        act: `不再往任何车站引：走过去，回家的末班都赶不上了。后面的人都引到${tail}。`,
        steps: [{ do: '不再往车站引', who: [`后面的人都去${tail}`] }],
      },
      end: true,
    })
  todo.sort((a, b) => a.row.at - b.row.at)
  let from = e + 10,
    was = SOON
  /** 到 till 以前该办的都办掉。大屏上有一行因此不对了才换一版；五分钟内反正要换的，等那时一起换。
   *  每一版都不叫五分钟内就要撤的，所以换上以后至少管六分钟；哪个站都没车了的那一版不等 */
  const pass = (till: number) => {
    while (todo.length && todo[0].row.at < till) {
      const { row, hit, end } = todo.shift()!
      rows.push(row)
      if (end) was = 1e9
      const wrong =
        !hit ||
        screen.some((y) => hit.stops.includes(y.stop!) && (!hit.names || y.names!.some((z) => hit.names!.includes(z))))
      const next = Math.min(till, todo.find((y) => y.end)?.row.at ?? Infinity)
      if (wrong && (end || next - row.at > 5)) show(row.at, moment(row.at, was))
    }
  }
  /** 喊得早、车还要等很久的方向，把首班时刻告诉引导员 */
  const wait = (y: Dir, t: number) => {
    const next = y.runs.find((r) => r.dep >= t + walk)!.dep
    return next - t > walk + 12 ? `（下一班约 ${hm(next)}）` : ''
  }
  /** 换版的同时，引导员把人改往哪带：gone 是从这时起不往车站引的，turn 是新喊到的接驳方向 */
  const guide = (t: number, k: Moment, gone: Group[], turn: { y: Dir; w: number[] }[]) => {
    if (!gone.length && !turn.length) return
    const now = t === e,
      few = now && k.few,
      go = few ? k.on.map((g) => name(g, k.off)) : [],
      // 牌子上写着的几处已经跟着牌子走了，只剩这些要带去打车。整条线的写前面，名单要删短时先删只说几站的
      cars = gone
        .flatMap((g) => {
          const seq = pack.lines.find((l) => l.n === g.line)!.seq,
            ds = g.ds.filter((d) => !k.signed.has(d)),
            own = ds.filter((d) => seq.includes(d))
          if (ds.length === g.ds.length) return [name(g, k.off, k.off)]
          return ds.length
            ? [
                `${lineText(g.line)}的${list(
                  (own.length ? own : ds)
                    .sort((a, b) => v.demand[b] - v.demand[a])
                    .slice(0, 4)
                    .map(call),
                )}一带`,
              ]
            : []
        })
        .sort((a, b) => Number(/一带$/.test(a)) - Number(/一带$/.test(b))),
      bus = turn
        .map(({ y, w }) => `去${list(w.map(call))}的，引到${where}，跟「${y.name}」方向牌${wait(y, t)}。`)
        .join('')
    rows.push({
      at: t,
      who: '引导员',
      act: few
        ? `${go.length ? `只把去${along(go)}的往车站引。` : ''}${bus}${go.length || bus ? '其余的都' : '所有人都'}引到${CARS}。`
        : `${bus}${cars.length ? `去${along(cars)}的，${now ? '不往车站引：地铁已经接不上了' : '不再往车站引：再走过去，多半接不上末班'}。引到${CARS}。` : ''}`,
      steps: [
        ...(go.length ? [{ do: '车站', who: go }] : []),
        ...turn.map(({ y, w }) => ({ do: `「${y.name}」牌${wait(y, t)}`, who: w.map(call) })),
        ...(few || cars.length ? [{ do: CARS, who: few ? [go.length || bus ? '其余的人' : '所有人'] : cars }] : []),
      ],
    })
  }
  guide(
    e,
    first,
    first.dead,
    first.dir.map(({ c, w }) => ({ y: c.y, w: w.ds })),
  )
  const change = (t: number, seen: number) => {
    pass(t)
    const k = moment(t, seen),
      had = new Set(screen.map((y) => y.stop))
    show(t, k)
    const gone = alive.filter((g) => g.stop <= seen && g.stop > was),
      ds = new Set(gone.flatMap((g) => g.ds))
    guide(
      t,
      k,
      // 哪个站都没车了，另有一行「不再往任何车站引」
      t > quit ? [] : gone,
      k.dir
        .map(({ c, w }) => ({ y: c.y, w: w.ds.filter((d) => callAt(d) > was || ds.has(d) || !had.has(c.y.name)) }))
        .filter((y) => y.w.length),
    )
    from = t + 10
    was = seen
  }
  for (const [t, seen] of rounds) change(t, seen)
  /** 场子走空时换上收尾的一版；几分钟后就哪个站都没车的，等那时一起换 */
  const finish = () => {
    if (asked || empty > quit - 4 || !segs.some((g) => !cutBy(g, was))) return
    const next = from
    change(empty, was)
    from = Math.max(next, empty + 5)
  }
  // 有的方向很晚才发车，前面几轮还没喊到：发车前补喊一轮
  for (const w of waves) {
    if (Math.max(from, w.first - walk - 5) > empty) finish()
    const soon = Math.max(from, w.first - walk - 5),
      // 几分钟后哪个站都没车了，广播反正要换，等到那时一起换
      t = soon <= quit && soon + 5 > quit && quit + 1 + walk <= w.last ? quit + 1 : soon
    if (!heard.has(w.stop) && t + walk <= w.last) change(t, t >= quit ? 1e9 : Math.max(was, t))
  }
  finish()
  pass(Infinity)
  // 有的方向广播一直没轮到，有的头一波走完才轮到，或者方向太多念不下：交给引导员直接带人，不然车到了没人上
  waves.forEach((w, i) => {
    const c = calls.find((y) => y.y.name === w.stop)!,
      runs = c.y.runs.filter((r) => r.dep >= w.first && r.dep <= w.last),
      ride = new Map<number, number>()
    for (const r of runs) for (const [d, k] of r.byDest) ride.set(d, (ride.get(d) ?? 0) + k)
    const told = Math.min(...aired.filter((y) => y.stop === w.stop && y.ds.some((d) => ride.has(d))).map((y) => y.at)),
      late = sum(runs, (r) => (r.dep < told + walk ? r.riders : 0)) > w.riders / 3
    if (heard.has(w.stop) ? !late : waves.findIndex((y) => y.stop === w.stop) < i) return
    const ds = (
        !heard.has(w.stop) && c.ds.length ? big(c, c.ds) : [...ride.keys()].sort((x, y) => ride.get(y)! - ride.get(x)!)
      ).slice(0, 4),
      at = Math.max(e, w.first - walk - 5),
      /** 这几处的人，广播正叫他们去哪几块牌子 */
      other = [
        ...new Set(
          aired
            .filter((y) => y.stop !== w.stop && y.at <= w.first && y.ds.some((d) => ds.includes(d)))
            .map((y) => `「${y.stop}」`),
        ),
      ]
    rows.push({
      at,
      who: '引导员',
      act: `「${w.stop}」方向 ${hm(w.first)} 起发车，广播里没有单独喊：把去${list(ds.map(call))}一带的人直接领到${where}，跟「${w.stop}」方向牌。${other.length ? `已经在${other.join('')}牌下排队的，也分一些过来。` : ''}`,
      steps: [{ do: `「${w.stop}」牌（广播没有喊）`, who: ds.map(call) }],
    })
  })
  for (const w of waves)
    rows.push({
      at: w.first,
      until: w.last > w.first ? w.last : undefined,
      who: '接驳车队',
      act: `发往${w.stop}，${w.runs} 班${pace(w)}。`,
    })
  // 隔很久才有下一班时，要有人跟排队的人说
  const holds = dirs.flatMap((y) =>
    y.runs.flatMap((r, i) => {
      const next = y.runs[i + 1]
      if (!next || next.dep - r.dep < 15) return []
      const rest = y.runs.slice(i + 1),
        /** 头一回隔这么久才再发车，去的地方也换了一批：牌子翻面 */
        turn = y.runs.findIndex((q, j) => j > 0 && q.dep - y.runs[j - 1].dep > 15) === i + 1,
        burst = rest.findIndex((q, j) => j > 0 && q.dep - rest[j - 1].dep > 15),
        k = burst < 0 ? rest.length : burst
      return [
        {
          at: r.dep + 1,
          stop: y.name,
          turn,
          next: hm(next.dep),
          say: `「${y.name}」方向下一班约 ${hm(next.dep)}，${k === 1 ? '只有一辆' : `有 ${k} 辆`}，留约 ${k * BUS_LOAD} 人等车，后面的人请去${CARS}。`,
          who: `留约 ${k * BUS_LOAD} 人等车，后面的人去${CARS}`,
        },
      ]
    }),
  )
  /** 哪块牌子几点翻面：头一拨车发完、下一拨还早的时候，和别的牌子一起翻 */
  const turned = new Map<string, number>()
  for (const c of cluster(holds, 10))
    for (const y of c) if (y.turn && !turned.has(y.stop)) turned.set(y.stop, c[c.length - 1].at)
  const faces = new Map(dirs.map((y) => [y.name, facesOf(y)]))
  // 广播改叫另一个方向以后，原来那块牌子当场划掉这一处：同一刻两块牌子不写同一个站
  const moved: Row[] = []
  for (const [name, fs] of faces)
    for (const f of fs)
      for (const place of f.big) {
        const to = aired
          .filter(
            (y) =>
              y.stop !== name &&
              y.at > (aired.find((z) => z.stop === name)?.at ?? Infinity) &&
              y.at > f.from &&
              y.at < f.until &&
              y.ds.some((d) => call(d) === place) &&
              !aired.some((z) => z.at === y.at && z.stop === name && z.ds.some((d) => call(d) === place)) &&
              faces.get(y.stop)!.some((g) => g.until > y.at && g.big.includes(place)),
          )
          .sort((a, b) => a.at - b.at)[0]
        const own = f.cut.find((y) => y.names.includes(place))
        if (!to || (own && own.at <= to.at)) continue
        f.cut = [
          ...f.cut.map((y) => ({ ...y, names: y.names.filter((z) => z !== place) })).filter((y) => y.names.length),
          { at: to.at, names: [place] },
        ].sort((a, b) => a.at - b.at)
        moved.push({
          at: to.at,
          who: '引导员',
          act: `「${name}」方向牌上划掉${place}：从这时起，去${place}的跟「${to.stop}」方向牌。`,
          steps: [{ do: `「${name}」牌划掉${place}`, who: [`改跟「${to.stop}」牌`] }],
        })
      }
  // 同一刻要划的几块牌子并成一行，单子才放得进一页
  for (const at of new Set(moved.map((x) => x.at))) {
    const same = moved.filter((x) => x.at === at)
    rows.push(
      same.length < 2
        ? same[0]
        : {
            ...same[0],
            act: `牌子对着广播改：${same.map((x) => x.act.replace('方向牌上划掉', '牌划掉').replace(/：从这时起.*「(.+?)」方向牌。$/, '，改跟「$1」牌')).join('；')}。`,
            steps: same.flatMap((x) => x.steps ?? []),
          },
    )
  }
  const flip = (y: (typeof holds)[number]) => y.turn && faces.get(y.stop)!.length > 1
  for (const c of cluster(holds, 10)) {
    // 几块牌子留的人一样多，就一起说
    const by = new Map<string, typeof c>()
    for (const y of c) by.set(`${flip(y)}${y.who}`, [...(by.get(`${flip(y)}${y.who}`) ?? []), y])
    rows.push({
      at: c[c.length - 1].at,
      who: '接驳车队、引导员',
      act: `${c.some(flip) ? `${c.flatMap((y) => (flip(y) ? [`「${y.stop}」`] : [])).join('')}牌翻到反面。` : ''}${c.map((y) => y.say).join('')}`,
      steps: [...by.values()].map((ys) => ({
        do: `${ys.map((y) => `「${y.stop}」`).join('')}牌${flip(ys[0]) ? '翻面' : ''}（下一班 ${[...new Set(ys.map((y) => y.next))].join('、')}）`,
        who: [`${ys.length > 1 ? '各' : ''}${ys[0].who}`],
      })),
    })
  }
  // 名单上撤掉的几处里，牌子大字也写着的，要当场划掉
  for (const y of rows)
    for (const [name, fs] of faces)
      for (const z of fs.flatMap((f) => f.cut))
        if (z.at === y.at && y.act.startsWith(`「${name}」方向不再接`)) {
          y.act = y.act.replace('撤掉这几个片区', `撤掉这几个片区，方向牌上划掉${list(z.names)}`)
          y.steps = [{ do: `「${name}」牌划掉${list(z.names)}，再问一声`, who: y.steps![0].who }]
        }
  if (lasts.length) {
    const z = lasts[0]
    rows.push({
      at: z.at,
      who: '车站',
      act: `${n(z.station)}站${lineText(z.line)}往${placeText(z.toward)}，是周边最后一班。开出后和场馆互报站内清空${stuck ? `：约 ${about(stuck)} 人进站后仍赶不上末班，要从站内引出来` : ''}。`,
    })
  }
  rows.sort((a, b) => a.at - b.at)

  // ── 开演前要定的事：安全工作方案是申请许可时交的材料，写进方案的都要赶在那之前定 ──
  const today = x.today ?? todayOf(),
    before: Runsheet['before'] = [],
    plan = (stage: Stage, who: string, what: string) =>
      before.push({
        stage,
        who,
        what,
        by: `${dueText(stage, s.date)}${overdue(stage, s.date, today) ? '（已过）' : ''}`,
      })
  plan(
    'apply',
    '演出方、主办方',
    `${minsEarly(s) ? `散场从 ${hm(planned(s))} 提前到 ${hm(e)}，写进申请许可的方案。两种做法先选一种：提前开演，要改票面时间、检票开门和安检到岗；删减返场，要艺人方确认` : '最晚几点必须散场'}；返场拖长了由谁叫停；散场后大屏和广播由谁管`,
  )
  if (ext.length)
    plan(
      'apply',
      '地铁运营单位',
      `${extText}，全程停站，共多开 ${sum(ext, (y) => y.trains)} 列，回库由地铁安排。批不下来就要重出一份${noLater}`,
    )
  if (dense.length)
    plan(
      'apply',
      '地铁运营单位',
      `散场时照活动运行图加密：${denseText}，${rushText}。以往公告只写「散场阶段」，没写到几点，要说定${extra(x.early) ? `；早收 10 分钟，会有约 ${about(x.early)} 人赶不上` : ''}`,
    )
  if (wider.length || lane)
    plan(
      'apply',
      '地铁运营单位、公安',
      `${[
        ...wider.map(
          (y) =>
            `${y.station}站口散场时每分钟放进 ${y.perMin} 人，开闸、免检、多开口都行，平时按 ${Math.round(y.was)} 人估`,
        ),
        ...(lane ? ['每个站口给赶末班的人留一条通道，最多占一半闸机'] : []),
      ].join('；')}${extra(x.slow) ? `。没${wider.length ? '放开' : '留'}，会有约 ${about(x.slow)} 人赶不上` : ''}`,
    )
  if (spare.length)
    plan(
      'apply',
      '地铁运营单位',
      `${list(spareLines)}每个方向备 ${s.specials} 列空车，插得进时刻表空档的一共 ${spare.length} 列：${departs(spare)}`,
    )
  if (bus)
    plan(
      'apply',
      '车队，交管批准',
      `${s.buses} 辆 49 座大巴${idle > 0 ? `（排班用 ${s.buses - idle} 辆，其余机动）` : ''}，${dayAt(e - 30)} 前到场；${s.pickup ? `在${s.pickup.name}上客` : '上客点还没定，本单从场馆中心点算'}；最忙的 5 分钟要发 ${peak} 班，按几分钟坐满一车估，上客区至少要能同时停 ${peak} 辆，其余的车另有地方候车`,
    )
  plan('apply', '公安、场馆安保', '各看台放行顺序、分区限流的位置')
  if (left >= 50)
    plan(
      'apply',
      '网约车平台、公交、交管',
      e < LATE_END
        ? `网约车上车点设在哪、能停多少辆：除了平时散场就打车的人，还要多接约 ${about(left)} 个坐不到家的人，请按同规模场次的单量加上这个数定。${cabsSay(cabsOf(left, x.fee ?? s))}；夜班公交要不要加车`
        : `网约车上车点设在哪、能停多少辆：最多约 ${about(left)} 人要另找车，其中一部分会提前自驾或约车。${cabsSay(cabsOf(left, x.fee ?? s))}；夜班公交要不要加车`,
    )
  plan(
    'check',
    '地铁运营单位',
    `周边${list(model.gates(s).map((g) => g.station))}站当晚开不开${
      doors.length
        ? `，出入口是否和公告一致：${doorsText}`
        : mouths
          ? `；${mouthAsk(
              v.gates.filter((g) => g.people >= 20).map((g) => S[g.station].n),
              mouths,
            )}`
          : '、哪个口只进不出'
    }${s.closed?.length ? `（本单按${list(s.closed)}站封站算）` : ''}。和本单不同就重出一份`,
  )
  if (usual)
    plan('check', '地铁运营单位', `散场时加开几列临客、哪几条线？本单按场馆周边每条线每个方向 ${s.usual} 列算，是假设`)
  // 公告延的是场馆那一站，车开到哪一头为止没说：说不准的那几站先按没有车安排
  for (const g of gone.filter((y) => notice.some((z) => z.line === y.line) && alive.some((z) => z.line === y.line)))
    plan(
      'check',
      '地铁运营单位',
      `${lineText(g.line)}加开的车，能不能让去${list(g.areas)}一带的人坐到家？本单按不能安排；要是能，重出一份`,
    )
  if (bus) {
    const to = bus.stops.map((y) => S[y.stop].n),
      /** 站名带线路的只比前面：「木樨地(1号线)」 */
      on = (xs: string[]) => list(to.map(bareText).filter((y) => xs.includes(y))),
      inner = on(NO_STOP),
      outer = on(AVENUE)
    plan(
      'check',
      '车队、交管',
      `${list(to)}站外能不能停车下客，路上有没有封路${inner ? `；${inner}站在长安街一带，停大巴要另外审批` : ''}${outer ? `；${outer}站在长安街延长线上，能否停车先问交管` : ''}`,
    )
  }
  if (note?.also) plan('check', '公交集团', note.also.replace(/。$/, ''))
  plan(
    'check',
    '演出方、主办方',
    `活动时间有没有变。要改，${s.date ? shortDate(workdaysBefore(s.date, CHANGE_WORKDAYS)) : `${CHANGE_WORKDAYS} 个工作日`}前向公安机关报变更`,
  )
  plan(
    'eve',
    '场馆、引导员',
    `从场馆到上客点${none ? '' : '、到各车站'}的路走一遍，方向牌立好；大屏和广播按单子试放一遍`,
  )
  plan(
    'day',
    '现场指挥',
    `散场前一小时核对实际几点散${ext.length ? '，延时下达了没有' : ''}${bus ? '，车到了没有' : ''}`,
  )
  if (told.length)
    plan(
      'day',
      '地铁运营单位',
      `核对已公布的延时：${told.join('；')}。${note?.later ? `${note.later}。` : ''}公告没提的线路今晚延不延，一起问清；和本单不同就重出一份`,
    )

  // ── 提前发给观众 ──
  const { off: isOff } = first,
    two = (xs: Group[]) => {
      const seen = new Set<string>()
      return list(
        xs
          .filter((g) => !seen.has(g.line) && seen.add(g.line))
          .map((g) => `${lineText(g.line)}（${g.areas.slice(0, 2).join('、')}）`),
      )
    }
  // 短信、第一版大屏、第一版广播用同一份名单：广播按线名叫的，短信也写线名。后来才喊的方向，先让人听广播
  const pick = (ds: number[], stop: number) => ds.filter((d) => d !== stop).slice(0, 3),
    way = (c: Call, ds: number[]) => {
      const xs = pick(ds, c.y.stop),
        l = first.dir.find((y) => y.c.y === c.y)?.lines.find((g) => xs.every((d) => g.ds.includes(d)))
      return `${c.y.name}（去${l && xs.length ? `${lineText(l.line)}的` : ''}${list(xs.map(n)) || c.y.name}）`
    }
  const atOnce = first.dir.map(({ c, w }) => ({ c, ds: w.ds })),
    // 只写后面广播真会叫到的方向，不然观众照短信等，等不到
    later = [...heard.values()].filter(({ c }) => !atOnce.some((y) => y.c.y === c.y))
  /** 「安贞门换 10 号线，平安里换 6 号线」 */
  const swaps = [...atOnce, ...later]
    .flatMap(({ c }) => {
      const xs = changeOf(c.y, c.y.runs).map((y) => y.line)
      return xs.length ? [`${c.y.name}换${xs.join('或 ').replace(/或 (?=\D)/g, '或')}`] : []
    })
    .join('，')
  const smsBus = `${atOnce.length ? `主办方安排了接驳车，开往${list(atOnce.map((y) => way(y.c, y.ds)))}，散场后跟方向牌上车，座位有限。` : ''}${later.length ? `${atOnce.length ? '晚些时候还有车' : '主办方安排了接驳车，'}开往${list(later.map((y) => way(y.c, y.ds)))}：先听现场广播，叫到再去坐车。` : ''}${swaps ? `接驳车不到家门口，下车还要换地铁：${swaps}。` : ''}`
  /** 短信里点到名坐接驳车的片区 */
  const told1 = new Set([...atOnce, ...later].flatMap(({ c, ds }) => pick(ds, c.y.stop)))
  // 没车的那几段和第一版大屏是同一份名单
  const walkers = first.few ? first.dead : carsOf(first),
    still = segs.filter((g) => !isOff(g)),
    lines = names(walkers, isOff, isOff)
  const sms =
    !walkers.length && !smsBus
      ? null
      : `【${venue.name}散场提醒】这场约${late0 ? '次日凌晨 ' : ' '}${hm(e)} 散场。${
          first.few
            ? still.length
              ? `散场后还有地铁的，是${still.map((g) => `${name(g, (y) => `${isOff(y)}|${swapAt(y)}`)}${swapAt(g) ? `，在${swapAt(g)}站换车` : ''}`).join('；')}。${smsBus}去其他方向的朋友，请提前约好车。`
              : `散场后地铁末班已过。${smsBus}请提前约好回家的车。`
            : `${smsBus}${walkers.length ? `${walkers.some((g) => g.ds.some((d) => told1.has(d))) ? '除了点到名坐接驳车的，' : ''}要去${lines.length > 4 ? along(lines) : `${two(walkers)}一带`}的朋友，散场后基本没有地铁能到，请提前约好车。` : ''}`
        }`
  if (sms) plan('eve', '演出方、主办方', '把下面这条短信发给观众，入场口立一块同样内容的牌子')
  before.sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage))

  const metro: Runsheet['metro'] = ext.map((y) => ({
    what: `${y.short}延时 ${y.minutes} 分钟`,
    detail:
      y.already && !y.trains
        ? '公告已经延到更晚，不用再加'
        : `${y.already ? '公告的末班' : '原末班'}之后每 ${HEADWAY} 分钟一趟，${y.both ? '双向，' : '只延这一个方向，'}全程停站，${y.already ? `在公告加开的 ${y.already} 列之外再加` : '共'} ${y.trains} 列${y.both ? '' : '，回库由地铁安排'}${y.on.length ? `；末班前后有 ${y.on.join('，')}` : ''}`,
    ...(y.from && { from: y.from }),
  }))
  if (spare.length)
    metro.push({
      what: `${list(spareLines)}备 ${spare.length} 列空车`,
      detail: `每个方向 ${s.specials} 列，插在时刻表的空档里。几点放，由地铁按当晚的运行图定`,
      from: departs(spare),
    })
  if (plusMin)
    metro.push({ what: `加密${until ? `多撑 ${plusMin} 分钟` : '撑到末班'}`, detail: `${denseText}，${rushText}` })
  for (const y of wider)
    metro.push({ what: `${y.station}站口放开`, detail: `散场时每分钟放进 ${y.perMin} 人：开闸、免检、多开口都行` })
  if (lane)
    metro.push({
      what: '站口留「赶末班」通道',
      detail: '每个站口一条，最多占一半闸机。照排就没车的人走这里，末班早的先进',
    })

  // 还剩下的人：走到站台那时还能坐到的、离家最近的站
  const areas = [...v.stranded.keys()]
    .filter((d) => v.stranded[d] >= 1)
    .sort((a, b) => v.stranded[b] - v.stranded[a])
    .slice(0, 8)
    .map((d) => ({ name: n(d), people: v.stranded[d], hub: v.hub[d] < 0 ? null : n(v.hub[d]) }))

  const a = left,
    b = base.totals.strandedAll,
    past = s.date != null && s.date < new Date().toISOString().slice(0, 10),
    same = v === base || Math.abs(a - b) < 1
  const r = a >= 50 || !same ? x.band : null,
    to = (y: Span) => `${about(y.low)} 到 ${about(y.high)}`
  const range = !r
    ? ''
    : same || !r.was
      ? `（换 48 组假设重算，八成情形在 ${to(r)} 之间）`
      : `人数是仿真估算：换 48 组假设重算，八成情形下，不做安排是 ${to(r.was)} 人，按本单是 ${to(r)} 人${r.cut && r.cut.least > 0 ? `；每一组都是按本单的更少，八成情形少 ${to(r.cut)} 人` : ''}。`
  /** 晚散到 end，新增哪些线路没车：第一轮广播已经说接不上的不算。算法和按那个时刻重出的单子一样，散场后几分钟内，还有车的人不到三成 */
  const lostBy = (end: number) => {
    const dead = (g: Group) => sum(g.ds, (d) => (v.cliffExit[d] >= end + 8 ? v.demand[d] : 0)) < g.people * 0.3
    return segs
      .filter((g) => g.state !== 'gone' && !isOff(g) && dead(g))
      .map((g) => {
        const o = segs.find((y) => y !== g && y.line === g.line)
        return (o && !dead(o)) || !most(g.line, (y) => y.state === 'gone' || dead(y))
          ? `${lineText(g.line)}${g.areas[0]}一带`
          : lineText(g.line)
      })
  }
  const late = (x.late ?? [])
    .filter((y) => y.end >= e)
    .map((y) => ({ ...y, lost: y.end === e ? [] : [...new Set(lostBy(y.end))] }))
  const seen = venue.origin,
    local =
      seen && JSON.stringify(s.tickets) === JSON.stringify(seen.districts)
        ? `本地观众去向按高德千舆客流画像里的常住地推算（${seen.label}）`
        : Object.keys(s.tickets ?? {}).length
          ? '本地观众去向按主办方的售票分布推算'
          : '本地观众去向按常住人口推算'
  const core: Core = {
    venue: venue.name,
    full: venue.full,
    auto: !!venue.auto,
    date: s.date,
    today,
    askBus: note?.bus ?? null,
    service: s.service === 'weekend' ? '周末' : '工作日',
    end: e,
    orig: minsEarly(s) ? planned(s) : null,
    name: (x.fee ?? s).name,
    attendance: s.attendance,
    none: b,
    plan: a,
    any:
      ext.length > 0 ||
      spare.length > 0 ||
      !!bus ||
      wider.length > 0 ||
      lane ||
      plusMin > 0 ||
      minsEarly(s) > 0 ||
      !same,
    range: r ? { low: r.low, high: r.high, ...(r.mid != null && { mid: r.mid }), ...(r.was && { was: r.was }) } : null,
    told: notice.map((y) => ({ line: lineText(y.line), station: y.station, until: y.until })),
    without: x.without ?? null,
    longer: ext.map(({ name, minutes, trains }) => ({ name, minutes, trains })),
    dense: dense.length ? { lines: dense, until, ...(plusMin > 0 && { more: plusMin }) } : null,
    wider: wider.map(({ station, perMin }) => ({ station, perMin })),
    lane,
    empties: spare.length ? { lines: spareLines, trains: spare.length } : null,
    buses: bus ? s.buses : 0,
    idle: bus ? idle : 0,
    home: s.lastMile,
    bays: peak,
    pickup: s.pickup?.name ?? null,
    walk,
    meet:
      s.pickup && (s.pickup.lng !== venue.lng || s.pickup.lat !== venue.lat)
        ? { name: s.pickup.name, near: { lng: venue.lng, lat: venue.lat } }
        : null,
    drive: x.drive ?? '单程时间按距离估，不是实时路况',
    check: bus ? (x.check ?? null) : null,
    around: bus ? (x.around ?? []) : [],
    ride: x.ride ?? null,
    mouths,
    yuan: ((f) => ({ bus: busFee(f), own: f.busYuan != null, crew: f.crewYuan ?? null }))(x.fee ?? s),
    cabs: cabsOf(left, x.fee ?? s),
    nobus: bus ? sum(q0.stranded, (y) => y) : null,
    refused: x.refused ?? null,
    swap: x.swap ?? null,
    kept: x.kept ?? null,
    early: x.early ?? null,
    bare: x.bare ?? null,
    slow: x.slow ?? null,
    shut: x.shut ?? null,
    limit: x.limit ?? null,
    jam,
    turns: rows.flatMap((y) => (y.ver && y.ver > 1 && y.at <= quit ? [y.at] : [])),
    quit: busy.length ? quit + 1 : null,
    final: lasts[0]
      ? {
          station: n(lasts[0].station),
          line: lineText(lasts[0].line),
          toward: placeText(lasts[0].toward),
          at: lasts[0].at,
        }
      : null,
  }
  return tidy({
    title: `${venue.full}散场交通协调会单`,
    core,
    facts: [
      ['活动日期', `${s.date ? fullDate(s.date) : '还没填'}，按${s.service === 'weekend' ? '周末' : '工作日'}时刻表`],
      [
        '散场时刻',
        `${late0 ? `次日 ${hm(e)}${s.date ? `，即 ${fullDate(s.date, 1).replace(/ 周.*/, '')}凌晨` : ''}` : hm(e)}${minsEarly(s) ? `（原定 ${hm(planned(s))}，提前 ${minsEarly(s)} 分钟）` : ''}`,
      ],
      ['到场观众', `${s.attendance.toLocaleString('zh-CN')} 人`],
      ['预计坐地铁', `约 ${about(v.totals.demand)} 人`],
      [
        '不坐地铁',
        `约 ${about(Math.max(0, s.attendance - v.totals.demand))} 人，走路、开车、公交、打车都在内，本单没有拆分`,
      ],
      // 单子会印出去、发出去，拿到的人也要知道
      ...(venue.auto ? [['车站和路程', '自动估的，没有现场核对'] as [string, string]] : []),
      [
        '散场加密',
        dense.length
          ? `照活动运行图，${denseText}，${rushText}（几点收是假设）`
          : usual
            ? `按惯例，场馆周边每条线每方向 ${s.usual} 列（假设）`
            : '没有，按平时的时刻表算',
      ],
      ...(s.closed?.length ? [['封站', s.closed.join('、')] as [string, string]] : []),
      ...(bus
        ? [
            [
              '接驳上客点',
              s.pickup
                ? `${s.pickup.name}，从场馆走约 ${s.pickup.walk} 分钟`
                : '未定，开演前必须定下。行车时间先从场馆中心点估',
            ] as [string, string],
          ]
        : []),
    ],
    verdict: `${none ? (closed ? '散场时地铁已经收车。' : '散场时走到哪个站，都赶不上回家的末班了。') : ''}${told.length ? `已按${past ? '当晚' : ''}公布的延时算：${told.join('；')}。${x.without != null ? `不延的话，约 ${about(x.without)} 人赶不上。` : ''}` : ''}${
      same
        ? `${told.length ? '按这个延时' : '不做安排时'}，约 ${about(b)} 人赶不上回家的地铁${range}。`
        : `${told.length ? '按公布的延时' : '不做安排时'}${minsEarly(s) ? `、照原定 ${hm(planned(s))} 散` : ''}，约 ${about(b)} 人赶不上回家的地铁。${told.length ? '再照本单安排' : '按本单执行'}，${worse(b, a) ? `反而变成约 ${about(a)} 人，比不做还差，不要照这一份执行` : `${about(a) === about(b) ? '仍是' : '降到'}约 ${about(a)} 人`}${!r || r.was ? '' : range}。${r?.was ? range : ''}`
    }${s.buses > 0 && !bus ? `填的 ${s.buses} 辆接驳车一班也不用发：赶不上的人太少、太散，凑不够一车。` : ''}`,
    before,
    sms,
    late,
    rows,
    groups: segs,
    waves,
    metro,
    premise: !bus
      ? null
      : `送走约 ${about(bus.riders)} 人的前提，是现场有人把点到名的片区直接引到上客点。${x.unguided != null && x.unguided < bus.riders * 0.9 ? `没人引导、只有走出场馆就没车的人来坐，约送走 ${about(x.unguided)} 人。` : ''}`,
    gates: v.gates
      .map((g) => ({
        station: n(g.station),
        people: g.people,
        peak: g.peak,
        peakAt: g.peakAt,
        ...doors.filter((y) => y.station === S[g.station].n).map((y) => ({ doors: y }))[0],
        lasts: lasts
          .filter((y) => y.station === g.station)
          .map((y) => ({
            line: lineText(y.line),
            toward: placeText(y.toward),
            at: y.at,
          })),
      }))
      .sort((p, q) => q.people - p.people),
    stuck,
    stops: (bus?.stops ?? []).map((y): Stop => {
      const { name, runs, ride } = dirs.find((d) => d.stop === y.stop)!
      return {
        stop: name,
        riders: y.riders,
        runs: y.runs,
        drive: y.driveMin,
        first: y.first,
        last: y.last,
        cars: lead.find((d) => d.name === name)!.k,
        deps: runs.map((r) => ({ at: r.dep, car: r.bus + 1 })),
        call: [...(heard.get(name)?.call ?? [])],
        names: [...new Set([...ride].sort((p, q) => q[1] - p[1]).flatMap(([d, k]) => (k >= 1 ? [call(d)] : [])))],
        drops: drops.get(name) ?? [],
        faces: faces.get(name)!,
        ...whyOf(y.stop, y.driveMin),
        to: { name: `${S[y.stop].n}地铁站`, lng: S[y.stop].x!, lat: S[y.stop].y! },
      }
    }),
    rest: { people: a, areas },
    sign: ['场馆', '主办方', '公安', '交管', '地铁', bus ? '车队' : '公交'],
    next: nextDay(s.date),
    note: `${venue.auto ? `${AUTO_NOTE}。` : ''}人数是仿真估算：时刻按公开的逐班时刻表，${local}，外地观众按酒店分布推算。执行前请用实际售票信息和地铁当日运行图复核。`,
  })
}
/** 请地铁定哪个口只进不出：「奥林匹克公园站 D 东南口、北土城站 B 口当晚只进不出，行不行」。最近的口都没查到的站不提 */
export function mouthAsk(stations: string[], mouths: Record<string, Door>, most = 9): string {
  const xs = stations.filter((y) => mouths[y]).slice(0, most)
  return xs.length
    ? `${list(xs.map((y) => `${y}站 ${mouths[y].main}`))}当晚只进不出，行不行。这是高德列出的最近口，开哪几个请地铁定`
    : '哪个口只进不出'
}
/** 去这个站走哪几个口：「21:00 起走 B2、C、D 口，B1 口只出不进」 */
export function doorText(x: Doors): string {
  const mouth = (ys: string[], say: string) => (ys.length ? [`${list(ys)} 口${say}`] : [])
  return [
    `${x.from == null ? '' : `${hm(x.from)} 起`}${x.both.length ? '走' : '只走'} ${list([...x.enter, ...x.both])} 口`,
    ...mouth(x.exit, '只出不进'),
    ...mouth(x.shut, '封闭'),
  ].join('，')
}
export const lastText = (x: Last): string => tidy(`${x.line}往${x.toward} ${hm(x.at)}`)

/** 问一条线几点前要走：看这条线自己的站，不只看最后一段坐这条线的那几站 */
export function lineSpan(
  model: Model,
  v: View,
  line: string,
): { from: number; to: number; safe: number; /** 散场几分钟后就没车的，占这条线的几成 */ gone: number } | null {
  const q0 = queueOf(model, v),
    own = [...new Set(model.packs.networks[v.scenario.service].lines.find((l) => l.n === line)?.seq ?? [])].filter(
      (d) => v.demand[d] > 0 && v.cliffExit[d] >= 0,
    ),
    all = sum(own, (d) => v.demand[d])
  if (all < 20) return null
  const q = (key: (d: number) => number, f: number) => {
    let c = 0
    const o = [...own].sort((a, b) => key(a) - key(b))
    for (const d of o) {
      c += v.demand[d]
      if (c >= all * f) return key(d)
    }
    return key(o[o.length - 1])
  }
  const from = q((d) => v.cliffExit[d], 0.1)
  return {
    from,
    to: q((d) => v.cliffExit[d], 0.9),
    safe: Math.min(
      from,
      q((d) => q0.sureUntil[d], 0.1),
    ),
    gone: sum(own, (d) => (v.cliffExit[d] < v.scenario.end + 8 ? v.demand[d] : 0)) / all,
  }
}

/** 第一轮广播里，这个片区那段线是不是按没车说 */
export const offAtOnce = (model: Model, v: View, d: number): boolean =>
  partsOf(model, v)
    .gs.flatMap((g) => g.parts ?? [g])
    .some((g) => g.ds.includes(d) && cutBy(g, v.scenario.end + SOON_MIN))

/** 单独写给一条线的现场播报，说法和协调会单第一轮广播一致。同一条线一头没车、一头还有的，分两句说 */
export function sayFor(model: Model, v: View, line: string): { text: string; people: number; state: State } | null {
  const { gs } = partsOf(model, v),
    g = gs.find((x) => x.line === line)
  if (!g) return null
  const off = (y: Group) => cutBy(y, v.scenario.end + SOON_MIN),
    xs = [...(g.parts ?? [g])].sort((a, b) => a.people - b.people),
    big = xs[xs.length - 1],
    kind = (y: Group): State => (off(y) ? 'gone' : y.state === 'ok' && !off(big) ? big.state : y.state),
    venue = model.venue(v.scenario.venue).name,
    l = lineText(line),
    three = (y: Group) => y.areas.slice(0, 3).join('、')
  const act = (y: Group, k: State) =>
    k === 'gone'
      ? `今晚地铁接不上了，请到${v.shuttle && served(y) ? '接驳车上客点' : CARS}。`
      : k === 'rush'
        ? `末班前车站要排长队，请直接离开${venue}前往${gateOf([y])}，中途不要停留。`
        : `时间充足，请按引导分批到${gateOf([y])}进站。`
  if (xs.length > 1 && kind(xs[0]) !== kind(big))
    return {
      text: tidy(
        `去${l}的${three(xs[0])}一带的观众请注意：${act(xs[0], kind(xs[0]))}去${l}其他各站的观众，${act(big, kind(big))}${CALM}`,
      ),
      people: g.people,
      state: kind(big),
    }
  // 只断了末梢几站的，只叫那几站的人
  const k = kind(big),
    lost = new Set(
      gs
        .flatMap((y) => y.parts ?? [y])
        .filter(off)
        .flatMap((y) => y.ds),
    ),
    own = [...new Set(model.packs.networks[v.scenario.service].lines.find((x) => x.n === line)!.seq)],
    some =
      k === 'gone' &&
      sum(
        own.filter((d) => lost.has(d)),
        (d) => v.demand[d],
      ) <
        sum(own, (d) => v.demand[d]) * 0.6
  return {
    text: tidy(`${some ? `去${l}的${three(g)}一带` : `去${l}沿线（${three(g)}）`}的观众请注意：${act(g, k)}${CALM}`),
    people: g.people,
    state: k,
  }
}

/** 到站以后换什么，一条线一句。一页放不下时用短的 */
export const changeText = (x: Face, short = false): string =>
  !x.change.length
    ? '不用换，下车骑车或打车'
    : tidy(
        x.change
          .map(
            (y) =>
              `换${y.line}${!y.until ? '' : short ? `（${hm(y.until)} 及以前发车）` : `，要坐 ${hm(y.until)} 及以前发的车`}`,
          )
          .join('；') + (!short && x.change.every((y) => y.until) ? '；再晚发的车，到站要骑车或打车' : ''),
      )
/** 方向牌的小字：「4 号线 黄村火车站、西红门」 */
export const smallText = (x: Face): string =>
  tidy(x.small.map((y) => `${y.line} ${list(y.names)}`).join('；')) || '不写'
/** 每块牌子一面一行：开往、到站换什么、大字、小字、到点。岗位那一页和附件共用 */
export const signRows = (r: Pick<Runsheet, 'stops'>): string[][] =>
  r.stops.flatMap((x) =>
    x.faces.map((y, i) => [
      x.faces.length < 2 ? x.stop : `${x.stop}，${hm(x.faces[1].first)} ${i ? '起' : '前'}`,
      changeText(y),
      list(y.big),
      smallText(y),
      faceText(y, i === x.faces.length - 1),
    ]),
  )
/** 这一面用到几点，中间要不要划掉大字 */
export const faceText = (x: Face, last: boolean): string =>
  [...x.cut.map((y) => `${hm(y.at)} 划掉${list(y.names)}`), `${hm(x.until)} ${last ? '撤牌' : '翻面'}`].join('；')
/** 全名单分成几段：一直接的写一行，早停的各写一行。大屏滚动放，引导员手里也留一份 */
export function signOf(x: Stop): { names: string[]; until: number; cut: boolean }[] {
  const gone = new Set(x.drops.flatMap((y) => y.names)),
    rest = x.names.filter((y) => !gone.has(y))
  return [
    ...(rest.length ? [{ names: rest, until: x.last + 1, cut: false }] : []),
    ...x.drops.map((y) => ({ names: y.names, until: y.at, cut: true })),
  ]
}

/** 复制到微信群里也读得顺的纯文本：前面是一页协调会单，后面是全本，当附件 */
export function asText(r: Runsheet): string {
  const out = [
      briefText(brief(r)),
      '',
      '以下是附件，全本',
      r.title,
      r.facts.map(([k, v]) => `${k}：${v}`).join('；'),
      r.verdict,
    ],
    lev = r.late.some((x) => Math.abs(x.none - x.plan) >= 1)
  if (r.late.length > 1) {
    out.push('', '晚散对照表')
    for (const x of r.late)
      out.push(
        `${at(x.end)} 散场：${lev ? `不做安排约 ${about(x.none)} 人赶不上，按本单约 ${about(x.plan)} 人` : `约 ${about(x.none)} 人赶不上`}${x.lost.length ? `；新增没车的线路：${x.lost.join('、')}` : ''}`,
      )
  }
  out.push('', '开演前要定的事')
  for (const x of r.before) out.push(`${x.who}（${x.by}）：${x.what}。`)
  if (r.sms) out.push('', `提前发给观众：${r.sms}`)
  out.push('', '当晚')
  r.rows.forEach((x, i) => {
    if (x.at >= DAY && (r.rows[i - 1]?.at ?? DAY) < DAY)
      out.push(`（以下是 ${r.next}凌晨）`.replace('是 次日', '是次日'))
    out.push(
      `${hm(x.at)}${x.until ? ` 到 ${hm(x.until)}` : ''}　${x.who}　${x.act}`,
      ...(x.say ?? []).map((y, k) => `　　${k + 1}. ${y}`),
      ...(x.board ?? [])
        .filter((y) => x.ver === 1 || y.fresh)
        .map((y) => `　　大屏${x.ver === 1 ? '' : '改成'}：${y.head}${y.text && `：${y.text}`}`),
      ...(x.cut ? [`　　大屏撤掉：${x.cut.join('；')}`] : []),
    )
  })
  if (r.waves.length) {
    out.push('', `接驳车，全部班次共约 ${about(sum(r.waves, (x) => x.runs) * BUS_LOAD)} 个座位`)
    for (const x of r.waves)
      out.push(
        `${x.stop}：${hm(x.first)}${x.last > x.first ? ` 到 ${hm(x.last)}` : ''}，${x.runs} 班，约 ${about(x.riders)} 人。${onwardText(
          x,
        )
          .map((y) => `${y}。`)
          .join('')}`,
      )
  }
  if (r.premise) out.push(r.premise)
  if (r.stops.length) {
    out.push('', '方向牌怎么写')
    for (const x of r.stops)
      out.push(
        `${x.stop}：${x.faces
          .map(
            (y, i) =>
              `${x.faces.length > 1 ? `${hm(x.faces[1].first)} ${i ? '起（反面）' : '前（正面）'}，` : ''}到站${changeText(y)}。大字写${list(y.big)}；小字写${smallText(y)}，别的站看大屏。${faceText(y, i === x.faces.length - 1)}`,
          )
          .join('。')}`,
      )
    out.push('', '接驳车全名单，大屏滚动放。早停的到点撤掉')
    for (const x of r.stops)
      out.push(
        `${x.stop}：${signOf(x)
          .map((y) => `${list(y.names)}（${hm(y.until)} 撤）`)
          .join('；')}`,
      )
  }
  if (r.metro.length) {
    out.push('', '请地铁配合')
    for (const x of r.metro) out.push(`${x.what}：${x.detail}${x.from ? `。${x.from}` : ''}`)
  }
  out.push('', '各站预计进站')
  for (const x of r.gates.filter((y) => y.people >= 20))
    out.push(
      `${x.station}：约 ${about(x.people)} 人${x.peak >= 50 ? `，${hm(x.peakAt)} 前后队伍最长，约 ${about(x.peak)} 人` : ''}${x.doors ? `。${doorText(x.doors)}（公告见${x.doors.src[0]}）` : ''}`,
    )
  if (r.stuck) out.push(`其中约 ${about(r.stuck)} 人进站后仍赶不上末班，要从站内引出来`)
  if (r.rest.people >= 1)
    out.push(
      '',
      `仍有约 ${about(r.rest.people)} 人需要另外安排，${r.rest.areas.length ? `主要去：${r.rest.areas.map((x) => `${x.name}${x.hub ? `（还能坐到${x.hub}）` : ''}`).join('、')}` : '分散在各片区，每处不到 1 人'}`,
    )
  out.push('', r.note)
  return out.join('\n')
}
