/** 高德此刻的路况铺不铺在地图上。第一次派了接驳车、复核完，自己打开一次；人关掉以后不再自己开。
 *  播放和看某一刻时先收起来：那是散场那一夜，不是现在 */
import { batch, computed, effect, signal } from '@preact/signals'
import { clock as hm } from '../../engine/network.ts'
import { clockNow } from '../live/amap.ts'
import { amapState, backdrop, traffic } from '../map/amap.ts'
import { overview } from './playback.ts'
import { recheck } from '../live/recheck.ts'

/** 高德多久换一次路况，毫秒。写在图例上的时刻跟着换 */
const EVERY = 180e3
const wish = signal(false),
  at = signal(0)
let once = false
export const canTraffic = computed(() => amapState.value.on === 'on' && backdrop.value === 'amap')
/** 按钮按下去没有 */
export const trafficOn = computed(() => wish.value && canTraffic.value)
export const setTraffic = (on: boolean) =>
  batch(() => {
    once = true
    if (on) backdrop.value = 'amap'
    wish.value = on
  })
/** 「高德此刻路况，18:29」；没铺着就是 null */
export const trafficSay = computed(() => (traffic.value && at.value ? `高德此刻路况，${hm(at.value)}` : null))
effect(() => {
  const x = recheck.value
  if (!once && x && !x.busy && x.r && canTraffic.value) setTraffic(true)
})
effect(() => {
  traffic.value = trafficOn.value && overview.value
})
effect(() => {
  if (!traffic.value) return
  const now = () => (at.value = clockNow())
  now()
  const t = setInterval(now, EVERY)
  return () => clearInterval(t)
})
