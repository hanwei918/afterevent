/** 站口对照的第三档：走到车站的路请高德步行规划当场量，再照千舆那晚的占比把站口重新定一遍，眼前这一场会是多少人。
 *  量法和定标都换，默认的那套数不跟着变：哪个更准，要等当晚的进站数。米数只在这一次打开里用，不存 */
import { computed, signal } from '@preact/signals'
import { TUNED } from '../analysis/proof.ts'
import { FIT, nudge, tune } from '../analysis/tune.ts'
import { ask } from '../state/client.ts'
import { bareOf, DEFAULTS, typical, type Scenario } from '../state/scenario.ts'
import { eventKey, model, scenario, set } from '../state/store.ts'
import type { View } from '../state/view.ts'
import { measureWalks, walked, walkNote, walkSwap } from './exits.ts'

/** 千舆数设备的那一晚：6.5 万人，21:40 散 */
const NIGHT = { attendance: 65000, end: 21 * 60 + 40 }
const got = signal<{
    of: string
    people: number
    fits: boolean
    /** 照它算要换的两项：走到各站几米，各站每分钟放多少人 */ use: Pick<Scenario, 'walks' | 'gateAs'>
  } | null>(null),
  doing = signal<string | null>(null)
/** 眼前这一场算好的那个数 */
export const recounted = computed(() => (got.value?.of === eventKey(scenario.value) ? got.value : null))
/** 正在做哪一步；没在算是 null，没算成是一句话 */
export const recounting = computed(() =>
  doing.value === '量' ? (walkNote.value ?? '正在请高德量步行路程') : doing.value,
)
const solve = (s: Scenario) => ask<View>({ kind: 'solve', scenario: s }, 'recount')

/** 人点了才换：这一场的路程和站口都照量出来的，标题、排队、方案跟着重算。默认的那套不变 */
export function useRecount(): void {
  const x = recounted.peek()
  if (!x) return
  used.value = x.use
  set(x.use)
}
const used = signal<Pick<Scenario, 'walks' | 'gateAs'> | null>(null)
/** 眼前这一场正照着高德量的路算 */
export const byAmap = computed(() => !!used.value && scenario.value.gateAs === used.value.gateAs && !!used.value.gateAs)
export const undoRecount = (): void => void set({ walks: undefined, gateAs: undefined })

export async function recount(): Promise<void> {
  const s = bareOf(scenario.peek()),
    of = eventKey(s)
  if (doing.peek()?.startsWith('正在') || doing.peek() === '量' || recounted.peek()) return
  doing.value = '量'
  try {
    await measureWalks()
    const walks = walkSwap(s.venue, walked.peek().get(s.venue)?.meters ?? {}),
      night: Scenario = { ...DEFAULTS, venue: s.venue, ...typical(model.venue(s.venue)), ...NIGHT, walks },
      all = model.gates(night),
      on = TUNED.rows.flatMap((x) => {
        const g = all.find((y) => y.station === x.station)
        return g ? [{ g, seen: x.seen }] : []
      })
    if (Object.keys(walks).length < on.length || on.length < 2) {
      doing.value = '高德这次没给全步行路程，过一会儿再点'
      return
    }
    doing.value = '正在照千舆重定站口'
    const gates = on.map((x) => ({ station: x.g.station, rate: x.g.gatePerMin })),
      seen = on.map((x) => x.seen),
      ran = async (gateAs: Record<string, number>) => {
        const v = await solve({ ...night, gateAs })
        return on.map((x) => v.gates[all.indexOf(x.g)].people)
      },
      first = await tune(gates, seen, ran),
      few = gates[seen.indexOf(Math.min(...seen))],
      rates = first.gateAs ?? Object.fromEntries(gates.map((g) => [g.station, g.rate])),
      r =
        first.after <= FIT
          ? { gateAs: rates, after: first.after }
          : await nudge(gates, seen, { ...rates, [few.station]: few.rate }, few.station, ran),
      v = await solve({ ...s, walks, gateAs: r.gateAs })
    got.value = { of, people: v.totals.strandedAll, fits: r.after <= FIT, use: { walks, gateAs: r.gateAs } }
    doing.value = null
  } catch {
    doing.value = '这次没算成，过一会儿再点'
  }
}
