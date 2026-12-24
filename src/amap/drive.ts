/** 接驳车行车时间：先查几个站校准，没查过的站按查过的折算。网页、命令行和 MCP Server 共用 */
import { estimateDrive } from '../engine/levers.ts'
import type { Model, Scenario } from '../app/state/scenario.ts'

const origin = (m: Model, s: Scenario) => s.pickup ?? m.venue(s.venue)
const PROBES = [0, 1, 0.4, 0.8, 0.2, 0.6]

/** 每个出发点先查几个校准点。距离估算有的场馆偏短、有的偏长（差 10 分钟以上都有），不校准的话总会挑中估短了的站，
 *  查出真实时间又得换，终点要来回换好几轮，前后说的方案也对不上 */
export function probes(model: Model, s: Scenario): number[] {
  const v = origin(model, s),
    S = model.packs.networks[s.service].stations,
    est = estimateDrive(model.network(s), v.lng, v.lat)
  const turn = (i: number) => Math.atan2(S[i].y! - v.lat, S[i].x! - v.lng),
    out: number[] = []
  const near = S.map((_, i) => i).filter((i) => S[i].x != null && est[i] <= 45)
  for (const [k, f] of PROBES.entries()) {
    // 先最近、最远、中间，方向错开
    const off = (i: number) => Math.abs(est[i] - (9 + 36 * f)) + 3 * (1 - Math.cos(turn(i) - k * 2.4))
    const pick = near.filter((i) => !out.includes(i)).sort((a, b) => off(a) - off(b))[0]
    if (pick != null) out.push(pick)
  }
  return out
}
/** 查过的站用高德的时间；没查过的，拿查过的站和估算的关系（一条直线）折算 */
export function blend(model: Model, s: Scenario, known: Map<number, { minutes: number }>): [number, number][] {
  const v = origin(model, s),
    S = model.packs.networks[s.service].stations,
    est = estimateDrive(model.network(s), v.lng, v.lat)
  const P = [...known].map(([i, d]) => [est[i], d.minutes]),
    n = P.length || 1
  const mx = P.reduce((a, p) => a + p[0], 0) / n,
    my = P.reduce((a, p) => a + p[1], 0) / n
  const sxx = P.reduce((a, p) => a + (p[0] - mx) ** 2, 0),
    sxy = P.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0)
  const b = P.length >= 3 && sxx > 0 ? Math.min(1.3, Math.max(0.4, sxy / sxx)) : 1
  return S.map((x, i) => [i, x] as const)
    .filter(([, x]) => x.x != null)
    .map(([i]) => [i, known.get(i)?.minutes ?? Math.max(5, my + b * (est[i] - mx))])
}
