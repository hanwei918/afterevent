/** 近景几份测试共用：照真实数据摆好一个场馆的近景。走的路和没接高德时一样，用街区里的步道 */
import { makeContext } from '../src/node/context.ts'
import { makeFlow, type Flow } from '../src/app/analysis/flow.ts'
import { loadBlocks, walkLine } from '../src/app/map/blocks.ts'
import { corner, hallOf, leaving, M, sceneOf, wayOf, type Curb, type Way } from '../src/app/map/gate.ts'
import { world, type Pt } from '../src/app/map/geo.ts'
import { unitOf } from '../src/app/map/people.ts'
import { DEFAULTS, typical, type Scenario } from '../src/app/state/scenario.ts'
import { makeView, type View } from '../src/app/state/view.ts'

export const model = makeContext({}).model
export const total = (xs: ArrayLike<number>) => Array.from(xs).reduce((a, x) => a + x, 0)
export const at = (id: string): Pt => {
  const v = model.venue(id)
  return world(v.lng, v.lat)
}
/** 和 stage.ts 的 wayTo 一样 */
const wayTo = (id: string, station: number): Way => {
  const s = model.packs.networks.weekend.stations[station],
    [a, b] = at(id),
    meters = ([x, y]: Pt): Pt => [(x - a) / M, (y - b) / M],
    real = walkLine(id, s.n)?.pts
  return wayOf(leaving(hallOf(id), real ? real.map(meters) : corner(meters(world(s.x!, s.y!)))))
}
export interface Night {
  id: string
  s: Scenario
  v: View
  f: Flow
  ways: Way[]
}
export async function nightAt(id: string, over: Partial<Scenario> = {}): Promise<Night> {
  const s = { ...DEFAULTS, venue: id, ...typical(model.venue(id)), ...over } as Scenario,
    f = (await makeFlow(model, s))!
  await loadBlocks(id)
  return { id, s, v: makeView(model, s), f, ways: f.gates.map((g) => wayTo(id, g.station)) }
}
export const sceneAt = ({ id, v, f, ways }: Night, curb: Curb | null = null) =>
  sceneOf(v, f, unitOf(v.totals.demand), hallOf(id), ways, curb)
