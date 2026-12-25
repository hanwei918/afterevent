/** 高德实时数据：末班核对、上客点、末班过后怎么回。只在使用者打开页面时查，结果只在内存里。
 *  接没接通在 amap.ts，接驳车的行车时间在 recheck.ts，站口和步行路程在 exits.ts，都从这里转出去 */
import { computed, effect, signal } from '@preact/signals'
import type { LngLat, Notice } from '../../amap/rest.ts'
import { canQuery } from '../../amap/config.ts'
import { dateFor, dayText } from '../../amap/date.ts'
import { parkingNote } from '../../amap/parking.ts'
import { nightPlan, shortLine, verdictOf, verify, type Verified } from '../../amap/verify.ts'
import { distKm } from '../../engine/plans.ts'
import { clock as hm } from '../../engine/network.ts'
import type { View } from '../state/view.ts'
import { base, hasLevers, model, packs, plain, scenario, set, shown } from '../state/store.ts'
import type { Pickup, Scenario } from '../state/scenario.ts'
import { amapRest, clockNow, config, dropped, hopeless, link, poke, stuck, watchLink, why } from './amap.ts'
import { ahead, driveNote, foresee, lotsOf, nightKey, planKey, recheck, replanned, watchDrives } from './recheck.ts'
import { easy } from '../state/finale.ts'
import { rideHome, rideSay } from './after.ts'
import { at as clockText, placeText } from '../text/text.ts'
import { watchDoors } from './exits.ts'
import { watchField } from './field.ts'

export {
  acceptPass,
  amapRest,
  amapTools,
  clockNow,
  config,
  cutLink,
  link,
  redo,
  retryMap,
  setConfig,
  stateOf,
  used,
  viaOf,
  type Kind,
  type Link,
  type Tally,
} from './amap.ts'
export {
  ahead,
  backToPlan,
  CAR_NOTE,
  driveNote,
  firm,
  stay,
  driveSay,
  drivesFor,
  jam,
  looked,
  lookedSay,
  better,
  nightKey,
  planKey,
  recheck,
  recheckNow,
  detourFor,
  refineFor,
  replan,
  replanned,
  replanNote,
  roads,
  routes,
  yardNow,
  type Look,
} from './recheck.ts'

// 站口和步行路程在 exits.ts
export { skirt, skirtSay } from './skirt.ts'
export { measureWalks, useWalks, walked, walkNote, walkPaths, walkSwap } from './exits.ts'

const stationList = () => packs.peek()!.networks.weekend.stations
export function startLive() {
  watchLink()
  watchDrives()
  watchScene()
  watchDoors()
  watchField()
  startAuto()
  watchNight()
  watchAhead()
}
/** 换过设定、刚配好一套安排的：末班核对完，照此刻的路况走一遍 */
function watchAhead() {
  let timer: ReturnType<typeof setTimeout> | undefined
  effect(() => {
    const plan = easy.value,
      a = auto.value
    clearTimeout(timer)
    if (!plan?.buses || !canQuery(config.value) || stuck() || !a || a.busy || a.of !== checkKey(scenario.value)) return
    timer = setTimeout(() => void foresee(plan), 300)
  })
}
/** 换了场馆或设定，前一场还在排队的请求就不用发了 */
let scene = new AbortController()
function watchScene() {
  let was = ''
  effect(() => {
    const id = checkKey(scenario.value)
    if (was && id !== was) {
      scene.abort()
      scene = new AbortController()
    }
    was = id
  })
}

// ───────── 末班复核 ─────────
/** 没查成 */
export const NONE = -2
export interface Check extends Verified {
  station: number
  error?: string
  at: number
}
/** 末班核对的结果只对这一组设定有效 */
export const checkKey = (s: Scenario): string =>
  JSON.stringify([
    s.venue,
    s.service,
    s.date ?? '',
    s.closed ?? [],
    s.notice ?? [],
    s.walks ?? null,
    s.pace,
    s.lastMile,
  ])
