/** 接驳车的行车时间：方案一律按距离估的时间排，有没有高德都一样；高德只拿来复核。
 *  人点了「按这个路况重排」，才把高德的时间交给推演引擎，随时能回到原来的方案 */
import { batch, computed, effect, signal } from '@preact/signals'
import type { Drive, LngLat, Road } from '../../amap/rest.ts'
import { jamKm } from '../../amap/rest.ts'
import { canQuery } from '../../amap/config.ts'
import { parkingNear, startSay, yardOf } from '../../amap/parking.ts'
import {
  beijing,
  examine,
  holds,
  recheckMore,
  recheckSay,
  reroute,
  roadSay,
  whenSay,
  WORTH,
  type Recheck,
  type Trial,
} from '../../amap/recheck.ts'
import { clock as hm } from '../../engine/network.ts'
import { ask } from '../state/client.ts'
import { amapRest, clockNow, config, dropped, hopeless, link, poke, stuck, why } from './amap.ts'
import { about, busy, driveSource, model, packs, scenario, shown } from '../state/store.ts'
import { driveKey, type Pickup, type Scenario } from '../state/scenario.ts'
import { lessOf, placeText } from '../text/text.ts'
import type { View } from '../state/view.ts'
import type { Detour } from '../../amap/detour.ts'
import { skirt, skirtFor } from './skirt.ts'

