/** 接驳车绕开散场人流：人往地铁站走的几条路请高德步行规划给出，圈成避让区域再问高德怎么开车。
 *  哪几条接驳线原来要穿过人流，绕开以后几分钟，同一张发车表放进去还赶不赶得上。绕开以后的结论交给 recheck.ts 当复核结果，方案本身不跟着变 */
import { computed, signal } from '@preact/signals'
import type { Drive, LngLat } from '../../amap/rest.ts'
import { examine, type Recheck } from '../../amap/recheck.ts'
import { crowdWays, type WalkPart } from '../../amap/skirt.ts'
import { detours, type Detour } from '../../amap/detour.ts'
import { ask } from '../state/client.ts'
import { model, packs, shown } from '../state/store.ts'
import type { View } from '../state/view.ts'
import { placeText } from '../text/text.ts'
import { amapRest, clockNow } from './amap.ts'
import { middle, stopsOf, wallNear } from './exits.ts'
import { walled } from '../map/gate.ts'

export interface Skirt {
  /** 哪一套方案 */ of: string
  /** 人走的几条路 */ ways: LngLat[][]
  /** 原来要从人流里穿过去的几个去处 */ cross: Detour[]
  /** 照绕开的时间再走一遍 */ r?: Recheck
}
export const skirt = signal<Skirt | null>(null)

/** 场馆 → 人走的几条路。一个场馆一页只问一次 */
const crowds = new Map<string, Promise<LngLat[][]>>()
const waysOf = (venue: string): Promise<LngLat[][]> => {
  const had = crowds.get(venue)
  if (had) return had
  const go = (async () => {
    const api = amapRest()!,
      walks: WalkPart[][] = []
    for (const x of stopsOf(venue))
      walks.push((await api.walk(walled(venue) ? wallNear(venue, x.at) : middle(venue), x.at)).parts)
    return crowdWays(walks)
  })()
  crowds.set(venue, go)
  go.catch(() => crowds.delete(venue))
  return go
}

/** 照原路查完以后接着查。drives 是原路，from 是从哪起步 */
export async function skirtFor(
  v: View,
  id: string,
  from: LngLat,
  drives: ReadonlyMap<number, Drive>,
  signal: AbortSignal,
): Promise<void> {
  const api = amapRest()
  if (!api || skirt.peek()?.of === id) return
  const ways = await waysOf(v.scenario.venue),
    S = packs.peek()!.networks[v.scenario.service].stations,
    cross = await detours(api, from, ways, drives, (x) => [S[x].x!, S[x].y!], signal)
  if (signal.aborted) return
  const swap = new Map(cross.flatMap((x) => (x.now ? [[x.stop, x.now] as const] : [])))
  const out = swap.size
    ? await examine({
        s: v.scenario,
        plan: v.shuttle!,
        left: v.totals.strandedAll,
        now: clockNow,
        drive: async (stop) => swap.get(stop) ?? drives.get(stop) ?? null,
        run: (job) => ask(job, 'skirt'),
      })
    : null
  if (!signal.aborted) skirt.value = { of: id, ways, cross, r: out?.r }
}

/** 「2 条线已绕开散场人流」；有绕不开的，说要穿过 */
export const crowdSay = (x: Skirt): string =>
  x.cross.every((y) => y.now) ? `${x.cross.length} 条线已照绕开散场人流的路算` : `${x.cross.length} 条线要穿过散场人流`

/** 眼前这套方案的几句话，给单子和大地图旁边的卡片用 */
export const skirtSay = computed(
  (): { head: string; rows: { name: string; was: number; now: number | null; via: boolean }[] } | null => {
    const x = skirt.value,
      v = shown.value
    if (!x || !v?.shuttle) return null
    const S = model.packs.networks[v.scenario.service].stations,
      rows = x.cross.map((y) => ({
        name: placeText(S[y.stop].n),
        was: Math.round(y.was.minutes),
        now: y.now && Math.round(y.now.minutes),
        via: !!y.via,
      }))
    return {
      head: rows.length
        ? `去${rows.map((y) => y.name).join('、')}的车，照平时的路要从散场人流里穿过去`
        : '这几条接驳路线都不从散场人流里穿',
      rows,
    }
  },
)