/** 设定 → 片区 → 核对结果。来回换场馆时不用重查；只在内存里 */
export const checks = signal<Map<string, Map<number, Check>>>(new Map())
const NOTHING: Map<number, Check> = new Map()
/** 当前设定下核对过的片区；设定变了就只剩新设定的 */
export const checked = computed(() => checks.value.get(checkKey(scenario.value)) ?? NOTHING)
export const checking = signal<number | 'batch' | null>(null)
/** 一条核对换成「一直坐地铁到本站，最晚几点走出场馆」。片区卡和「谁赶不上」表还算了下车后骑车或打车的最后一段，可以更晚，所以写的时候要带上「到本站」。
 *  ours 是 -1 时，散场前后都已经没车 */
export function exits(x: Check): { ours: number; amap: number | null; told: number | null } {
  const walk = x.amap != null && x.exit != null ? x.amap - x.exit : 0
  return { ours: x.ours < 0 ? -1 : x.ours - walk, amap: x.exit, told: x.told == null ? null : x.told - walk }
}
/** 执行前要去车站核的末班：高德比我们早 5 分钟以上的片区。不直接改结论，列出来让人去问 */
export const toConfirm = computed(() =>
  [...checked.value.values()]
    .filter((x) => verdictOf(x) === 'earlier')
    .map((x) => {
      const t = exits(x)
      return { station: x.station, name: stationList()[x.station].n, ours: t.ours, amap: t.amap!, via: x.via, at: x.at }
    })
    .sort((a, b) => a.amap - b.amap),
)
/** 高德附带的甩站、停运提示 */
export const alerts = computed((): Notice[] => {
  const all = [...checked.value.values()].flatMap((x) => x.notices).filter((n) => n.serious)
  return all.filter((n, i) => all.findIndex((x) => x.line === n.line && x.text === n.text) === i)
})
/** 公告延时的那一晚，高德也给了延时提示：原话和查询时刻 */
export const extended = computed((): { text: string; at: number } | null => {
  const x = [...checked.value.values()].find((y) => y.heard)
  return x ? { text: x.heard!, at: x.at } : null
})
/** 这一场向高德查的是哪一天 */
export const askedDate = computed(() => dateFor(scenario.value))
/** 每条高德结果都带上：按哪天查的，几点查的 */
export const askedSay = (at: number): string =>
  `${askedDate.value.note ?? `按 ${dayText(askedDate.value.date)}查`}，查询于 ${hm(at)}`

/** 核对一个片区；途中设定变了，结果作废，返回 null */
export async function check(station: number): Promise<Check | null> {
  const api = amapRest(),
    v = base.peek(),
    s = plain(scenario.peek()),
    key = checkKey(s),
    signal = scene.signal
  if (!api || !v || checkKey(v.scenario) !== key) return null
  let out: Check
  try {
    out = {
      ...(await verify(api, model, s, station, v.cliffExit[station], dateFor(s).date, signal)),
      station,
      at: clockNow(),
    }
  } catch (e) {
    if (dropped(e)) return null
    out = {
      station,
      at: clockNow(),
      via: null,
      ours: NONE,
      amap: null,
      plan: null,
      taxi: 0,
      floor: s.end - 90,
      gate: '',
      notices: [],
      exit: null,
      told: null,
      error: why(e),
    }
  }
  // 途中换了场馆或设定，这一条就不算数
  if (checkKey(scenario.peek()) !== key) return null
  checks.value = new Map(checks.peek()).set(key, new Map(checks.peek().get(key) ?? []).set(station, out))
  return out
}
let batch = 0
export async function checkOne(station: number) {
  const mine = ++batch
  checking.value = station
  try {
    await check(station)
  } finally {
    if (mine === batch) checking.value = null
  }
}
/** 赶不上人数最多的 n 个片区 */
export const worst = (v: View, n: number): number[] =>
  [...v.demand.keys()]
    .filter((d) => v.cliffExit[d] >= 0 && v.demand[d] > 0)
    .sort((a, b) => v.stranded[b] - v.stranded[a])
    .slice(0, n)
