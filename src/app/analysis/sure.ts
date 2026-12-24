/** 要稳，拿什么换：早散几分钟、配几辆车，换 n 组假设才有八成压得到目标。
 *  早散每多 10 分钟能少派几辆车，就是那 10 分钟值多少钱；不早散时派多少车都不够的，也照实写 */
import { draws } from './doubt.ts'
import { SOONEST } from './moves.ts'
import { bareOf, BUS_YUAN, endEarly, planned, type Model, type Scenario } from '../state/scenario.ts'
import { clock as hm } from '../../engine/network.ts'

/** 几成假设压得到才算稳。是我们定的，可以改 */
export const SURE = 0.8
/** 早散按 10 分钟一档试，最多早一小时；接驳车按 10 辆一档试，最多 100 辆 */
const STEP = 10,
  FAR = 60,
  MOST = 100
export interface SureRow {
  /** 早散几分钟；0 是照原定时刻散 */
  early: number
  /** 几点散 */
  end: number
  /** 最少派几辆；派满也不够是 null */
  buses: number | null
  yuan: number | null
  /** 照这样做，n 组假设里几组压得到目标；派满也不够的，写派满时的 */
  ok: number
  /** 按默认假设用得上几辆，其余是备着的 */
  used?: number
}
export interface Sure {
  target: number
  n: number
  /** n 组里要几组才算稳 */
  need: number
  rows: SureRow[]
}

/** tick：每算完一场让出一次，返回 true 就停下不算，结果是 null */
export async function sure(
  model: Model,
  s0: Scenario,
  target: number,
  n: number,
  tick: (now: Sure) => Promise<boolean>,
): Promise<Sure | null> {
  const bare = bareOf(s0),
    out: Sure = { target, n, need: Math.ceil(SURE * n), rows: [] }
  for (let early = 0; early <= FAR; early += STEP) {
    if (early && bare.end - early < SOONEST) break
    const s: Scenario = early ? { ...bare, ...endEarly(bare, early) } : bare,
      ps = draws(s, n),
      row = { early, end: s.end }
    /** 派 b 辆时，xs 这几组里哪几组压不到。去处照默认假设排，换假设不另排 */
    const miss = async (b: number, xs: number[]): Promise<number[] | null> => {
      const plan = model.locked({ ...s, buses: b }),
        bad: number[] = []
      for (const i of xs) {
        if (await tick(out)) return null
        if (model.left({ ...plan, ...ps[i] }) > target) bad.push(i)
      }
      return bad
    }
    const all = ps.map((_, i) => i)
    let open = await miss(0, all)
    if (!open) return null
    if (n - open.length >= out.need) {
      out.rows = [...out.rows, { ...row, buses: 0, yuan: 0, ok: n - open.length }]
      break
    }
    // 先看派满够不够，再往中间找。车多了，原来压得到的还压得到，只用再试没压到的那几组；
    // 早散得更多，要的车不会更多，从上一档的数试起
    let lo = 0,
      hi: number | null = null
    const most: number = out.rows[out.rows.length - 1]?.buses ?? MOST
    for (let b = most; ; ) {
      const bad = await miss(b, open)
      if (!bad) return null
      if (n - bad.length >= out.need) hi = b
      else {
        lo = b
        open = bad
      }
      if (hi == null) {
        if (lo >= MOST) break
        b = MOST
      } else if (hi - lo <= STEP) break
      else b = Math.round((lo + hi) / 2 / STEP) * STEP
    }
    // 定下来的那一档从头算满，和「配几档方案」里数出来的是同一个数；万一差一点，再加一档
    let buses = hi,
      ok = n - open.length
    while (buses != null) {
      const bad = await miss(buses, all)
      if (!bad) return null
      ok = n - bad.length
      if (ok >= out.need) break
      buses = buses + STEP > MOST ? null : buses + STEP
    }
    const used = buses && new Set(model.solve({ ...s, buses }).shuttle?.runs.map((r) => r.bus)).size
    out.rows = [
      ...out.rows,
      { ...row, buses, yuan: buses == null ? null : buses * BUS_YUAN, ok, ...(used != null && { used }) },
    ]
  }
  return out
}

/** 多早散 10 分钟能省多少包车费：相邻两档都派得够时相减，元 */
export const tenWorth = (x: Sure): number[] =>
  x.rows.flatMap((r, i) => {
    const was = x.rows[i - 1]
    return was?.yuan != null && r.yuan != null ? [was.yuan - r.yuan] : []
  })

const wan = (yuan: number) => `${Number((yuan / 1e4).toFixed(1))} 万元`

/** 一句话说完：不早散行不行，早散 10 分钟值多少钱。没有一档够稳的，照实说 */
export function sureSay(x: Sure, s: Scenario): string {
  const { rows, n, need } = x,
    first = rows.find((r) => r.buses != null),
    top = (Math.round(x.target / 10) * 10).toLocaleString('zh-CN')
  if (!first)
    return `照原定 ${hm(planned(s))} 往前早散一小时、派 100 辆车，换 ${n} 组假设也没有 ${need} 组压得到 ${top} 人。`
  if (!first.early && !first.buses) return `不做安排，换 ${n} 组假设就有 ${first.ok} 组在 ${top} 人以内。`
  const none = rows.filter((r) => r.buses == null),
    last = none[none.length - 1],
    ten = tenWorth(x)
  return (
    [
      last
        ? `${last.early ? `只早散 ${last.early} 分钟` : '不早散'}，派 ${MOST} 辆车也只有 ${last.ok} 组压得到 ${top} 人`
        : '',
      ten.length
        ? `从早散 ${first.early} 分钟起，每多早 10 分钟，能省 ${Math.min(...ten) === Math.max(...ten) ? wan(ten[0]) : `${wan(Math.min(...ten)).replace(' 万元', '')} 到 ${wan(Math.max(...ten))}`}包车费`
        : `早散 ${first.early} 分钟，${first.buses ? `派 ${first.buses} 辆车` : '不派车'}，${n} 组里有 ${first.ok} 组压得到`,
    ]
      .filter(Boolean)
      .join('；') + '。'
  )
}
