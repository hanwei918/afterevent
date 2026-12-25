/** 翻着「依据」看鸟巢站口时，地图上画出千舆那晚数设备的四个圈，和推演的占比对着看 */
import { computed, effect, signal } from '@preact/signals'
import { TUNED } from '../analysis/proof.ts'
import { near, open } from './layout.ts'
import { scenario, tab } from './store.ts'

/** 站口周围多少米 */
export const RADIUS = 200
/** 没翻开「依据」，单独在地图上看这四个圈：点「看站口对照」，和重放大模型那一段时 */
export const showSeen = signal(false)
export const seenOn = computed(
  () =>
    near.value &&
    (showSeen.value || (open.value && tab.value === 'basis')) &&
    scenario.value.venue === 'birdnest' &&
    !scenario.value.gateAs,
)
/** 看对照时拨到「不照千舆」：牌子和标题换成四个站都当一般车站推出来的。只是演示，不改这一场的设定 */
export const loose = signal(false)
effect(() => {
  if (!showSeen.value || !seenOn.value) loose.value = false
})
/** 站名 → 千舆和推演各占百分之几；差到 10 个百分点算对不上 */
export const seenOf = (station: string) => {
  const r = TUNED.rows.find((x) => x.station === station)
  if (!r) return null
  const ours = loose.value ? r.plain : r.ours
  return { seen: r.seen, ours, off: Math.abs(ours - r.seen) >= 10 }
}
