/** 真站口和走过去的路程。高德的周边搜索给出各站有编号的口，步行规划从检票口量到口：走得最近的是主口，第二近的分流。
 *  打开近景或协调会单时找一次站口，一个场馆一页只找一次；把每处检票口都量一遍，要人点。全部只在内存里 */
import { computed, effect, signal } from '@preact/signals'
import { canQuery } from '../../amap/config.ts'
import { EXIT_REACH, EXIT_TYPE, exitsBy, nearTwo, ticketGates, type Exit } from '../../amap/exits.ts'
import { AmapDown, fixOf, type AmapRest, type LngLat } from '../../amap/rest.ts'
import { distKm } from '../../engine/plans.ts'
import { amapRest, clockNow, config, dropped, hopeless, poke, stuck, viaOf, why } from './amap.ts'
import { doors, type Door } from './doors.ts'
import { near, open, small } from '../state/layout.ts'
import { hallOf, M, rim, walled } from '../map/gate.ts'
import { unworld, world } from '../map/geo.ts'
import { fairWalk } from '../state/spot.ts'
import { model, packs, scenario, set, tab } from '../state/store.ts'

/** 高德标了检票口的场馆，搜什么词。别的场馆没有标 */
const TICKET: Record<string, string> = { birdnest: '鸟巢 检票口' }
/** 从哪量起 */
export type Start = '检票口' | '外墙' | '场馆正中'
interface Place {
  gates: LngLat[]
  /** 站名 → 有编号的口 */ exits: Map<string, Exit[]>
}
/** 一条走法。没有口的站，量到站中心 */
interface Leg {
  exit: Exit | null
  meters: number
  path: LngLat[]
}
interface Found {
  at: number
  from: Start
  of: Record<string, Door>
  /** 站名 → 走到主口几米 */ far: Record<string, number>
  /** 画在近景里：从场馆走到主口 */ ways: { station: string; path: LngLat[] }[]
}

const km = (a: LngLat, b: LngLat): number => distKm(a[0], a[1], b[0], b[1])
export const middle = (venue: string): LngLat => {
  const v = model.venue(venue)
  return [v.lng, v.lat]
}
/** 场馆周边算得到的几个站，在哪 */
export const stopsOf = (venue: string): { name: string; at: LngLat }[] =>
  model.venue(venue).access.flatMap((a) => {
    const s = packs.peek()!.networks.weekend.stations.find((x) => x.n === a.station)
    return s?.x == null ? [] : [{ name: a.station, at: [s.x, s.y!] as LngLat }]
  })
/** 外墙上朝着这个站最近的一点 */
export function wallNear(venue: string, to: LngLat): LngLat {
  const o = world(...middle(venue)),
    t = world(...to),
    h = hallOf(venue)
  let best = o,
    far = Infinity
  for (let i = 0; i < 360; i++) {
    const a = (i * Math.PI) / 180,
      r = rim(h, a) * M,
      x = o[0] + r * Math.cos(a),
      y = o[1] + r * Math.sin(a),
      d = Math.hypot(x - t[0], y - t[1])
    if (d < far) {
      far = d
      best = [x, y]
    }
  }
  return unworld(...best)
}
/** 从哪几处走到这个站：检票口；高德没标的，外墙上最近的一点；自动估的场馆没有外墙，就从正中 */
const startsOf = (venue: string, p: Place, to: LngLat): LngLat[] =>
  p.gates.length ? p.gates : [walled(venue) ? wallNear(venue, to) : middle(venue)]
const startName = (venue: string, p: Place): Start => (p.gates.length ? '检票口' : walled(venue) ? '外墙' : '场馆正中')

const places = new Map<string, Promise<Place>>()
/** 周边搜索一次；鸟巢再搜一次检票口。没查成的不记，下次再问 */
function placeOf(venue: string, api: AmapRest): Promise<Place> {
  const had = places.get(venue)
  if (had) return had
  const at = middle(venue),
    go = async (): Promise<Place> => {
      const exits = exitsBy(await api.around(at, EXIT_TYPE, EXIT_REACH), stopsOf(venue)),
        list = TICKET[venue] && exits.size ? await api.search(TICKET[venue]) : []
      return { gates: ticketGates(list, at), exits }
    },
    p = go()
  places.set(venue, p)
  p.catch(() => places.delete(venue))
  return p
}
/** 从一处走到一个站：直线最近的两个口各问一次，走得近的排前面 */
async function legs(
  api: AmapRest,
  from: LngLat,
  exits: Exit[],
  stop: LngLat,
  off: AbortSignal,
  tick?: () => void,
): Promise<Leg[]> {
  const out: Leg[] = []
  for (const exit of exits.length ? nearTwo(from, exits) : [null]) {
    const w = await api.walk(from, exit?.at ?? stop, off).catch((e) => {
      if (dropped(e) || hopeless(e)) throw e
      return null
    })
    tick?.()
    if (w) out.push({ exit, meters: w.meters, path: w.path })
  }
  return out.sort((a, b) => a.meters - b.meters)
}
/** 画在近景里的一条：人从看台出来，经过检票口，走到这个口跟前。高德的走法停在路边，最后几步补上 */
const drawn = (venue: string, x: Leg): LngLat[] => [middle(venue), ...x.path, ...(x.exit ? [x.exit.at] : [])]
const doorOf = (names: string[]): Door | null => (names[0] ? { main: names[0], next: names[1] } : null)

