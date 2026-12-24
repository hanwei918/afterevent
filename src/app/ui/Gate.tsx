/** 地图上场馆名旁边的按钮：落到场馆边上看站口，再回到全城。网址里带 look=gate，打开就是近景。
 *  接了高德，近景的图例里再列出每个站走得最近的是哪个口 */
import { useEffect } from 'preact/hooks'
import { signal } from '@preact/signals'
import type { Ref } from 'preact'
import { stayText, type Sign } from '../map/near.ts'
import { crestOf } from '../map/gate.ts'
import { clock, moment, overview, playing, whole } from '../state/playback.ts'
import { canQuery } from '../../amap/config.ts'
import { config } from '../live/amap.ts'
import { doorList, doorNote } from '../live/exits.ts'
import { down, near, open, touring } from '../state/layout.ts'
import { RADIUS, seenOn } from '../state/seen.ts'
import { justStopped } from '../state/tour.ts'
import { hm, scenario, selected, shown } from '../state/store.ts'
import { placeText } from '../text/text.ts'

/** 从整夜的结果点进来时，时钟拨到了几点。看完没动过，出去还是整夜 */
let jumped: number | null = null
export function look(on: boolean) {
  if (on === near.peek() || !shown.peek()) return
  if (!on && clock.peek() === jumped && !playing.peek()) whole()
  jumped = null
  near.value = on
}
/** 落在站口时让钟自己往前走 min 分钟，人和车跟着动；有人拖了时间轴、按了播放就不再管 */
export function roll(min: number) {
  if (clock.peek() === jumped && !overview.peek() && !playing.peek()) moment((jumped += min))
}
/** 镜头挑好了角度，拍进来的是 doors 这几个口。正看着整夜的话，落下去的一路上钟从散场走到它们排得最长的那一刻，
 *  人就一路从看台里出来。回一个函数，落到几成调一次；不用拨钟时什么也不回 */
export function arrive(doors: number[]): ((share: number) => void) | undefined {
  const v = shown.peek()
  if (!v || playing.peek() || !(overview.peek() || clock.peek() === jumped)) return
  const to = crestOf(v, doors),
    from = overview.peek() ? Math.min(to, v.scenario.end) : clock.peek()
  moment((jumped = from))
  return (share) => {
    // 路上有人拖了时间轴、按了播放，就不再管
    if (clock.peek() === jumped && !overview.peek() && !playing.peek()) moment((jumped = from + (to - from) * share))
  }
}

/** 画布上的站牌，读屏软件看不见，写成字再放一份。播放时每一帧都在变，停下来才更新 */
const told = signal<string[]>([])
let timer: ReturnType<typeof setTimeout> | undefined
export function say(signs: Sign[], stay: number) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const xs = near.peek()
      ? [
          stayText(stay),
          ...signs.map((x) => [x.name, x.count, ...x.notes.map((n) => n.text)].filter(Boolean).join('，')),
        ]
      : []
    if (xs.join() !== told.peek().join()) told.value = xs.filter(Boolean)
  }, 250)
}

export function Gate({ at }: { at: Ref<HTMLButtonElement> }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !open.peek() && selected.peek() < 0 && !(e.target instanceof HTMLInputElement))
        look(false)
    }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [])
  if (!shown.value) return null
  return (
    <>
      <button class="map-gate" ref={at} aria-pressed={down.value} onClick={() => justStopped() || look(!near.peek())}>
        {touring.value ? '停在这里' : near.value ? '看全城' : '看站口'}
      </button>
      {told.value.length > 0 && (
        <ul class="map-say">
          {told.value.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
    </>
  )
}

/** 近景图例里的一块：每个站走得最近的口，和第二近的。没接高德就没有这一块 */
export function Exits() {
  if (seenOn.value)
    return (
      <p class="lg-exits">
        圈是站口周围 {RADIUS} 米。高德千舆数到 2026 年 11 月 7
        日散场后到过这里的设备，写的是四个站各占多少；推演按那一场算。
      </p>
    )
  const x = doorList.value,
    note = doorNote.value
  if (!near.value || !canQuery(config.value)) return null
  if (!x) return note?.venue === scenario.value.venue ? <p class="lg-exits">{note.text}。</p> : null
  return (
    <div class="lg-exits">
      <p>从{x.from}走到最近的站口</p>
      <dl>
        {Object.entries(x.of).map(([station, d]) => (
          <div key={station}>
            <dt>{placeText(station)}</dt>
            <dd>
              {d.main}
              {x.far[station] > 0 && ` ${Math.round(x.far[station] / 10) * 10} 米`}
              {d.next && <small>，其次 {d.next}</small>}
            </dd>
          </div>
        ))}
      </dl>
      <p>高德 {hm(x.at)} 现查，开哪几个口看车站公告</p>
    </div>
  )
}
