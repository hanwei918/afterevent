/** 末班核对：拿高德给出的各段末班倒推最晚几点进站，和我们逐班算的放在一起 */
import type { AmapRest, LngLat, Notice, Transit } from './rest.ts'
import { bareOf, type Model, type Scenario } from '../app/state/scenario.ts'

export interface Verified {
  /** 两边比的是同一个站：场馆周边的哪一站进站；高德走的是别的站时是 null，改比走出场馆 */
  via: string | null
  /** 最晚几点进到站台（via 是 null 时为最晚走出场馆）；比 floor 还早时是 -1 */
  ours: number
  amap: number | null
  plan: Transit | null
  /** 打车约多少元；0 是高德没给 */
  taxi: number
  note?: string
  /** 只往前查到这个时刻。ours 是 -1 时，意思是「早于它」 */
  floor: number
  /** 高德建议从哪个口进站，例如「B1口」；没给是空 */
  gate: string
  /** 高德附带的甩站、停运、突发提示 */
  notices: Notice[]
  /** 照高德的末班，最晚几点走出场馆 */
  exit: number | null
  /** 有官方延时公告时，按公告算的同一个时刻。高德多半没收录公告，所以两边先按平时的时刻表比 */
  told: number | null
  /** 这一晚有公告延时，高德也给了提示，例如「五棵松站：双向延时至凌晨1:00」：原话。末班那一格它仍写平常的 */
  heard?: string
  /** 高德给的这一段末班，比我们同一站同方向的晚得多：可能是只开到半路的区间车，可能是周末真有更晚的一班，也可能是高德的数自己对不上 */
  odd?: { line: string; station: string; amap: number; ours: number }[]
}
/** 晚这么多分钟以上就要点名 */
const ODD = 10
/** 高德要先走很远去别的站进站：比我们多走这么多分钟以上，比的就不是末班了 */
const FAR_WALK = 15

/** 一直坐轨道、下车后走得到的才拿来比：公交和夜班车是另一回事 */
export const railOnly = (t: Transit): boolean => t.legs.length > 0 && t.legs.every((l) => l.metro) && t.walkAfter <= 15

/** 由一条高德方案推最晚时刻：每一段都要赶在上车站的末班之前到。fromDoor 为真时从出发点算起，否则从走到第一个站台算起 */
export function latest(t: Transit, fromDoor: boolean, slack = 0): number | null {
  let lead = 0,
    best = Infinity
  for (const [i, l] of t.legs.entries()) {
    if (fromDoor || i > 0) lead += l.walkBefore
    if (l.lastAt == null) return null
    best = Math.min(best, l.lastAt - lead)
    lead += l.ride + slack
  }
  return Number.isFinite(best) ? Math.floor(best) : null
}
const bare = (s: string) => s.replace(/\(.*?\)|（.*?）/g, '').replace(/(地铁)?站$/, '')

/** 我们的时刻表里，这条线从这一站往那个方向的末班；认不出来是 null */
export function ourLast(
  model: Model,
  s: Scenario,
  leg: { line: string; from: string; to: string; ride: number },
): number | null {
  const net = model.network(s),
    P = net.pack,
    short = shortLine(leg.line),
    num = /\d+号线/.exec(short)?.[0]
  const line = P.lines.findIndex((l) => (num ? l.n === num : short.includes(l.n))),
    from = new Set<number>(),
    to = new Set<number>()
  P.stations.forEach((x, i) => {
    if (bare(x.n) === bare(leg.from)) from.add(i)
    if (bare(x.n) === bare(leg.to)) to.add(i)
  })
  let last = -1
  if (line >= 0)
    for (const t of net.trips)
      if (t.line === line && !t.empty) {
        // 环线一趟车跑好几圈，同一个站会出现几次，每一次都要看；绕远路的那个方向不算
        t.stops.forEach((x, k) => {
          if (!from.has(x)) return
          const j = t.stops.findIndex((y, i) => i > k && to.has(y))
          if (j > 0 && t.arr[j] - t.dep[k] <= leg.ride + 15) last = Math.max(last, t.dep[k])
        })
      }
  return last < 0 ? null : last
}
/** 高德核过、但时刻没改的，也说一句查到了什么。off 是高德减我们几分钟，没法比是 null */
export const heldSay = (off: number | null): string =>
  off == null
    ? '请高德核过，它没给全程坐地铁的走法，这一处没法对照。'
    : off > 0
      ? `请高德核过，它的末班比我们晚 ${off} 分钟，仍按早的说。`
      : '请高德核过，它的末班和我们算的一样。'
