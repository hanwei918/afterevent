/** 翻着「依据」看鸟巢站口时，地图上画出千舆那晚数设备的四个圈，和推演的占比对着看 */
import { computed, signal } from '@preact/signals'
import { TUNED } from '../analysis/proof.ts'
import { near, open } from './layout.ts'
import { scenario, tab } from './store.ts'

/** 站口周围多少米 */
export const RADIUS = 200
/** 没翻开「依据」，单独在地图上看这四个圈：手机上点「看站口对照」，和重放大模型那一段时 */
export const showSeen = signal(false)
export const seenOn = computed(
  () =>
    near.value &&
    (showSeen.value || (open.value && tab.value === 'basis')) &&
    scenario.value.venue === 'birdnest' &&
    !scenario.value.gateAs,
)
/** 站名 → 千舆和推演各占百分之几 */
export const seenOf = (station: string) => TUNED.rows.find((x) => x.station === station)