/** 一次核对几个。设定变了或又点了别的，就停 */
export async function checkTop(n = 10): Promise<void> {
  const v = base.peek()
  if (!v) return
  const mine = ++batch,
    key = checkKey(scenario.peek())
  checking.value = 'batch'
  try {
    for (const d of worst(v, n)) {
      if (mine !== batch || checkKey(scenario.peek()) !== key) return
      const old = checked.peek().get(d)
      if (old && !old.error) continue
      const r = await check(d)
      if (r?.error) return
    }
  } finally {
    if (mine === batch) checking.value = null
  }
}

// ───────── 打开页面后自动做的几件事 ─────────
/** 核对最受影响的 3 个片区。标题下那一行读的就是它。held 是自动核对的次数用完了，等人点 */
export const auto = signal<{ of: string; busy: boolean; list: number[]; held?: boolean } | null>(null)
/** 一个页面自动核对的次数有上限，来回试设定时不把额度耗光 */
const AUTO_MAX = 12
let turns = 0
async function open3(key: string, live: () => boolean, free: boolean): Promise<boolean> {
  const v = base.peek()!,
    list = worst(v, 3),
    open = () => list.some((d) => !checked.peek().has(d))
  // 查过的场次再回来，直接摆出来，不占次数
  if (open() && !free && ++turns > AUTO_MAX) {
    auto.value = { of: key, busy: false, list, held: true }
    return true
  }
  auto.value = { of: key, busy: open(), list }
  // 途中改了设定又马上改回来，会漏下几个，补查一遍
  for (let i = 0; i < 3 && live() && open() && link.peek().on !== 'bad'; i++) await checkTop(3)
  if (!live()) return false
  auto.value = { of: key, busy: false, list }
  return true
}
/** 自动核对停下以后，人点了接着核 */
export async function goOn() {
  const key = checkKey(scenario.peek())
  await open3(key, () => checkKey(scenario.peek()) === key, true)
}
function startAuto() {
  let ran = '',
    runs = 0,
    seq = 0,
    timer: ReturnType<typeof setTimeout> | undefined
  effect(() => {
    const c = config.value,
      v = base.value,
      s = scenario.value,
      n = poke.value
    clearTimeout(timer)
    if (!canQuery(c)) {
      if (auto.peek()) auto.value = null
      ran = ''
      return
    }
    const key = checkKey(s),
      id = `${JSON.stringify(c)}|${n}|${key}`
    // 主结果还没按这组设定算好，等它
    if (id === ran || stuck() || !v || checkKey(v.scenario) !== key) return
    // 拖着改设定的时候不查，停手一秒多再查
    timer = setTimeout(
      () => {
        ran = id
        void go(key, ++seq)
      },
      runs ? 1200 : 0,
    )
  })
  const go = async (key: string, mine: number) => {
    const live = () => mine === seq && checkKey(scenario.peek()) === key,
      s = scenario.peek()
    runs++
    // 首屏说的那一套，先照此刻的路况走一遍：现查里只有这一样会改动人数
    const plan = easy.peek(),
      v = base.peek()
    if (plan?.buses && v && ahead.peek()?.of !== planKey(plan)) {
      auto.value = { of: key, busy: true, list: worst(v, 3) }
      await foresee(plan)
    }
    // 上次没查成的，重来
    const had = checked.peek()
    if ([...had.values()].some((x) => x.error))
      checks.value = new Map(checks.peek()).set(key, new Map([...had].filter(([, x]) => !x.error)))
    if (!(await open3(key, live, false))) {
      if (ran.endsWith(`|${key}`)) ran = ''
      return
    }
    // 刚换过 Key，这一场的结果又都在：没有请求可发，问一句才知道通不通
    if (link.peek().on === 'trying') await ping(s.venue)
  }
}
/** 试一试通不通：问一条最短的步行路线 */
async function ping(venue: string) {
  const v = model.venue(venue),
    st = stationList().find((x) => x.n === v.access[0]?.station)
  if (st?.x != null)
    await amapRest()
      ?.walk([v.lng, v.lat], [st.x, st.y!])
      .catch(() => {})
}

