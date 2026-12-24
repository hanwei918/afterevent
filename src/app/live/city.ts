/** 全城页开着时，请高德核几个常办演出的场馆：各抽受影响最大的一个片区，比最晚几点走出场馆。
 *  一次最多四处，一处一两次请求；离开这一页就停。查到的只在内存里 */
import { signal } from '@preact/signals'
import { dateFor } from '../../amap/date.ts'
import { verify } from '../../amap/verify.ts'
import { model, packs } from '../state/store.ts'
import { showAt } from '../state/link.ts'
import { plain } from '../state/store.ts'
import { makeView } from '../state/view.ts'
import { exits, worst } from './live.ts'
import { amapRest, clockNow, dropped } from './amap.ts'

/** 从鸟巢看过来的人，别的四个场馆更想看 */
const WHERE = ['wukesong', 'gongti', 'shoudu', 'birdnest']
export interface CityRow {
  venue: string
  area: string
  /** 我们算的、高德倒推的最晚几点走出场馆；高德没给全程坐地铁的走法是 null */
  ours: number
  amap: number | null
}
export const cityChecks = signal<{ busy: boolean; at: number; rows: CityRow[] } | null>(null)
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 核过的不重查。返回的函数用来停 */
export function checkCity(): () => void {
  const stop = new AbortController()
  void (async () => {
    // 先让全城图画完
    await pause(600)
    for (const id of WHERE) {
      const api = amapRest(),
        v = packs.peek()?.venues.find((x) => x.id === id),
        had = cityChecks.peek()
      if (stop.signal.aborted || !api) break
      if (!v || had?.rows.some((x) => x.venue === v.name)) continue
      cityChecks.value = { at: 0, rows: [], ...had, busy: true }
      const s = plain(showAt(v)),
        view = makeView(model, s),
        [d] = worst(view, 1)
      if (d == null) continue
      try {
        const x = await verify(api, model, s, d, view.cliffExit[d], dateFor(s).date, stop.signal),
          at = clockNow(),
          { ours, amap } = exits({ ...x, station: d, at })
        cityChecks.value = {
          busy: true,
          at,
          rows: [
            ...(cityChecks.peek()?.rows ?? []),
            { venue: v.name, area: model.packs.networks[s.service].stations[d].n, ours, amap },
          ],
        }
      } catch (e) {
        // 离开了这一页，或者这一处没查成：不写出来，免得把没查成的当成对得上
        if (dropped(e)) break
      }
      await pause(400)
    }
    const now = cityChecks.peek()
    if (now) cityChecks.value = { ...now, busy: false }
  })()
  return () => stop.abort()
}
/** 「高德 14:05 核了 4 处：1 处比我们算的早，最多早 8 分钟；其余对得上」 */
export function citySay(rows: Pick<CityRow, 'ours' | 'amap'>[]): string {
  const ok = rows.filter((x) => x.amap != null && x.ours >= 0),
    early = ok.filter((x) => x.amap! < x.ours),
    late = ok.filter((x) => x.amap! > x.ours)
  if (!ok.length) return '这几处，高德没给全程坐地铁的走法'
  return early.length
    ? `${early.length} 处比我们算的早，最多早 ${Math.max(...early.map((x) => x.ours - x.amap!))} 分钟，信早的`
    : late.length
      ? `没有比我们早的，最多晚 ${Math.max(...late.map((x) => x.amap! - x.ours))} 分钟`
      : '和我们算的一分钟不差'
}