// ───────── 找站口 ─────────
/** 现在是哪个场馆。拖着改时刻、改人数时它不变，跟着它的就不用重来 */
const here = computed(() => scenario.value.venue)
/** 场馆 → 找到的站口。来回换场馆不用重找 */
const found = signal<Map<string, Found>>(new Map())
const keep = (venue: string, x: Omit<Found, 'at'>) => {
  found.value = new Map(found.peek()).set(venue, { ...x, at: clockNow() })
}
/** 正在找，或者没找成，写一句。找到了是 null */
export const doorNote = signal<{ venue: string; text: string; busy: boolean } | null>(null)
/** 找到的站口按哪个场馆、几点查的；还没找、没有编号的口，是 null */
export const doorList = computed(() => {
  const x = found.value.get(here.value)
  return x && Object.keys(x.of).length ? x : null
})
/** 换了场馆，前一个还在排队的请求就不用发了 */
let scene = new AbortController()
/** 为什么没查成，怎么办。没连上的，原因里已经写了检查网络 */
const reason = (e: unknown): string =>
  [why(e), e instanceof AmapDown ? '' : fixOf(e, viaOf(config.peek()))].filter(Boolean).join('，')

const finding = new Map<string, Promise<void>>()
/** 找这个场馆的站口：每站从最近的一处检票口，走到直线最近的两个口，走得近的是主口 */
export function findDoors(): Promise<void> {
  const venue = scenario.peek().venue,
    api = amapRest(),
    had = finding.get(venue)
  if (!api || found.peek().has(venue)) return Promise.resolve()
  if (had) return had
  const go = async () => {
    const off = scene.signal
    doorNote.value = { venue, text: '正在请高德找附近的站口', busy: true }
    try {
      const p = await placeOf(venue, api),
        of: Found['of'] = {},
        far: Found['far'] = {},
        ways: Found['ways'] = []
      for (const s of stopsOf(venue)) {
        const exits = p.exits.get(s.name)
        if (!exits) continue
        const [from] = [...startsOf(venue, p, s.at)].sort((a, b) => km(a, s.at) - km(b, s.at)),
          ls = await legs(api, from, exits, s.at, off),
          // 两条都规划不出来，就按直线近的写
          d = doorOf(ls.length ? ls.map((x) => x.exit!.name) : nearTwo(from, exits).map((x) => x.name))
        if (d) of[s.name] = d
        if (ls[0]) far[s.name] = ls[0].meters
        if (ls[0]) ways.push({ station: s.name, path: drawn(venue, ls[0]) })
      }
      if (!found.peek().has(venue)) keep(venue, { from: startName(venue, p), of, far, ways })
      doorNote.value = Object.keys(of).length ? null : { venue, text: '高德在附近没有标有编号的站口', busy: false }
    } catch (e) {
      doorNote.value = dropped(e) ? null : { venue, text: `站口没查成：${reason(e)}`, busy: false }
    }
    finding.delete(venue)
  }
  const p = go()
  finding.set(venue, p)
  return p
}

// ───────── 走到车站有多远 ─────────
/** 正在量，或者没量成，写一句 */
export const walkNote = signal<string | null>(null)
export interface Walked {
  /** 走到各站几米：每处起点各走最近的口，再取平均 */ meters: Record<string, number>
  from: Start
  /** 从几处量的 */ starts: number
  /** 量到的是站口，还是没有编号的口、只好量到站中心的 */ centre: string[]
  at: number
}
/** 场馆 → 高德步行规划给的路程。只在内存里，量了先摆出来看，由人决定用不用 */
export const walked = signal<Map<string, Walked>>(new Map())
/** 场馆走到各站的走法，画在地图上 */
export const walkPaths = computed(() => found.value.get(here.value)?.ways ?? [])
/** 高德量得的路程里，哪几个站值得换 */
export const walkSwap = (venue: string, m: Record<string, number>): Record<string, number> =>
  Object.fromEntries(
    model.venue(venue).access.flatMap((a) => (fairWalk(a, m[a.station]) ? [[a.station, m[a.station]]] : [])),
  )
