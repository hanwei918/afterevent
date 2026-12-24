/** 剩下那些赶不上的人怎么回：请高德查的夜班公交和打车费，合成一句。
 *  没接高德、还没查到是 null。只留在内存里；结论可以写进单子，带上几点查的 */
import { signal } from '@preact/signals'
import { about } from '../text/text.ts'

export const rideHome = signal<{
  /** 哪一套安排的，和 recheck.ts 的 nightKey 对得上才算数 */ of: string
  /** 几点查的 */ at: number
  /** 句末不带句号，也不带查询时刻 */ say: string
} | null>(null)

/** 一个片区半夜怎么回 */
export interface Ride {
  name: string
  /** 坐哪几路车；null 是没有走得成的 */ lines: string | null
  /** 打车约多少元；0 是高德没给 */ taxi: number
  /** 没查成 */ error?: string
}

/** 最多点名几个片区，再多就写「等几个片区」 */
const NAMED = 3
const names = (xs: Ride[]): string => {
  const say = xs
    .slice(0, NAMED)
    .map((x) => x.name)
    .join('、')
  return `${/^[\dA-Z]/.test(say) ? ' ' : ''}${say}${xs.length > NAMED ? `等 ${xs.length} 个片区` : ''}`
}
/** 打车约多少元。有一个没给就不说：说了范围，读的人会以为都在里面 */
const fare = (xs: Ride[]): string => {
  const all = xs.map((x) => x.taxi).sort((a, b) => a - b)
  if (!all.length || all[0] <= 0) return ''
  const [low, high] = [about(all[0]), about(all[all.length - 1])]
  return `，打车约 ${low === high ? low : `${low} 到 ${high}`} 元`
}
/** 名字里带「夜」的才叫夜班车，收车晚的普通公交照实叫公交 */
const kind = (xs: Ride[]): string => (xs.every((x) => /夜/.test(x.lines!)) ? '夜班车' : '公交')

/** 首屏一句：「人最多的 5 个片区，4 个 23:30 以后没有走得成的公交，打车约 110 到 200 元」 */
export function rideHead(rows: Ride[], from: string): string | null {
  const ok = rows.filter((x) => !x.error),
    none = ok.filter((x) => !x.lines)
  if (!ok.length) return null
  if (!none.length) return `赶不上的人最多的 ${ok.length} 个片区，${from} 以后都还有${kind(ok)}`
  return `赶不上的人最多的 ${ok.length} 个片区，${none.length === ok.length ? '' : `${none.length} 个`}${from} 以后没有走得成的公交${fare(none)}`
}
/** 「剩下的人里，去甲、乙，23:30 以后没有走得成的公交，打车约 150 到 200 元；丙还有夜班车」。
 *  一个都没查成是 null，没查成的片区不提。没采用对策时，who 写「赶不上的人里」 */
export function rideSay(rows: Ride[], from: string, who = '剩下的人里'): string | null {
  const ok = rows.filter((x) => !x.error),
    none = ok.filter((x) => !x.lines),
    some = ok.filter((x) => x.lines)
  if (!ok.length) return null
  if (!none.length) return `${who}，去${names(some)}，${from} 以后还有${kind(some)}`
  const taxi = `${who}，去${names(none)}，${from} 以后${none.length > 1 && !some.length ? '都' : ''}没有走得成的公交${fare(none)}`
  return some.length ? `${taxi}；${names(some).trim()}还有${kind(some)}` : taxi
}