/** 点名说清：哪条线、差多少、信哪边 */
export const oddSay = (x: Pick<Verified, 'odd'>): string =>
  (x.odd ?? [])
    .map(
      (o) =>
        `高德给的${o.line}${o.station}站末班，比时刻表里开得到目的地的最后一班晚 ${o.amap - o.ours} 分钟，可能是只开到半路的车，也可能它那边有更晚的一班，还没查清。这里按早的算，开演前向车站核实。`,
    )
    .join('')

export async function verify(
  rest: AmapRest,
  model: Model,
  s0: Scenario,
  dest: number,
  from: number,
  date: string,
  signal?: AbortSignal,
): Promise<Verified> {
  // 只比平时的时刻表：我们自己加的延时、空车和接驳车，高德不会知道
  const s: Scenario = { ...bareOf(s0), notice: undefined }
  const v = model.venue(s.venue),
    st = model.packs.networks[s.service].stations[dest],
    gates = model.gates(s),
    floor = s.end - 90
  const exit = model.strictLast(s, dest, from)
  // 在我们算的最晚时刻前一点去问，方案才和那时的走法接近
  // 取整到 5 分钟：设定差一两分钟时，问的是同一个问题，不重复花额度
  const at = Math.floor(Math.max(s.end - 60, Math.min((exit < 0 ? s.end : exit) - 5, 24 * 60 + 30)) / 5) * 5
  const get = (strategy = 0) =>
    rest.transit([v.lng, v.lat] as LngLat, [st.x!, st.y!], { date, at, night: true, strategy }, signal)
  let r = await get()
  // 没给全程坐轨道的走法：换成「最少换乘」再问一次
  if (!r.plans.some(railOnly)) {
    const x = await get(2)
    r = { ...r, plans: [...r.plans, ...x.plans], taxiYuan: r.taxiYuan || x.taxiYuan }
  }
  let out: Verified = {
    via: null,
    ours: exit,
    amap: null,
    plan: null,
    taxi: r.taxiYuan,
    floor,
    gate: '',
    notices: [],
    exit: null,
    told: null,
  }
  const walks = new Map(model.access(s).map((x) => [x.station, x.walk])),
    walkTo = (name: string) => walks.get(model.stationId(s.service, name)) ?? 0
  const mine = Math.min(...walks.values()),
    shut = new Set<string>(),
    far: { station: string; walk: number }[] = []
  for (const p of r.plans.filter(railOnly)) {
    const first = bare(p.legs[0].from)
    // 按封站算的时候，高德仍可能叫人从那里进
    if (s.closed?.includes(first)) {
      shut.add(first)
      continue
    }
    const via = gates.find((a) => bare(a.station) === first)?.station ?? null
    const t = latest(p, via == null)
    if (t == null) continue
    if (via == null && p.legs[0].walkBefore > mine + FAR_WALK) {
      far.push({ station: first, walk: Math.round(p.legs[0].walkBefore) })
      continue
    }
    // 先要能同站比的，再要能更晚走出场馆的：进站晚的那个站可能要多走十几分钟
    const leave = via == null ? t : t - walkTo(via)
    const better =
      !out.plan || (via != null && out.via == null) || ((via != null) === (out.via != null) && leave > out.exit!)
    if (better) out = { ...out, via, amap: t, exit: leave, plan: p, gate: p.legs[0].entrance }
  }
  out.notices = (out.plan ? [out.plan] : r.plans)
    .flatMap((p) => p.notices)
    .filter((n, i, all) => all.findIndex((x) => x.line === n.line && x.tag === n.tag && x.text === n.text) === i)
  if (s0.notice?.length)
    out.heard = r.plans
      .flatMap((p) => p.notices)
      .map((n) => n.text)
      .find((t) => /延时|延长|延至/.test(t) && s0.notice!.some((n) => t.includes(bare(n.station))))
  if (out.via) out.ours = model.enterLast(s, out.via, dest)
  if (out.plan && s0.notice?.length) {
    const x = { ...s, notice: s0.notice },
      t = out.via ? model.enterLast(x, out.via, dest) : model.strictLast(x, dest, Math.max(from, s.end) + 180)
    if (t > out.ours) {
      // 高德的时刻更像公告以后的，说明它已经收录了，就按公告比
      if (Math.abs(out.amap! - t) < Math.abs(out.amap! - out.ours)) out.ours = t
      else out.told = t
    }
  }
  if (out.plan)
    out.odd = out.plan.legs.flatMap((l) => {
      const o = l.lastAt == null ? null : ourLast(model, s, l)
      return o != null && l.lastAt! - o > ODD
        ? [
            {
              line: shortLine(l.line).replace(/^(\d+)号线.*/, '$1 号线'),
              station: bare(l.from),
              amap: l.lastAt!,
              ours: o,
            },
          ]
        : []
    })
  else
    out.note = shut.size
      ? `高德的走法要从${[...shut].join('、')}站进站，这一站按封站算，没法对照`
      : far.length
        ? `高德的走法要先走 ${far[0].walk} 分钟到${far[0].station}站，和我们从场馆边上进站的比不了`
        : '高德没有给出全程坐轨道的方案，没法对照'
  return out
}

