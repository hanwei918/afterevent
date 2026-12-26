/** 时间轴和播放。overview 为真时，地图和右上角显示整夜的结果；一播放或拖动时间轴，就换成「此刻」 */
import { computed, signal } from '@preact/signals'
import { model, scenario, shown } from './store.ts'
import { clock as hm } from '../../engine/network.ts'
import { storyOf } from '../text/story.ts'
import { about } from '../text/text.ts'
import type { View } from './view.ts'

export const clock = signal(22 * 60 + 30)
export const playing = signal(false)
export const overview = signal(true)
const ended = signal<View | null>(null)
/** 眼前这份结果刚从头到尾放完一遍：时间轴上给下一步。换了设定、又去看某一刻，就不算了 */
export const done = computed(() => overview.value && !!ended.value && ended.value === shown.value)
/** 看此刻时的那句字幕 */
export const caption = computed(() => {
  const v = shown.value
  if (overview.value || !v) return null
  const t = clock.value + 0.01,
    b = storyOf(model, v).beats
  const i = b.findIndex((x) => x.at > t),
    now = i < 0 ? b[b.length - 1] : b[i - 1]
  if (!now) return null
  // 停在离上一件事几分钟以外：说眼前这一分钟的数，不留着旧的那句
  if (playing.value || i < 0 || t - now.at <= 4) return now.text
  const k = Math.min(v.waiting.length - 1, Math.max(0, Math.floor(t - v.t0))),
    wait = v.waiting[k],
    lost = v.strandedCum[k]
  if (wait < 100 && lost < 20) return now.text
  return `${hm(Math.floor(t))}，排队和候车的约 ${about(wait)} 人，已经赶不上的约 ${about(lost)} 人。`
})

/** 放完后最后一句停几秒，再回到整夜 */
const HOLD = 3.2
/** 镜头推近时走得慢些：每秒走几分钟；不管的时候是 null，见 tour.ts */
export const slow: { by: ((t: number) => number) | null } = { by: null }
/** 最近二十几帧各隔多少秒：画得慢的机器，镜头不自己动 */
export const beats: number[] = []
let raf = 0,
  last = 0,
  held = 0
export function play(on: boolean) {
  playing.value = on
  cancelAnimationFrame(raf)
  const v = shown.peek()
  if (!on || !v) {
    playing.value = false
    return
  }
  const st = storyOf(model, v)
  if (overview.peek() || clock.peek() >= st.to || clock.peek() < st.from) clock.value = st.from
  overview.value = false
  held = 0
  beats.length = 0
  last = performance.now()
  const tick = (now: number) => {
    const dt = Math.min(0.25, Math.max(0, now - last) / 1000)
    if (beats.push(dt) > 24) beats.shift()
    last = now
    if (clock.peek() >= st.to) {
      held += dt
      if (held >= HOLD) {
        whole()
        ended.value = shown.peek()
        return
      }
    } else clock.value = Math.min(st.to, clock.peek() + dt * (slow.by ?? st.speed)(clock.peek()))
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
}
/** 回到整夜的结果 */
export function whole() {
  cancelAnimationFrame(raf)
  playing.value = false
  overview.value = true
  ended.value = null
  clock.value = scenario.peek().end
}
/** 看某一刻 */
export function moment(t: number) {
  play(false)
  overview.value = false
  clock.value = t
}