// ───────── 接驳车在哪上客 ─────────
export const spots = signal<{ venue: string; list: Pickup[]; busy: boolean; note?: string } | null>(null)
/** 场馆 1.5 公里内的停车场，地面的排前面 */
export async function findSpots() {
  const venue = scenario.peek().venue
  if (!amapRest()) return
  spots.value = { venue, list: [], busy: true }
  const put = (list: Pickup[], note?: string) => {
    if (spots.peek()?.venue === venue) spots.value = { venue, list, busy: false, note }
  }
  try {
    const x = await lotsOf(venue)
    put(
      x.list.map((p) => {
        // 车从入口进，行车时间和司机导航都算到入口
        const [lng, lat] = p.gate ?? p.at
        return { name: p.name, lng, lat, walk: p.walk }
      }),
      parkingNote(x),
    )
  } catch (e) {
    put([], why(e))
  }
}
/** 现场已经谈好的地方，报名字或路口，请高德找到坐标，再量走过去多远。成功返回 null，否则返回原因 */
export async function pickupAt(name: string): Promise<string | null> {
  const api = amapRest(),
    venue = scenario.peek().venue,
    v = model.venue(venue)
  if (!api) return '先接入高德'
  try {
    const g = await api.geocode(name)
    if (!g) return `高德没找到「${name}」，写得再具体一点，例如加上路名和路口`
    const km = distKm(v.lng, v.lat, g.at[0], g.at[1])
    if (km > 3) return `高德找到的「${name}」离场馆 ${km.toFixed(1)} 公里，太远了，写得再具体一点`
    const w = await api.walk([v.lng, v.lat], g.at).catch((e) => {
      if (hopeless(e)) throw e
      return { meters: km * 1300 }
    })
    if (scenario.peek().venue === venue)
      set({
        pickup: { name, lng: g.at[0], lat: g.at[1], walk: Math.max(1, Math.round(w.meters / scenario.peek().pace)) },
      })
    return null
  } catch (e) {
    return why(e)
  }
}

/** 没接高德时也能填上客点：名字和走几分钟由使用者说，行车时间仍从场馆中心点算 */
export const pickupBy = (name: string, walk: number) => {
  const v = model.venue(scenario.peek().venue)
  set({ pickup: { name, lng: v.lng, lat: v.lat, walk } })
}
/** 这个上客点只有名字，没有坐标 */
export const pickupBlind = (s: Scenario): boolean => {
  const v = model.venue(s.venue)
  return !!s.pickup && s.pickup.lng === v.lng && s.pickup.lat === v.lat
}