/** 相差这么多分钟以内算对得上：高德的坐车和换乘时间是估的 */
export const CLOSE = 5
export type Verdict = 'same' | 'earlier' | 'later' | 'none'
/** 高德和我们比：对得上，高德更早，高德更晚，没法对照 */
export function verdictOf(x: { ours: number; amap: number | null; floor: number }): Verdict {
  if (x.amap == null) return 'none'
  // 我们没往更早查：高德也在那之前就断，算对得上
  if (x.ours < 0) return x.amap <= x.floor + CLOSE ? 'same' : 'later'
  const d = x.amap - x.ours
  return Math.abs(d) <= CLOSE ? 'same' : d < 0 ? 'earlier' : 'later'
}
/** 一批核对各有几个，以及对得上的里面最多差几分钟 */
export function tally(
  list: { ours: number; amap: number | null; floor: number }[],
): Record<Verdict, number> & { all: number; compared: number; spread: number } {
  const out = { same: 0, earlier: 0, later: 0, none: 0, all: list.length, compared: 0, spread: 0 }
  for (const x of list) {
    const v = verdictOf(x)
    out[v]++
    if (v === 'same' && x.ours >= 0) out.spread = Math.max(out.spread, Math.abs(x.amap! - x.ours))
  }
  out.compared = out.all - out.none
  return out
}

/** 末班过后还走得成的公共交通：高德给的方案里，地铁段要赶得上，剩下的靠夜班公交 */
export function nightPlan(plans: Transit[], at: number): Transit | null {
  const works = (t: Transit) => {
    let now = at
    for (const l of t.legs) {
      now += l.walkBefore
      // 夜班车的末班写在第二天清晨，换算靠不住，只查地铁和普通公交
      if ((l.metro || !/夜/.test(l.line)) && (l.lastAt == null || now > l.lastAt)) return false
      now += l.ride
    }
    return true
  }
  // 有的方案要在路上等到早班机场巴士，全程近五小时，不能算回得了家
  return (
    plans
      .filter((t) => t.minutes <= 150 && t.legs.some((l) => !l.metro) && works(t))
      .sort((a, b) => a.minutes - b.minutes)[0] ?? null
  )
}
/** 高德的线路名太长，只留线名 */
export const shortLine = (s: string) => s.replace(/\(.*\)|（.*）/g, '').replace(/^地铁/, '')
