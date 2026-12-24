/** 同一张发车表，换一组路上的时间再走一遍：几班到站时，要转地铁的人已经接不上末班。
 *  不重排、不换去处、不改上车的人。前一趟回来晚了，同一辆车的下一趟也跟着晚 */
import type { Network } from './network.ts'
import { NEVER, makeWorkspace, scanFrom } from './scan.ts'
import { distKm, type FootLink } from './plans.ts'
import { ALIGHT } from './levers.ts'

export interface TableRun {
  bus: number
  stop: number
  dep: number
  riders: number
  /** 去哪、几个人 */ byDest: [number, number][]
}
export interface Walked {
  /** 走了几班 */ runs: number
  /** 几班里有人接不上末班 */ late: number
  /** 接不上的共多少人 */ lost: number
  /** 分到各个去处；at 是接不上的那几班，表上写的几点发 */ by: {
    stop: number
    runs: number
    lost: number
    at: number[]
  }[]
  /** 发车最多比表上晚几分钟 */ behind: number
}

export function walkTable(input: {
  net: Network
  foot: FootLink[]
  runs: TableRun[]
  /** 到某个站单程几分钟 */ minutes: (stop: number) => number
  /** 下车后走路、骑车或短途打车能到家的范围，公里 */ lastMileKm: number
  /** 到了以后多久能再发下一趟 */ turnaround: number
  /** 每走一班报一声：这一班里几个人接不上 */ each?: (run: TableRun, lost: number) => void
}): Walked {
  const { net, foot, minutes, lastMileKm, turnaround } = input,
    st = net.pack.stations,
    ws = makeWorkspace(net),
    kept = new Map<number, Uint8Array>()
  /** 这一刻到这个站的站台，还去得了哪些地方 */
  const reach = (h: number, t: number): Uint8Array => {
    const key = h * 4096 + t
    let out = kept.get(key)
    if (out) return out
    out = new Uint8Array(net.nStations)
    const r = scanFrom(net, [{ station: h, at: t }], ws)
    for (let d = 0; d < out.length; d++) if (r.arrive[d] < NEVER) out[d] = 1
    for (const f of foot) if (r.arrive[f.from] < NEVER) out[f.to] = 1
    for (let d = 0; d < out.length; d++)
      if (
        d === h ||
        (st[h].x != null && st[d].x != null && distKm(st[h].x!, st[h].y!, st[d].x!, st[d].y!) <= lastMileKm)
      )
        out[d] = 1
    kept.set(key, out)
    return out
  }
  const free = new Map<number, number>(),
    by = new Map<number, { runs: number; lost: number; at: number[] }>()
  let late = 0,
    lost = 0,
    behind = 0
  for (const r of [...input.runs].sort((a, b) => a.dep - b.dep || a.bus - b.bus)) {
    const min = minutes(r.stop),
      dep = Math.max(r.dep, free.get(r.bus) ?? 0)
    free.set(r.bus, dep + 2 * min + turnaround)
    behind = Math.max(behind, dep - r.dep)
    // 排班时另外留了 5 分钟余量，这里看的是真接得上接不上，不再留
    const can = reach(r.stop, Math.ceil(dep + min + ALIGHT)),
      n = r.byDest.reduce((a, [d, x]) => a + (can[d] ? 0 : x), 0)
    input.each?.(r, n)
    // 按人头摊出来的零头不算
    if (n < 0.5) continue
    late++
    lost += n
    const b = by.get(r.stop) ?? { runs: 0, lost: 0, at: [] }
    by.set(r.stop, { runs: b.runs + 1, lost: b.lost + n, at: [...b.at, r.dep] })
  }
  return {
    runs: input.runs.length,
    late,
    lost,
    behind,
    by: [...by].map(([stop, x]) => ({ stop, ...x })).sort((a, b) => b.lost - a.lost),
  }
}
