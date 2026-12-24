/** 「几点散场」那条带：每一档时刻把拿不准的几项换 48 组各算一遍，看多数情形落在哪一片。
 *  一条线只说得出一组假设的结果，人数随假设能差几倍；画成带，才看得出哪些时刻换了假设也站得住。
 *  都照「不做安排」算，和底线（cutoff.ts）同一套口径 */
import { mild, STEP } from './cutoff.ts'
import { bandOf, draws } from './doubt.ts'
import { bareOf, type Model, type Scenario } from '../state/scenario.ts'

/** 从几点画到几点，每十分钟一档 */
export const RIBBON = { from: 21 * 60 + 20, to: 23 * 60, step: STEP }
const COUNT = (RIBBON.to - RIBBON.from) / RIBBON.step + 1
/** 几成的组都不到一成，才叫放心 */
const MOST = 0.9

/** 一档时刻：八成情形落在 low 到 high，mid 是正中间。ok 是几组假设里，赶不上的还不到坐地铁的一成 */
export interface Rung {
  end: number
  low: number
  mid: number
  high: number
  ok: number
}
export interface Ribbon {
  /** 换了几组假设 */
  n: number
  /** 从早到晚，中间不缺档；还没算完时只有一截 */
  rungs: Rung[]
}
/** 写进 ready.json 的样子：从 RIBBON.from 起每档一行，依次是 low、mid、high、ok */
export interface Pack {
  n: number
  rows: [number, number, number, number][]
}
export const whole = (r: Ribbon): boolean => r.rungs.length === COUNT

const tenth = (x: number) => Math.round(x * 10) / 10
export const pack = (r: Ribbon): Pack => ({
  n: r.n,
  rows: r.rungs.map((x) => [tenth(x.low), tenth(x.mid), tenth(x.high), x.ok]),
})
/** 没有这一项，或者档数对不上（画的范围改过、还没重出），当没有 */
export const packed = (p?: Pack): Ribbon | null =>
  p && p.rows.length === COUNT
    ? {
        n: p.n,
        rungs: p.rows.map(([low, mid, high, ok], i) => ({ end: RIBBON.from + i * RIBBON.step, low, mid, high, ok })),
      }
    : null

/** 从原定时刻那一档往两头算，算完一档给一次：图上的带从眼前这一刻往两边长，中间不断开。
 *  tick 每算一场让出一次，返回 true 就停，结果是 null。had 是上回算好的几档，不重算 */
export async function ribbon(
  model: Model,
  s0: Scenario,
  n: number,
  tick: () => Promise<boolean>,
  emit: (now: Ribbon) => void,
  had: Rung[] = [],
): Promise<Ribbon | null> {
  const s = bareOf(s0),
    ps = draws(s, n)
  let rungs = [...had]
  while (rungs.length < COUNT) {
    const a = rungs[0],
      b = rungs[rungs.length - 1]
    let end = Math.min(RIBBON.to, Math.max(RIBBON.from, Math.round(s.end / RIBBON.step) * RIBBON.step))
    // 哪头离得近先算哪头
    if (a && b)
      end =
        b.end >= RIBBON.to || (a.end > RIBBON.from && s.end - a.end < b.end - s.end)
          ? a.end - RIBBON.step
          : b.end + RIBBON.step
    const xs: { stranded: number }[] = []
    let ok = 0
    for (const p of ps) {
      if (await tick()) return null
      const x = { ...s, ...p, end },
        stranded = model.left(x)
      xs.push({ stranded })
      if (mild(stranded, x)) ok++
    }
    rungs = [...rungs, { end, ...bandOf(xs), ok }].sort((x, y) => x.end - y.end)
    emit({ n, rungs })
  }
  return { n, rungs }
}

/** 放心散：到这一档为止，九成的组里赶不上的都不到一成。最早一档就不行，是 null。
 *  按组数数，48 组要有 44 组；后面偶尔又回来的一档不算 */
export function calmOf(r: Ribbon): number | null {
  let at: number | null = null
  if (whole(r))
    for (const x of r.rungs) {
      if (x.ok < MOST * r.n) break
      at = x.end
    }
  return at
}
/** 底线：组组都有一成以上赶不上的最早一档。找法和 cutoff.ts 一样，从原定时刻往两头找。
 *  落在这条带外面、或者还没算完，是 undefined，要问 cutoff.ts */
export function limitOf(r: Ribbon, end: number): number | undefined {
  if (!whole(r)) return undefined
  const last = COUNT - 1,
    bad = (i: number) => r.rungs[i].ok === 0
  let i = Math.min(last, Math.max(0, Math.ceil((end - RIBBON.from) / RIBBON.step)))
  if (bad(i)) {
    while (i > 0 && bad(i - 1)) i--
    return i > 0 ? r.rungs[i].end : undefined
  }
  while (i < last && !bad(i)) i++
  return bad(i) ? r.rungs[i].end : undefined
}
/** 某一时刻多数情形落在哪两个数之间，两档中间按直线取；带没画到那里是 null */
export function spanAt(r: Ribbon, end: number): { low: number; high: number } | null {
  const i = r.rungs.findIndex((x) => x.end >= end),
    b = r.rungs[i],
    a = i > 0 ? r.rungs[i - 1] : b
  if (!b || (i === 0 && b.end !== end)) return null
  const f = a === b ? 0 : (end - a.end) / (b.end - a.end)
  return { low: a.low + (b.low - a.low) * f, high: a.high + (b.high - a.high) * f }
}
