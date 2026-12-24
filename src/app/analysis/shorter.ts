/** 某条线提前收车：照时刻表去掉各站最后几分钟的车，整场重算一遍。只回答「会怎样」，不进默认值 */
import { unpackTrips, type NetworkPack, type PackTrip } from '../../engine/network.ts'
import { Model, type Packs, type Scenario } from '../state/scenario.ts'

/** 原名 → 提前几分钟，两个方向不一样时按方向写；写 '*' 是每条线 */
export type Cuts = Record<string, number | number[]>
const cutOf = (cuts: Cuts, line: string, dir: number): number => {
  const x = cuts[line] ?? cuts['*'] ?? 0
  return Array.isArray(x) ? (x[dir] ?? 0) : x
}
export interface Shorter {
  /** 照现在的时刻表剩几人，早收以后剩几人 */
  base: number
  left: number
  /** 收得早的那几条线，在场馆边上哪站、往哪头，末班原来几点，现在几点 */
  last: { line: string; station: string; dir: number; was: number; now: number }[]
  /** 多出来最多的几个片区：站号，多几人 */
  areas: [number, number][]
}

/** 快慢差这几分钟，不算晚 */
export const SLACK = 3
/** 去掉早收的车：每站的末班都往前挪这么多。发车就晚了的不开，开到半路才晚的开到那里为止（环线转最后几圈、长短交路都是这样） */
export function shorten(pack: NetworkPack, cuts: Cuts): NetworkPack {
  const of = (t: { line: number; dir: number }) => cutOf(cuts, pack.lines[t.line].n, t.dir),
    trips = unpackTrips(pack),
    last = new Map<string, number>(),
    at = (line: number, dir: number, stop: number) => `${line}/${dir}/${stop}`
  for (const t of trips)
    if (of(t) > 0)
      t.stops.slice(0, -1).forEach((x, k) => {
        const key = at(t.line, t.dir, x)
        last.set(key, Math.max(last.get(key) ?? 0, t.dep[k]))
      })
  const kept = pack.trips.flatMap((p, i): PackTrip[] => {
    const t = trips[i],
      cut = of(t),
      late = (k: number) => t.dep[k] > last.get(at(t.line, t.dir, t.stops[k]))! - cut + SLACK
    if (!(cut > 0)) return [p]
    const k = t.stops.findIndex((_, j) => j < t.stops.length - 1 && late(j))
    if (k < 0) return [p]
    if (k < 1) return []
    const [line, dir, cap, route, stops, a0, runs, stays] = p
    return [[line, dir, cap, route, stops.slice(0, k + 1), a0, runs.slice(0, k), stays.slice(0, k + 1)]]
  })
  return { ...pack, trips: kept }
}

/** 这条线这个方向，在这一站最后一班几点开；不停这一站是 null */
export function lastAt(model: Model, s: Scenario, line: number, dir: number, station: number): number | null {
  const deps = model
    .baseTrips(s.service)
    .filter((t) => t.line === line && t.dir === dir)
    .flatMap((t) => t.stops.slice(0, -1).flatMap((x, k) => (x === station ? [t.dep[k]] : [])))
  return deps.length ? Math.max(...deps) : null
}

/** 照这一场现在的设定，换成早收的时刻表再算一遍 */
export async function shorter(
  model: Model,
  s: Scenario,
  cuts: Cuts,
  tick: () => Promise<boolean> = async () => false,
): Promise<Shorter | null> {
  const packs: Packs = {
      ...model.packs,
      networks: { ...model.packs.networks, [s.service]: shorten(model.packs.networks[s.service], cuts) },
    },
    pack = model.packs.networks[s.service],
    now = model.solve(s)
  if (await tick()) return null
  // 只用这一次，算完就丢，不占着记下来的表
  const early = new Model(packs),
    then = early.solve(s)
  const last = model.gates(s).flatMap((a) => {
    const st = model.stationId(s.service, a.station)
    return pack.lines.flatMap((l, line) =>
      !l.seq.includes(st)
        ? []
        : l.dirs.flatMap((_, dir) => {
            if (!(cutOf(cuts, l.n, dir) > 0)) return []
            const was = lastAt(model, s, line, dir, st),
              to = lastAt(early, s, line, dir, st)
            return was == null || to == null ? [] : [{ line: l.n, station: a.station, dir, was, now: to }]
          }),
    )
  })
  const lost = (r: typeof now, d: number) => {
    let n = 0
    for (const m of r.crowd.strandedByExit.values()) n += m[d]
    return n
  }
  const areas = pack.stations
    .map((_, d): [number, number] => [d, lost(then, d) - lost(now, d)])
    .filter(([, n]) => n >= 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
  return { base: now.stranded, left: then.stranded, last, areas }
}
