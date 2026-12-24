/** 返场再唱一首：点一下晚散五分钟。记着是从哪一场加起的，好说又多了多少人，也好退回去 */
import { computed, signal } from '@preact/signals'
import { clock, curveNow, END_MAX, scenario, set, told, valueAt } from '../state/store.ts'
import type { Scenario } from '../state/scenario.ts'
import { SONG } from './songs.ts'
import { gap } from '../text/text.ts'

export { SONG }
const from = signal<{ of: Scenario; lost: number; songs: number } | null>(null)
/** 高德量回来的路程不算改了场次 */
const key = (s: Scenario) => JSON.stringify({ ...s, rev: 0, walks: 0 })

/** 加唱 n 首以后几点散。提前散的场次，加唱完仍比原定早的，原定时刻还留着 */
const after = (s: Scenario, n: number): Pick<Scenario, 'end' | 'orig'> => {
  const end = s.end + n * SONG
  return { end, orig: s.orig && s.orig > end ? s.orig : undefined }
}

/** 从原来那一场加唱 n 首是哪一场；没在加唱是 null */
export const withSongs = (n: number): Scenario | null => {
  const x = from.value
  return x && encore.value ? { ...x.of, ...after(x.of, n) } : null
}
/** 加唱了几首；别处改了设定，这笔账就不算了。more 是比原来多几个人，跟着标题的数走，标题还没有数就是 null */
export const encore = computed(() => {
  const x = from.value,
    s = scenario.value,
    t = told.value
  if (!x || key({ ...x.of, ...after(x.of, x.songs) }) !== key(s)) return null
  return { back: x.of.end, more: t && gap(x.lost, t.now) }
})
/** 标题上有数，才好说多了多少；已经在加唱的不用等 */
export const canSing = computed(() => scenario.value.end + SONG <= END_MAX && !!(encore.value ?? told.value))

export function sing() {
  if (!canSing.peek()) return
  const s = scenario.peek(),
    on = encore.peek() && from.peek()
  from.value = on ? { ...on, songs: on.songs + 1 } : { of: s, lost: told.peek()!.now, songs: 1 }
  move(after(s, 1))
}
/** 一首一格：唱到第几首，这一首比上一首又多几个人（两头各自取整再相减，曲线还没算到是 null），是不是最贵的一首 */
export interface Song {
  n: number
  end: number
  add: number | null
  on: boolean
  top: boolean
}
export function songsOf(back: number, sung: number, at: (end: number) => number | null, most: number): Song[] {
  const list = Array.from({ length: most }, (_, i) => i + 1)
    .map((n) => ({ n, end: back + n * SONG, was: at(back + (n - 1) * SONG), now: at(back + n * SONG) }))
    .filter((x) => x.end <= END_MAX)
    .map((x) => ({
      n: x.n,
      end: x.end,
      on: x.n <= sung,
      add: x.was == null || x.now == null ? null : gap(x.was, x.now),
    }))
  // 都算到了才说哪一首最贵，免得红字跳来跳去
  const top = list.some((x) => x.add == null) ? 0 : Math.max(...list.map((x) => x.add!))
  return list.map((x) => ({ ...x, top: top > 0 && x.add === top }))
}
export const songs = (most: number): Song[] => {
  const x = encore.value,
    c = curveNow.value
  return x ? songsOf(x.back, from.value!.songs, (t) => valueAt(c, t), Math.max(most, from.value!.songs)) : []
}
/** 首屏第一句：头一首多几个人，前几首里从哪一首起突然贵起来。贵不过三倍、不到 300 人的，不值得抢第一句 */
export function dearest(
  end: number,
  at: (end: number) => number | null,
): { n: number; first: number; add: number; all: number } | null {
  const [one, ...rest] = songsOf(end, 0, at, 3)
  if (one?.add == null || rest.length < 2 || rest.some((x) => x.add == null)) return null
  const x = rest.reduce((a, b) => (b.add! > a.add! ? b : a)),
    sum = [one, ...rest].slice(0, x.n).reduce((a, b) => a + b.add!, 0)
  return x.add! >= 300 && x.add! >= one.add * 3 ? { n: x.n, first: Math.max(0, one.add), add: x.add!, all: sum } : null
}
/** 「返场唱 1 首多 150 人，唱 3 首就多 3,350 人」：说的都是一共多几个人，和提问框里「多唱几首」的答法一样 */
export const dearSay = (x: { n: number; first: number; add: number; all: number }): string =>
  `返场唱 1 首${x.first < 30 ? '几乎不多人' : `多 ${x.first.toLocaleString('zh-CN')} 人`}，唱 ${x.n} 首就多 ${x.all.toLocaleString('zh-CN')} 人`
/** 手机上收成一行 */
export const dearShort = (x: { n: number; first: number; add: number; all: number }): string =>
  `返场唱 1 首${x.first < 30 ? '几乎不多' : `多 ${x.first.toLocaleString('zh-CN')} 人`}，唱 ${x.n} 首多 ${x.all.toLocaleString('zh-CN')} 人`
/** 直接唱到第几首 */
export function singTo(n: number) {
  const x = encore.peek() && from.peek()
  if (!x || n === x.songs) return
  if (n < 1) return unsing()
  from.value = { ...x, songs: n }
  move(after(x.of, n))
}
export function unsing() {
  const x = from.peek()
  from.value = null
  if (x) move(after(x.of, 0))
}
function move(to: Pick<Scenario, 'end' | 'orig'>) {
  set(to)
  clock.value = to.end
}
