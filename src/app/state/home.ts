/** 「住这里」：看的是哪一站，地图是不是换成了「还能听几首返场」的看法 */
import { batch, computed, effect, signal } from '@preact/signals'
import { amapFor } from '../live/earlier.ts'
import { near, open, small } from './layout.ts'
import { overview, playing, whole } from './playback.ts'
import { facing, model, packs, same, selected, shown } from './store.ts'
import { pickHome, stayOf, staysOf, type Stay, type Whole } from '../analysis/songs.ts'
import type { View } from './view.ts'

/** 地图照「还能听几首返场」上色 */
export const songsOn = signal(false)
/** 自己挑的站，写数据里的原名；没挑过是 null */
const mine = signal<string | null>(null)
/** 没挑过时，每个场馆各放一站。定了就不跟着散场时刻换，不然拖一下就跳到别处 */
const first = new Map<string, string>()

export interface Home {
  /** 站在当前时刻表里的编号，数据里的原名 */
  d: number
  name: string
  stay: Stay
  v: View
  /** 是照当前设定算的；正在重算时，先留着上一次的 */
  fresh: boolean
}
export const home = computed<Home | null>(() => {
  const v = shown.value
  if (!v || !packs.value) return null
  const s = v.scenario,
    S = model.packs.networks[s.service].stations,
    find = (n: string | null | undefined) => S.findIndex((x, d) => x.n === n && v.demand[d] > 0),
    key = `${s.venue}|${s.service}`
  let d = find(mine.value)
  if (d < 0) d = find(first.get(key))
  if (d < 0) {
    d = pickHome(model, v)
    if (d < 0) return null
    first.set(key, S[d].n)
  }
  return { d, name: S[d].n, stay: stayOf(model, v, d, amapFor(v, d)), v, fresh: same(s, facing.value) }
})

const known = new WeakMap<View, Whole>()
/** 全城每个站还能听几首。只在换成这种看法时才算 */
export const stays = computed<Whole | null>(() => {
  const v = songsOn.value ? shown.value : null
  if (!v) return null
  let x = known.get(v)
  if (!x) known.set(v, (x = staysOf(model, v)))
  return x
})

/** 换成这种看法：回到整夜、全城，单子合上 */
export const showSongs = (on = true) =>
  batch(() => {
    if (on) {
      whole()
      near.value = false
      selected.value = -1
      if (!small.peek()) open.value = false
    }
    songsOn.value = on
  })
/** 住哪一站。挑好了就看这一站 */
export const liveAt = (name: string) =>
  batch(() => {
    mine.value = name
    showSongs()
  })

/** 一播放、看某一刻、看站口、抽出单子，都回到原来的看法 */
effect(() => {
  if (songsOn.value && (playing.value || !overview.value || near.value || (open.value && !small.value)))
    songsOn.value = false
})

/** 存成的图上，二维码带着住哪一站：扫开就是这一站还能听几首 */
export const HOME = 'home'
export function readHome(hash: string) {
  const x = /[#&]home=([^&]*)/.exec(hash)
  if (!x) return
  try {
    const n = decodeURIComponent(x[1])
    if (packs.peek()!.networks.weekend.stations.some((s) => s.n === n)) liveAt(n)
  } catch {
    /* 网址被截断了，就当没写 */
  }
}