// ───────── 末班过后怎么办 ─────────
export interface NightRow {
  station: number
  people: number
  plan: { lines: string; minutes: number } | null
  /** 0 是高德没给 */
  taxi: number
  error?: string
}
export const night = signal<{
  of: string
  /** 按路况重排过几回：重排以后剩下的人换了，要重新查 */
  rev: number
  /** 按几点走出场馆查的 */
  at: number
  /** 几点查的 */
  asked: number
  date: string
  note: string | null
  rows: NightRow[]
  busy: boolean
} | null>(null)
const revOf = (v: View): number => v.scenario.rev ?? 0
/** 眼前这套安排的；换了安排、又按路况重排过，就是 null */
export const nightNow = computed(() => {
  const x = night.value,
    v = shown.value
  return x && v && x.of === nightKey(v) && x.rev === revOf(v) ? x : null
})
/** 自动查只查剩下人最多的这几个片区 */
export const NIGHT_TOP = 5
/** 问过的不再占自动查的次数：短时间内重问，rest.ts 自己记着答案 */
const heard = new Set<string>()
let nights = 0
/** 剩下人最多的几个片区，请高德查夜班公交和打车费。free：人点的，不占自动查的次数 */
export async function findNight(n = NIGHT_TOP, free = true) {
  const api = amapRest(),
    v = shown.peek()
  if (!api || !v) return
  const s = v.scenario,
    of = nightKey(v),
    rev = revOf(v),
    from = model.venue(s.venue),
    S = packs.peek()!.networks[s.service].stations,
    at = Math.max(s.end + 60, 23 * 60 + 30),
    { date, note } = dateFor(s)
  const top = [...v.stranded.keys()]
      .filter((d) => v.stranded[d] >= 1)
      .sort((a, b) => v.stranded[b] - v.stranded[a])
      .slice(0, n),
    asks = top.map((d) => `${s.venue}|${d}|${date}|${at}`),
    rows: NightRow[] = []
  if (!free && asks.some((x) => !heard.has(x)) && ++turns > AUTO_MAX) return
  const mine = ++nights
  const put = (busy: boolean) => {
    night.value = { of, rev, at, asked: clockNow(), date, note, rows: [...rows], busy }
  }
  rideHome.value = null
  put(true)
  for (const [i, d] of top.entries()) {
    let stop = false
    try {
      const r = await api.transit([from.lng, from.lat], [S[d].x!, S[d].y!], { date, at, night: true }),
        p = nightPlan(r.plans, at)
      heard.add(asks[i])
      rows.push({
        station: d,
        people: v.stranded[d],
        plan: p && { lines: p.legs.map((l) => shortLine(l.line)).join('转'), minutes: Math.round(p.minutes) },
        taxi: r.taxiYuan,
      })
    } catch (e) {
      rows.push({ station: d, people: v.stranded[d], plan: null, taxi: 0, error: why(e) })
      stop = hopeless(e)
    }
    // 又重新查了一遍，或者查的途中设定变了，这一批就作废
    if (mine !== nights) return
    const now = shown.peek()
    if (!now || nightKey(now) !== of || revOf(now) !== rev) {
      night.value = null
      return
    }
    if (stop) break
    put(true)
  }
  put(false)
  const say = rideSay(
    rows.map((x) => ({ name: placeText(S[x.station].n), lines: x.plan?.lines ?? null, taxi: x.taxi, error: x.error })),
    clockText(at),
    hasLevers(s) ? undefined : '赶不上的人里',
  )
  rideHome.value = say ? { of, at: clockNow(), say } : null
}
/** 剩下不到这么多人，就不自动查了 */
const NIGHT_FEW = 20
/** 采用方案以后自己去查。有接驳车的，等车次复核出了结果再查，不和它抢 */
function watchNight() {
  let timer: ReturnType<typeof setTimeout> | undefined,
    tried = -1
  effect(() => {
    const can = canQuery(config.value),
      v = shown.value,
      s = scenario.value,
      n = poke.value,
      look = recheck.value,
      idle = !auto.value?.busy && !driveNote.value && (!!replanned.value || !v?.shuttle || !!(look && !look.busy))
    clearTimeout(timer)
    if (!can) {
      nights++
      night.value = null
      rideHome.value = null
      return
    }
    // 还没定安排的，等末班核对完再查，一样一样来
    const lines = auto.value
    if (!hasLevers(s) && (!lines || lines.busy || lines.of !== checkKey(s))) return
    // 首屏那一套正在照路况试排，让它先查
    const first = ahead.value
    if (
      !hasLevers(s) &&
      first &&
      (!first.r || first.doing) &&
      !first.off &&
      first.of === (easy.value && planKey(easy.value))
    )
      return
    if (!v || !idle || nightKey(v) !== planKey(s) || v.totals.strandedAll < NIGHT_FEW) return
    if (v.shuttle && !replanned.value && look?.of !== nightKey(v)) return
    const had = night.peek()
    if (had?.of === nightKey(v) && had.rev === revOf(v) && (n === tried || !had.rows.some((x) => x.error))) return
    timer = setTimeout(() => {
      if (stuck()) return
      tried = n
      void findNight(NIGHT_TOP, false)
    }, 800)
  })
}