/** 人点了才量：每处检票口到每个站，直线最近的两个口各走一次，取短的，再取平均。边量边报进度 */
export async function measureWalks(): Promise<void> {
  const venue = scenario.peek().venue,
    api = amapRest(),
    off = scene.signal,
    say = (t: string | null) => {
      if (scenario.peek().venue === venue) walkNote.value = t
    }
  if (!api || walked.peek().has(venue) || walkNote.peek()?.startsWith('正在')) return
  say('正在请高德找检票口和站口')
  try {
    const p = await placeOf(venue, api),
      stops = stopsOf(venue).map((s) => ({ ...s, exits: p.exits.get(s.name) ?? [], from: startsOf(venue, p, s.at) })),
      all = stops.reduce((n, s) => n + s.from.length * Math.min(2, s.exits.length || 1), 0),
      meters: Record<string, number> = {},
      of: Found['of'] = {},
      far: Found['far'] = {},
      ways: Found['ways'] = []
    let n = 0
    const tick = () => say(`正在向高德量步行路程，${++n} / ${all}`)
    say(`正在向高德量步行路程，0 / ${all}`)
    for (const s of stops) {
      const runs: Leg[][] = []
      for (const from of s.from) {
        const ls = await legs(api, from, s.exits, s.at, off, tick)
        if (ls.length) runs.push(ls)
      }
      if (!runs.length) continue
      meters[s.name] = Math.round(runs.reduce((a, ls) => a + ls[0].meters, 0) / runs.length)
      // 每个口从各处走过去平均多远，平均最近的当主口。画最短的那一条
      const by = new Map<string, number[]>()
      for (const ls of runs)
        for (const l of ls) if (l.exit) by.set(l.exit.name, [...(by.get(l.exit.name) ?? []), l.meters])
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length,
        rank = [...by].sort((a, b) => b[1].length - a[1].length || mean(a[1]) - mean(b[1])).map(([name]) => name),
        d = doorOf(rank)
      if (d) of[s.name] = d
      const best = runs
        .flat()
        .filter((l) => l.exit?.name === rank[0])
        .sort((a, b) => a.meters - b.meters)[0]
      if (best) far[s.name] = best.meters
      if (best) ways.push({ station: s.name, path: drawn(venue, best) })
    }
    // 每处都量过的，比只量一处的准。口没变就不动，近景不用重画
    if (JSON.stringify(found.peek().get(venue)?.of) !== JSON.stringify(of))
      keep(venue, { from: startName(venue, p), of, far, ways })
    walked.value = new Map(walked.peek()).set(venue, {
      meters,
      from: startName(venue, p),
      starts: p.gates.length || 1,
      centre: stops.filter((s) => !s.exits.length && meters[s.name]).map((s) => s.name),
      at: clockNow(),
    })
    say(Object.keys(meters).length ? null : '高德规划不出走过去的路，仍按估计')
  } catch (e) {
    say(dropped(e) ? null : `没量成：${reason(e)}。仍按估计`)
  }
}
/** 人点了才换：没公布路程的站，换成高德量得的 */
export function useWalks() {
  const venue = scenario.peek().venue,
    x = walked.peek().get(venue),
    walks = x && walkSwap(venue, x.meters)
  if (walks && Object.keys(walks).length) set({ walks })
}

// ───────── 什么时候找 ─────────
/** 落到近景，或者打开协调会单，就去找站口。没找成的，关掉再打开、换了 Key、网络恢复了，再找一次 */
export function watchDoors() {
  let was = '',
    tried = ''
  effect(() => {
    const v = here.value
    if (was && v !== was) {
      scene.abort()
      scene = new AbortController()
      walkNote.value = null
    }
    was = v
  })
  effect(() => {
    const want = near.value || (tab.value === 'sheet' && (open.value || small.value)),
      c = config.value,
      id = [here.value, JSON.stringify(c), poke.value].join('|')
    if (!want || !canQuery(c)) tried = ''
    else if (tried !== id && !stuck()) {
      tried = id
      void findDoors()
    }
  })
  effect(() => {
    const x = doorList.value
    doors.value = x ? { venue: here.value, at: x.at, of: x.of } : null
  })
}
