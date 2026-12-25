/** 自动估的场馆：接了高德，就请步行路径规划量一遍走到各站多远，照它重算。核对过的五个场馆不动。
 *  和问答、命令行里 walksTo 的量法一样，同一场在哪里算都是同一个数。量得的米数只在内存里 */
import { effect, signal } from '@preact/signals'
import { canQuery } from '../../amap/config.ts'
import { amapRest, config } from './amap.ts'
import type { Scenario } from '../state/scenario.ts'
import { fairWalk } from '../state/spot.ts'
import { model, packs, same, scenario, set, shown } from '../state/store.ts'

/** was：按直线估的那个数；ways：量了几条路；null 是没在量 */
export const field = signal<{ venue: string; busy: boolean; ways: number; was: number | null; of?: Scenario } | null>(
  null,
)
const got = new Map<string, Record<string, number>>()

export function watchField() {
  /** 这次到这个场馆已经换过一回。人自己改回原来的路程，就不再替他换 */
  let done = ''
  effect(() => {
    const s = scenario.value,
      ok = canQuery(config.value)
    if (done && done !== s.venue) {
      done = ''
      field.value = null
    }
    if (!ok || done === s.venue || !packs.value || !model.venue(s.venue).auto) return
    if (s.walks) {
      done = s.venue
      return
    }
    done = s.venue
    void measure(s.venue)
  })
}

async function measure(id: string) {
  const v = model.venue(id),
    S = model.packs.networks.weekend.stations,
    api = amapRest(),
    here = () => scenario.peek().venue === id
  if (!api) return
  field.value = { venue: id, busy: true, ways: 0, was: null }
  try {
    if (!got.has(id)) {
      const m: Record<string, number> = {}
      for (const a of v.access) {
        if (!here()) return
        const x = S.find((y) => y.n === a.station)!
        m[a.station] = (await api.walk([v.lng, v.lat], [x.x!, x.y!])).meters
      }
      got.set(id, m)
    }
    if (!here()) return
    const m = got.get(id)!,
      use = Object.fromEntries(v.access.filter((a) => fairWalk(a, m[a.station])).map((a) => [a.station, m[a.station]])),
      s = scenario.peek(),
      r = shown.peek()
    if (s.walks || !Object.keys(use).length) return void (field.value = null)
    field.value = {
      venue: id,
      busy: false,
      ways: Object.keys(use).length,
      was: r && same(r.scenario, s) ? r.totals.strandedAll : null,
      of: s,
    }
    set({ walks: use })
  } catch {
    // 没量成就还按估计的，那一句「自动估的」还在
    if (here()) field.value = null
  }
}

/** 标题下面那一句。改过人数、时刻以后，换路程以前的那个数就不作数了，不再提 */
export function fieldSay(now: number | null, say: (n: number) => string): string | null {
  const f = field.value,
    s = scenario.value
  if (!f || f.venue !== s.venue) return null
  if (f.busy) return '正在请高德量走到各站的路'
  if (!s.walks) return null
  const head = `高德量了 ${f.ways} 条走到车站的路`
  if (f.was == null || now == null || !same({ ...s, walks: undefined }, { ...f.of, walks: undefined }))
    return `${head}，这一场照它算`
  const [a, b] = [say(f.was), say(now)]
  return a === b ? `${head}，照它算仍约 ${b} 人` : `${head}：按直线估约 ${a} 人，照高德走约 ${b} 人`
}
