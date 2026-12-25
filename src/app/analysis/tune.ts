/** 照客流画像给站口定标：给出散场后各站口的人数占比（例如高德千舆在各站口圈出来的到访设备占比），
 *  反推每个站口每分钟放多少人。占比只说得出几个站之间谁快谁慢，说不出总数，所以放得最快的那个站不动，只调别的。
 *  拿来定过标的数据，不能再拿来证明自己 */
import type { Scenario } from '../state/scenario.ts'

/** 站口速度只在这个范围里试：单个站口再慢、再快就不像真的了 */
export const SLOW = 40,
  FAST = 500,
  STEP = 5
/** 最多试几轮；差到这么小就停 */
const TRIES = 10,
  CLOSE = 0.01

export interface Gate {
  station: string
  /** 定标前每分钟放多少人 */
  rate: number
}
export interface Row {
  station: string
  /** 给的占比，已经折成合计 1 */
  seen: number
  /** 定标前后，推演出来的占比 */
  was: number
  now: number
  /** 定标前后，每分钟放多少人 */
  from: number
  to: number
}
export interface Tuned {
  rows: Row[]
  /** 差得最多的那个站，差多少：定标前、定标后 */
  before: number
  after: number
  /** 定出来的速度；和原来的一样就没有 */
  gateAs?: Record<string, number>
}
const shares = (xs: number[]): number[] => {
  const sum = xs.reduce((a, b) => a + b, 0) || 1
  return xs.map((x) => x / sum)
}
/** ran：照一份站口速度推演一遍，给出这几个站各进了多少人，次序和 gates 一样 */
export async function tune(
  gates: Gate[],
  given: number[],
  ran: (gateAs: Record<string, number>) => Promise<number[]>,
): Promise<Tuned> {
  const seen = shares(given),
    from = gates.map((g) => g.rate),
    fixed = from.indexOf(Math.max(...from)),
    as = (rates: number[]) => Object.fromEntries(gates.map((g, i) => [g.station, rates[i]])),
    far = (xs: number[]) => Math.max(...xs.map((x, i) => Math.abs(x - seen[i]))),
    was = shares(await ran(as(from)))
  let best = { rates: from, got: was },
    at = best
  for (let k = 0; k < TRIES && far(best.got) > CLOSE; k++) {
    // 推演出来的占比高了就放慢，低了就放快；最快的那个站当尺子，比它
    const rates = at.rates.map((r, i) => {
      if (i === fixed) return r
      const x = seen[i] / Math.max(0.005, at.got[i]) / (seen[fixed] / Math.max(0.005, at.got[fixed]))
      return Math.min(FAST, Math.max(SLOW, Math.round((r * Math.min(2, Math.max(0.5, x))) / STEP) * STEP))
    })
    if (rates.every((r, i) => r === at.rates[i])) break
    at = { rates, got: shares(await ran(as(rates))) }
    if (far(at.got) < far(best.got) - 1e-6) best = at
  }
  return {
    rows: gates.map((g, i) => ({
      station: g.station,
      seen: seen[i],
      was: was[i],
      now: best.got[i],
      from: from[i],
      to: best.rates[i],
    })),
    before: far(was),
    after: far(best.got),
    ...(best.rates !== from && { gateAs: as(best.rates) }),
  }
}
/** 差到几个百分点以内就算对得上，不用再改 */
export const FIT = 0.03
/** 贴进来的站口占比：「奥林匹克公园 45%，奥体中心 24%」，一行一个或者逗号隔开；写设备数也行 */
export function parseGates(text: string, stations: string[]): { got: Map<string, number>; miss: string[] } {
  const got = new Map<string, number>(),
    miss: string[] = [],
    bare = (x: string) => x.replace(/[\s（）()]/g, '').replace(/(?:地铁)?站(?:口)?$/, '')
  for (const m of text
    .normalize('NFKC')
    .matchAll(/([\u4e00-\u9fa5A-Za-z·()]+?)(?:占|是|为|:|\s)*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(?:%|台|人)?/g)) {
    const k = bare(m[1]),
      s = stations.find((x) => bare(x) === k) ?? stations.find((x) => k.endsWith(bare(x))),
      n = +m[2].replace(/,/g, '')
    if (s && n > 0) got.set(s, n)
    else miss.push(m[1])
  }
  return { got, miss }
}

/** 一轮轮按比例挪合不上时，再一个站一个站地挪：每次只动一个，更像才留下，步子越来越小。
 *  hold 那个站不动。最远的站人少，多半是走得远，不是站口快慢的事，拿它当尺子 */
export async function nudge(
  gates: Gate[],
  given: number[],
  start: Record<string, number>,
  hold: string,
  ran: (gateAs: Record<string, number>) => Promise<number[]>,
): Promise<{ gateAs: Record<string, number>; after: number }> {
  const seen = shares(given),
    far = async (as: Record<string, number>) =>
      shares(await ran(as)).reduce((m, x, i) => Math.max(m, Math.abs(x - seen[i])), 0)
  let best = { ...start },
    after = await far(best)
  for (const step of [20, 10, 5])
    for (let more = true; more && after > CLOSE; ) {
      more = false
      for (const { station } of gates)
        for (const d of [-step, step]) {
          const rate = best[station] + d
          if (station === hold || rate < SLOW || rate > FAST) continue
          const as = { ...best, [station]: rate },
            x = await far(as)
          if (x < after - 1e-6) {
            best = as
            after = x
            more = true
          }
        }
    }
  return { gateAs: best, after }
}
