/** 放到排队最长的那一刻，镜头推近到站口，停四秒，再拉回全城接着放。
 *  人一碰就交还给人：正在站口就停在站口，还没去就不去了。手机上、少动画的系统上、画得慢的机器上都不走 */
import { batch, effect } from '@preact/signals'
import { near, small, tall, touring } from './layout.ts'
import { beats, clock, overview, playing, slow } from './playback.ts'
import { flowNow, shown } from './store.ts'
import { stage, strayed } from '../ui/MapView.tsx'
import type { View } from './view.ts'

/** 提前几分钟往下落，正好到站口时队伍排到最长 */
const LEAD = 2.4
/** 落下去走多久，和 MapView 里的 FALL 差不多；到了以后停多久，秒 */
const FALL = 1.75,
  STAY = 4
/** 队伍不到这么长，不值得专门去看 */
export const LONG = 500
/** 一帧超过这么多秒，算画得慢 */
export const LIMIT = { frame: 0.045 }

/** 哪一刻、哪个站口排得最长 */
export const crowdest = (v: View) =>
  v.gates.reduce((a, g) => (g.peak > a.peak ? g : a), v.gates[0] ?? { station: -1, people: 0, peak: 0, peakAt: 0 })

const middle = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]
/** 刚才那一下按下去，是把自动推近的镜头停在站口：同一下带出来的点击就别再退回全城 */
let stopped = false
export const justStopped = (): boolean => {
  const x = stopped
  stopped = false
  return x
}
let heard = false,
  seen = false,
  touched = false,
  got = 0,
  peakAt = 0
const end = () => {
  slow.by = null
  got = 0
  touring.value = false
}
/** 有人动手了：在站口的就留在站口，后面归人管 */
const hand = (e?: Event) => {
  touched = true
  if (!touring.peek()) return
  stopped = e?.type !== 'wheel' && !!(e?.target as Element | null)?.closest?.('.map-gate')
  batch(() => {
    near.value = true
    end()
  })
}
const EVENTS = ['pointerdown', 'wheel', 'keydown'] as const

effect(() => {
  if (!playing.value) {
    if (heard) for (const e of EVENTS) removeEventListener(e, hand, true)
    heard = false
    end()
    return
  }
  seen = touched = false
  heard = true
  for (const e of EVENTS) addEventListener(e, hand, { capture: true, passive: true })
})
effect(() => {
  const t = clock.value
  if (!playing.value || overview.value) return
  if (touring.peek()) {
    if (t < peakAt) return
    got ||= performance.now()
    if (performance.now() - got >= STAY * 1000) end()
    return
  }
  const v = shown.peek(),
    top = v && crowdest(v)
  if (seen || touched || !top || top.peak < LONG || t < top.peakAt - LEAD) return
  seen = true
  if (
    t > top.peakAt ||
    near.peek() ||
    small.peek() ||
    tall.peek() ||
    strayed.peek() ||
    !flowNow.peek() ||
    !stage?.grounded ||
    beats.length < 12 ||
    middle(beats) > LIMIT.frame ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return
  peakAt = top.peakAt - 0.1
  // 落下去的一路上队伍越排越长；到了就慢慢走，人数停在最长的那个数上
  slow.by = (x) => (x < peakAt ? LEAD / FALL : 0.04)
  touring.value = true
})