/** 接驳车单程时间的前提，凡是用到高德行车时间的地方都要带上 */
export const CAR_NOTE = '高德按小客车算路，大巴会慢一些；限高、限行和停靠要由车队核对'
/** 同一场、同一套对策的记号。行车时间更新、字段先后不同，都不算换了一套 */
export const planKey = (s: Scenario): string =>
  JSON.stringify(
    Object.entries(s)
      .filter(([k, x]) => !['rev', 'name', 'busYuan', 'crewYuan', 'cabBays', 'cabMin'].includes(k) && x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
export const nightKey = (v: View) => planKey(v.scenario)

export interface Look {
  /** 哪一套方案 */ of: string
  busy: boolean
  r?: Recheck
  /** 没查成的原因 */ why?: string
  /** 自动查的次数用完了，等人点 */ held?: boolean
}
/** 眼前这套方案的复核 */
export const recheck = signal<Look | null>(null)
/** 已经按高德的路况重排：是哪一套设定，按几点的路况 */
export const replanned = signal<{
  of: string
  /** 推演引擎按它认行车时间 */ from: string
  /** 从哪起步查的 */ spot: string
  at: number
  /** 同样的路况，原来的方案剩多少人 */ was?: number
} | null>(null)
/** 正在重排的进度；没有就是 null。句末不带句号 */
export const driveNote = signal<string | null>(null)
/** 没重排成的原因 */
export const replanNote = signal<string | null>(null)
/** 去处 → 高德给的路线，查齐了才放出来 */
export const routes = signal<Map<number, LngLat[]>>(new Map())
/** 去处 → 高德说几分钟，和上面的路线一起放出来 */
export const rides = signal<Map<number, number>>(new Map())
/** 去处 → 从头到尾按路况拆开的小段：level 1 畅通，2 缓行，3 拥堵，4 严重拥堵，0 没数据 */
export const roads = signal<Map<number, Road[]>>(new Map())
/** 最堵的一段：在去哪个站的路上，连着几公里。不到 300 米的不说 */
export const jam = computed(() => {
  const all = [...roads.value].map(([stop, x]) => ({ stop, km: jamKm(x) })).sort((a, b) => b.km - a.km)
  return all[0]?.km >= 0.3 ? all[0] : null
})

/** 出发点（场馆，或者选好的上客点）→ 站 → 高德行车。null 是高德说没有路线 */
const drives = new Map<string, Map<number, Drive | null>>()
/** 这么久以内查过的不再查 */
const KEEP = 20 * 60e3
/** 一个页面自动查的路线条数有上限，来回试设定时不把额度耗光 */
const AUTO_MAX = 80
let asked = 0
const known = (from: string) => {
  let m = drives.get(from)
  if (!m) drives.set(from, (m = new Map()))
  return m
}
const stations = () => packs.peek()!.networks.weekend.stations
const stationName = (i: number) => stations()[i].n

// ───────── 从哪起步 ─────────
/** 场馆边上的停车场。搜索类接口的额度少，一个场馆一个页面只问一次 */
const lots = new Map<string, ReturnType<typeof parkingNear>>()
export function lotsOf(venue: string): ReturnType<typeof parkingNear> {
  const had = lots.get(venue)
  if (had) return had
  const v = model.venue(venue),
    x = parkingNear(amapRest()!, [v.lng, v.lat], scenario.peek().pace)
  lots.set(venue, x)
  x.catch(() => lots.delete(venue))
  return x
}
/** 场馆 → 上客点没定时先从哪个停车场起步；null 是边上没有写明地面的 */
const yards = signal<Map<string, Pickup | null>>(new Map())
/** 眼前这一场，上客点没定时先从哪起步。定了，或者还没问过高德，是 undefined */
export const yardNow = computed(() => (scenario.value.pickup ? undefined : yards.value.get(scenario.value.venue)))
/** 这几个场馆的停车场没查成，下次再问 */
const unsure = new Set<string>()
/** 查行车时间之前先弄清从哪起步。停车场没查成也不耽误复核：先从场馆正中间算，照实说 */
async function start(s: Scenario): Promise<void> {
  if (s.pickup || (yards.peek().has(s.venue) && !unsure.has(s.venue))) return
  unsure.delete(s.venue)
  const x = await lotsOf(s.venue).catch((e) => {
    if (hopeless(e)) unsure.add(s.venue)
    return null
  })
  yards.value = new Map(yards.peek()).set(s.venue, x && yardOf(x))
}
const origin = (s: Scenario): { lng: number; lat: number } =>
  s.pickup ?? yards.peek().get(s.venue) ?? model.venue(s.venue)
/** 查过的路按起步的地方记 */
const spotOf = (s: Scenario): string => {
  const { lng, lat } = origin(s)
  return `${lng},${lat}`
}
/** 要绕开散场人流的那几条线，绕开以后的路。起步的地方 → 去处 → 路；重排、画线都先用它 */
const bent = new Map<string, Map<number, Drive>>()
const wayTo = (spot: string, stop: number): Drive | null | undefined =>
  bent.get(spot)?.get(stop) ?? known(spot).get(stop)
/** 上客点没定的方案，说一句先从哪算的；定了是 null */
const startNote = (s: Scenario): string | null =>
  s.pickup || !yards.value.has(s.venue) ? null : startSay(yards.value.get(s.venue)!)
/** 查一条路。查过不久的直接用；fresh 时重新问 */
async function drive(s: Scenario, stop: number, signal?: AbortSignal, fresh = false): Promise<Drive | null> {
  const m = known(spotOf(s)),
    had = m.get(stop)
  if (!fresh && had !== undefined && (!had || Date.now() - had.at < KEEP)) return had
  const v = origin(s),
    x = stations()[stop],
    api = amapRest()
  if (!api) throw new Error('高德的 Key 已经拿掉')
  asked++
  try {
    const d = await api.drive([v.lng, v.lat], [x.x!, x.y!], signal, fresh)
    m.set(stop, d)
    return d
  } catch (e) {
    if (hopeless(e)) throw e
    m.set(stop, null)
    return null
  }
}
/** 复核一套方案，不动眼前的任何数字 */
const look = async (v: View, channel: string, signal?: AbortSignal, fresh = false) => {
  await start(v.scenario)
  return examine({
    s: v.scenario,
    plan: v.shuttle!,
    left: v.totals.strandedAll,
    now: clockNow,
    drive: (stop) => drive(v.scenario, stop, signal, fresh),
    run: (job) => ask(job, channel),
  })
}

/** 复核过的方案。只在内存里，来回切换时不重查 */
/** plain 是绕开散场人流以前的路 */
const kept = new Map<
  string,
  { r: Recheck; drives: Map<number, Drive>; plain?: ReadonlyMap<number, Drive>; at: number }
>()
const put = (id: string) => {
  const x = kept.get(id)!
  batch(() => {
    recheck.value = { of: id, busy: false, r: x.r }
    show(x.drives)
  })
}
const show = (m: Map<number, Drive>) =>
  batch(() => {
    routes.value = new Map([...m].map(([k, d]) => [k, d.path]))
    rides.value = new Map([...m].map(([k, d]) => [k, d.minutes]))
    roads.value = new Map([...m].map(([k, d]) => [k, d.roads]))
  })
const wipe = () => {
  if (routes.peek().size) show(new Map())
}

/** 复核走到第几步：查路况、绕开散场人流、试着重排。三步都完了才下结论，免得刚说都接得上又改口 */
const step = signal<{ of: string; n: 1 | 2 | 3 } | null>(null)
let turn = new AbortController()
/** 路况查齐以后的两步。绕开人流的时间放进去了，单子和图上才写数；试排也完了，标题下面才写结论 */
async function finish(v: View, c: AbortController) {
  const id = nightKey(v)
  step.value = { of: id, n: 2 }
  try {
    await around(v, c)
    if (c.signal.aborted) return
    if (recheck.peek()?.busy || !recheck.peek()?.r) put(id)
    step.value = { of: id, n: 3 }
    await probe(v, c)
  } finally {
    if (!c.signal.aborted) step.value = null
  }
}
async function run(v: View, fresh: boolean) {
  const id = nightKey(v),
    c = new AbortController()
  turn.abort()
  turn = c
  recheck.value = { of: id, busy: true, r: fresh ? recheck.peek()?.r : undefined }
  step.value = { of: id, n: 1 }
  try {
    const out = await look(v, 'walk', c.signal, fresh)
    if (c.signal.aborted || !out) return
    kept.set(id, { ...out, at: Date.now() })
    if (fresh) {
      skirt.value = null
      const had = trials.peek().get(id)
      if (had) before.set(id, had)
      trials.value = new Map([...trials.peek()].filter(([k]) => k !== id))
    }
    void finish(v, c)
  } catch (e) {
    if (c.signal.aborted || dropped(e)) return
    // 没查齐就整个不要：不拿半套高德、半套估算凑一个数
    kept.delete(id)
    batch(() => {
      wipe()
      recheck.value = { of: id, busy: false, why: why(e) }
    })
  }
}
/** 人点了「重新查」 */
export function recheckNow() {
  const v = shown.peek()
  if (v?.shuttle && amapRest() && !replanned.peek()) void run(v, true)
}

/** 触发重算：对象换新，内容不变 */
const again = () => {
  scenario.value = { ...scenario.peek(), rev: (scenario.peek().rev ?? 0) + 1 }
}
/** 在一边按高德的路况试排：去处换到没查过的站就接着查，查齐了才算数。不动眼前的方案；作废了是 null */
async function settle(s: Scenario, first: number[], gone: () => boolean, signal?: AbortSignal, channel = 'try') {
  await start(s)
  const spot = spotOf(s),
    m = new Map([...known(spot).keys()].map((k) => [k, wayTo(spot, k) ?? null] as const)),
    x = await reroute({
      s,
      model,
      first,
      known: m,
      drive: async (stop) => {
        await drive(s, stop, signal)
        m.set(stop, wayTo(spot, stop) ?? null)
      },
      run: (job) => ask<Trial | null>(job, channel),
      gone,
    })
  if (!x) return null
  const at = Math.min(...x.stops.flatMap((y) => m.get(y)?.at ?? []))
  return { ...x, spot, at: Number.isFinite(at) ? beijing(at) : clockNow() }
}

/** 试排过的方案。只在内存里 */
const trials = signal<Map<string, Trial>>(new Map())
/** 点「重新查」之前那一次试排，拿来看两次说的是不是同一回事 */
const before = new Map<string, Trial>()
/** 复核完接着在后台试排一次，只为告诉人重排值不值得，不采用 */
async function probe(v: View, c: AbortController) {
  const id = nightKey(v),
    off = () => c.signal.aborted
  if (trials.peek().has(id) || asked >= AUTO_MAX) return
  try {
    const x = await settle(
      v.scenario,
      v.shuttle!.stops.map((y) => y.stop),
      off,
      c.signal,
    )
    if (x && !off()) keepTrial(id, x)
  } catch {
    // 试不成就不说，「按这个路况重排」照样能点
  }
}
/** 再请高德绕开散场人流算一遍，绕开以后的时间就是复核用的时间：首屏、单子、发车表都照它说。没查成就还用平时的路 */
async function around(v: View, c: AbortController) {
  const id = nightKey(v),
    x = kept.get(id)
  if (!x || c.signal.aborted || asked >= AUTO_MAX) return
  asked += x.drives.size
  const { lng, lat } = origin(v.scenario)
  await skirtFor(v, id, [lng, lat], x.plain ?? x.drives, c.signal).catch(() => {})
  const k = skirt.peek()
  if (c.signal.aborted || k?.of !== id || !k.r) return
  const round = k.cross.flatMap((y) => (y.now ? [[y.stop, y.now] as const] : [])),
    spot = spotOf(v.scenario)
  bent.set(spot, new Map([...(bent.get(spot) ?? []), ...round]))
  kept.set(id, { r: k.r, drives: new Map([...x.drives, ...round]), plain: x.plain ?? x.drives, at: x.at })
  if (recheck.peek()?.of === id) put(id)
}
/** 问答里用：这套方案哪几条线要穿过人流。首屏已经查过同一套的，直接用 */
export async function detourFor(s: Scenario): Promise<Detour[] | null> {
  const id = planKey(s)
  if (skirt.peek()?.of === id) return skirt.peek()!.cross
  if (!amapRest() || !(s.buses > 0)) return null
  const v = await ask<View | null>({ kind: 'solve', scenario: s }, 'detour')
  if (!v?.shuttle) return null
  if (!kept.get(id)) {
    const out = await look(v, 'walk-ask')
    if (!out) return null
    kept.set(id, { ...out, at: Date.now() })
  }
  await around(v, new AbortController())
  return skirt.peek()?.of === id ? skirt.peek()!.cross : null
}
export interface Gain {
  was: number
  left: number
  /** 路上再慢一半，原来的方案和重排的各剩多少人 */
  slow: [number, number]
  drop: string[]
  add: string[]
}
const keepTrial = (id: string, { stops, left, slow }: Trial) => {
  trials.value = new Map(trials.peek()).set(id, { stops, left, slow })
}
/** 试排的那一套比原来的好多少；少不了几个，或者路上再慢一半就不如原来的，是 null：不劝人跟着一时的路况改去处 */
const gainOf = (v: View, r: Recheck, x: Trial): Gain | null => {
  if (!holds(r, x)) return null
  const old = v.shuttle!.stops.map((y) => y.stop),
    names = (xs: number[]) => xs.map((y) => placeText(stationName(y)))
  return {
    was: r.left,
    left: x.left,
    slow: [r.slow.left, x.slow],
    drop: names(old.filter((y) => !x.stops.includes(y))),
    add: names(x.stops.filter((y) => !old.includes(y))),
  }
}
/** 路上再慢一半还站不站得住 */
export const firm = (up: Gain): string => `路上再慢一半，仍比原来的少约 ${lessOf(up.slow[0], up.slow[1])} 人`
/** 按高德的路况重排能少多少人；没试完、少不了几个，是 null */
export const better = computed((): Gain | null => {
  const v = shown.value,
    r = looked.value?.r,
    x = v && trials.value.get(nightKey(v))
  return !r || !x || !v.shuttle || replanned.value || swung(nightKey(v)) ? null : gainOf(v, r, x)
})
/** 隔一会儿再查，两次要换的去处不一样 */
const swung = (id: string): boolean => {
  const [a, b] = [before.get(id), trials.value.get(id)]
  return !!a && !!b && (a.stops.length !== b.stops.length || a.stops.some((x) => !b.stops.includes(x)))
}
/** 试排完了，结论是不改去处。没试完是 null */
export const stay = computed((): string | null => {
  const v = shown.value,
    r = looked.value?.r,
    x = v?.shuttle && trials.value.get(nightKey(v))
  if (!r || !x || replanned.value || better.value) return null
  if (swung(nightKey(v!))) return '两次查，要换的去处不一样，先不改'
  if (r.left - x.left < WORTH) return '换去处也少不了几个人，先不改'
  return '换去处只在这一刻管用，路上再慢一半就不如原来的，先不改'
})

/** 还没采用的那一套（首屏说的「早几分钟、派几辆车」）：接了高德就先在后台复核、试排一遍，首屏直接说结论。
 *  查到的路线和试排都留着，采用以后不用重查 */
export const ahead = signal<{
  of: string
  plan: Scenario
  r?: Recheck
  up?: Gain | null
  /** 照原来的去处查完了，换去处还在试 */ doing?: true
  /** 查过了但没查成，别的不用再等它 */ off?: true
} | null>(null)
export async function foresee(plan: Scenario): Promise<void> {
  const id = planKey(plan)
  if (ahead.peek()?.of === id || !amapRest() || asked >= AUTO_MAX / 2) return
  ahead.value = { of: id, plan }
  const gone = () => ahead.peek()?.of !== id
  try {
    const v = await ask<View | null>({ kind: 'solve', scenario: plan }, 'ahead')
    if (!v?.shuttle || gone()) return
    const had = kept.get(id),
      out = had && Date.now() - had.at < KEEP ? had : await look(v, 'ahead')
    if (!out || gone()) return
    kept.set(id, { ...out, at: Date.now() })
    // 哪几条线要从散场人流里穿过去，绕开再算；后面试换去处也照绕开的时间
    await around(v, new AbortController())
    if (gone()) return
    const { r } = kept.get(id) ?? out
    // 先把照原去处剩多少人说出来，换去处要再查几条路
    ahead.value = { of: id, plan, r, doing: true }
    const x = await settle(
      plan,
      v.shuttle.stops.map((y) => y.stop),
      gone,
      undefined,
      'ahead',
    )
    if (x) keepTrial(id, x)
    if (!gone()) ahead.value = { of: id, plan, r, up: x && gainOf(v, r, x) }
  } catch {
    // 没查成就不说这一句，采用以后照常复核
  } finally {
    const now = ahead.peek()
    if (now?.of === id && now.r && now.doing) ahead.value = { of: id, plan, r: now.r }
    if (now?.of === id && !now.r) ahead.value = { of: id, plan, off: true }
  }
}

/** 「按这个路况重排」：试排查齐了，一次交给推演引擎 */
export async function replan(): Promise<void> {
  const v = shown.peek()
  if (!v?.shuttle || !amapRest() || driveNote.peek()) return
  const s = v.scenario,
    id = nightKey(v),
    from = driveKey(s)
  driveNote.value = '正在按高德的路况重排'
  replanNote.value = null
  try {
    const x = await settle(
      s,
      v.shuttle.stops.map((y) => y.stop),
      () => planKey(scenario.peek()) !== id,
    )
    if (!x) return
    void ask({ kind: 'drive', venue: from, minutes: x.minutes })
    model.liveDrive.set(from, new Map(x.minutes))
    batch(() => {
      replanned.value = { of: id, from, spot: x.spot, at: x.at, was: kept.get(id)?.r.left }
      driveSource.value = 'amap'
      again()
    })
  } catch (e) {
    replanNote.value = `没重排成：${why(e)}。方案和数字都没变`
  } finally {
    driveNote.value = null
  }
}
/** 「回到原来的方案」：行车时间改回按距离估 */
export function backToPlan() {
  const x = replanned.peek()
  if (!x) return
  void ask({ kind: 'drive', venue: x.from, minutes: [] })
  model.liveDrive.delete(x.from)
  batch(() => {
    replanned.value = null
    driveSource.value = 'estimate'
    again()
  })
}

export function watchDrives() {
  // 设定一改，按路况重排的那套就不作数了，回到按距离估的时间
  effect(() => {
    const id = planKey(scenario.value),
      can = canQuery(config.value),
      x = replanned.peek()
    replanNote.value = null
    if (x && (x.of !== id || !can)) backToPlan()
  })
  let timer: ReturnType<typeof setTimeout> | undefined,
    seen = ''
  effect(() => {
    const can = canQuery(config.value),
      v = shown.value,
      n = poke.value,
      re = replanned.value
    clearTimeout(timer)
    // 车撤了或者 Key 拿掉了：正在查的作废，提示也收起来
    if (!can || !v?.shuttle) {
      turn.abort()
      seen = ''
      batch(() => {
        recheck.value = null
        wipe()
      })
      return
    }
    const id = nightKey(v)
    if (re) {
      turn.abort()
      seen = ''
      recheck.value = null
      // 正在重算时眼前还是旧方案，等新的来了再画
      if (driveSource.peek() === 'amap') {
        const m = (stop: number) => wayTo(re.spot, stop)
        show(new Map(v.shuttle.stops.flatMap((x) => (m(x.stop) ? [[x.stop, m(x.stop)!] as const] : []))))
      }
      return
    }
    if (seen === `${n}|${id}`) return
    seen = `${n}|${id}`
    turn.abort()
    const had = kept.get(id)
    if (had && Date.now() - had.at < KEEP) {
      put(id)
      turn = new AbortController()
      const c = turn
      return void finish(v, c)
    }
    if (stuck()) {
      batch(() => {
        wipe()
        recheck.value = { of: id, busy: false, why: link.peek().why }
      })
      return
    }
    batch(() => {
      wipe()
      recheck.value = { of: id, busy: true }
    })
    // 拖着改设定的时候不查，停手一会儿再查
    timer = setTimeout(() => {
      if (stuck()) recheck.value = { of: id, busy: false, why: link.peek().why }
      else if (asked < AUTO_MAX) void run(v, false)
      else recheck.value = { of: id, busy: false, held: true }
    }, 800)
  })
}

// ───────── 给人看的话：全站只用这几句 ─────────
/** 眼前这套方案的复核；换了设定还没查到新的，就是 null */
export const looked = computed(() => {
  const v = shown.value,
    x = recheck.value
  return x && v && x.of === nightKey(v) ? x : null
})
/** 复核的结论和后面几句 */
export const lookedSay = computed((): { head: string; when: string; more: string[]; start: string | null } | null => {
  const r = looked.value?.r
  return r
    ? {
        head: recheckSay(r),
        when: whenSay(r),
        more: recheckMore(r, stationName),
        start: startNote(shown.value!.scenario),
      }
    : null
})
/** 标题下面那一行：正在复核；复核完，几班接不上、约剩多少人；重排完，约剩多少人 */
export interface Check {
  on: 'busy' | 'late' | 'fine' | 'done'
  /** 一句话分三截，中间一截标红 */ say: [string, string, string]
  /** 按几点的路况 */ at?: number
  /** 重排以前、同样的路况剩多少人 */ was?: number
}
export const checkNow = computed((): Check | null => {
  const re = replanned.value
  if (re)
    return {
      on: 'done',
      at: re.at,
      was: re.was,
      say: [
        busy.value || !shown.value
          ? '正在按高德的路况重排'
          : `高德此刻路况：重排后约剩 ${about(shown.value.totals.strandedAll)} 人`,
        '',
        '',
      ],
    }
  const x = looked.value,
    n = x && step.value?.of === x.of ? step.value.n : 0
  if (n && (x!.busy || x!.r) && shown.value?.shuttle)
    return {
      on: 'busy',
      say: [
        `正在请高德核对 ${shown.value.shuttle.stops.reduce((a, y) => a + y.runs, 0)} 班接驳车：${['查此刻路况', '绕开散场人流', '试着重排'][n - 1]}（${n}/3）`,
        '',
        '',
      ],
    }
  if (x?.r) return { on: x.r.late ? 'late' : 'fine', at: x.r.at, say: roadSay(x.r) }
  return x?.busy ? { on: 'busy', say: ['正在请高德按此刻的路况复核接驳车', '', ''] } : null
})
/** 重排以后：按几点的路况，哪几个去处高德没给、哪几个没查 */
const replanSay = (at: number, spot: string, stops: number[]): string => {
  const m = known(spot),
    say = (xs: number[]) => xs.map((x) => placeText(stationName(x))).join('、'),
    none = stops.filter((x) => m.get(x) === null),
    yet = stops.filter((x) => !m.has(x))
  return `这套方案是按高德 ${hm(at)} 的路况重排的，不是散场时的路况${none.length ? `。高德没给去${say(none)}的路线，仍按我们估的` : ''}${yet.length ? `。去${say(yet)}的还没查，按查过的几条折算` : ''}`
}
/** 接驳车单程时间从哪来，一句话，句末不带句号。清单、协调会单、问答都用它 */
export function driveSay(s: Scenario, stops: number[]): string {
  const re = replanned.value
  if (re && re.of === planKey(s))
    return [replanSay(re.at, re.spot, stops), startNote(s), CAR_NOTE].filter(Boolean).join('。')
  const x = recheck.value?.of === planKey(s) ? recheck.value : null,
    est = '单程时间按距离估，不是实时路况'
  if (!canQuery(config.value)) return est
  if (x?.r) {
    const when = whenSay(x.r).replace(/。$/, '')
    return ['单程时间按距离估', recheckSay(x.r), when, startNote(s), CAR_NOTE].filter(Boolean).join('。')
  }
  if (x?.busy && link.value.on !== 'bad') return `${est}。正在请高德按此刻的路况复核`
  return x?.why ? `${est}。高德这次没查成，没有复核` : est
}
/** 「配方案」之前：方案一律按距离估的时间配。按路况重排过的，先改回来 */
export async function drivesFor(_s: Scenario): Promise<boolean> {
  backToPlan()
  return false
}
/** 问答用：把要推演的这套方案复核一遍，返回一句给人看的说明。不动方案，也不动数字 */
/** 问答里说的那一段：结论、哪几班、最堵哪一段、再慢一半 */
export async function refineFor(s: Scenario, full = false): Promise<string | null> {
  if (!packs.peek()) return null
  const id = planKey(s),
    re = replanned.peek()
  if (re?.of !== id) backToPlan()
  if (!amapRest()) return null
  if (!(s.buses > 0)) return '单程时间按距离估算，不是实时路况。'
  try {
    const v = await ask<View | null>({ kind: 'solve', scenario: s }, 'refine')
    if (!v?.shuttle) return null
    if (re?.of === id)
      return `${replanSay(
        re.at,
        re.spot,
        v.shuttle.stops.map((x) => x.stop),
      )}。`
    let x = kept.get(id)
    if (!x || Date.now() - x.at >= KEEP) {
      const out = await look(v, 'walk-ask')
      if (!out) return null
      kept.set(id, (x = { ...out, at: Date.now() }))
    }
    const from = startNote(s)
    // 首屏已经在一边试排过这同一套，就把试排的结果也说出来，和首屏是同一个数
    const up = planKey(scenario.peek()) === id ? better.peek() : null
    return `${recheckSay(x.r)}。${full ? recheckMore(x.r, stationName).join('') : ''}${
      up
        ? `按这个路况重排，同样 ${s.buses} 辆车能从约 ${about(up.was)} 人降到约 ${about(up.left)} 人，${firm(up)}${up.add.length ? `，${up.drop.length ? `去处由${up.drop.join('、')}换成` : '加去'}${up.add.join('、')}` : ''}；要用，点首屏的「按路况重排」。`
        : ''
    }${whenSay(x.r)}${from ? `${from}。` : ''}`
  } catch (e) {
    return `${why(e)}，这次没有复核。单程时间按距离估算。`
  }
}
