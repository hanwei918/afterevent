/** 「不做安排」里已经算进去的一件事：地铁散场时照惯例加密。这不是白来的，要先和地铁说定撑到几点。
 *  这里把它单独拎出来：一列不加剩多少人；多撑 10 分钟剩多少人；临时晚散、加密还照原来的钟点收，剩多少人 */
import { clock as hm } from '../../engine/network.ts'
import { bareOf, rushTo, type Model, type Scenario } from '../state/scenario.ts'
import { about } from '../text/text.ts'

/** 多撑几分钟、晚散几分钟 */
export const TEN = 10
export interface Dense {
  /** 照现在这套安排，还剩多少人 */
  now: number
  /** 加密撑到几点；再撑也没有车可加了，就是一直到末班，是 null */
  until: number | null
  /** 地铁为这一场多开几列 */
  trains: number
  /** 一列都不加，剩多少人 */
  none: number
  /** 多撑 10 分钟，剩多少人 */
  more: number
  /** 晚散 10 分钟，加密仍照原来的钟点收，剩多少人；加密跟着往后挪，剩 shift */
  hold: number
  shift: number
  /** 照高德千舆定过放行速度的站口，换回一般车站的速度，剩多少人；附近没有这样的站口就没有 */ loose?: number
}
/** 放行速度照高德千舆定过的站口 → 不照它定的话，一般车站每分钟放多少人 */
export const TUNED: Record<string, number> = { 奥体中心: 167 }
/** 附近照千舆定过、比一般车站放得慢的站口 */
export const tunedOf = (model: Model, s: Pick<Scenario, 'venue' | 'gateAs'>): string[] =>
  // 换成自己那场定的，就不再拿我们定的来比
  s.gateAs
    ? []
    : model.venue(s.venue).access.flatMap((a) => (a.gatePerMin < (TUNED[a.station] ?? 0) ? [a.station] : []))
/** 临时晚散 k 分钟，加密还照原来的钟点收 */
export const heldBack = (s: Scenario, k: number): Scenario => ({
  ...s,
  end: s.end + k,
  rushMin: Math.max(0, s.rushMin - k),
})

/** tick：每算完一个数让出一次，返回 true 就停下不算。没有加密的场次是 null */
export async function dense(model: Model, s0: Scenario, tick: () => Promise<boolean>): Promise<Dense | null> {
  const on = model.rushOf(s0)
  if (!on.length) return null
  const s = model.locked(s0),
    out: number[] = []
  for (const x of [
    s,
    { ...s, rushMin: 0 },
    { ...s, rushMin: s.rushMin + TEN },
    heldBack(s, TEN),
    { ...s, end: s.end + TEN },
  ]) {
    out.push(model.left(x))
    if (await tick()) return null
  }
  const [now, none, more, hold, shift] = out,
    tuned = tunedOf(model, s)
  return {
    now,
    // 另外请了多撑的，说定到几点就写几点，和单子上对得上
    until: !s.rushMore && Math.abs(more - now) < TEN ? null : s.end + rushTo(s),
    trains: on.reduce((a, x) => a + x.each.reduce((b, y) => b + y, 0), 0),
    none,
    more,
    hold,
    shift,
    ...(tuned.length && {
      loose: model.left({ ...s, gateTo: { ...s.gateTo, ...Object.fromEntries(tuned.map((x) => [x, TUNED[x]])) } }),
    }),
  }
}

/** 差得出来才说：不到 50 人的不提 */
export const matters = (d: Dense | null | undefined): d is Dense => !!d && d.none - d.now >= 50
/** 「加密到 23:00」「一直加密到末班」 */
export const untilText = (d: Pick<Dense, 'until'>): string =>
  d.until == null ? '一直加密到末班' : `加密到 ${hm(d.until)}`
/** 「怎么办」里那一句：这个数靠的是什么，多撑一会儿值多少 */
export function denseSay(d: Dense): string {
  const less = d.now - d.more
  return `这个数已经算进地铁散场时照惯例加密的 ${d.trains} 列车，${d.until == null ? '一直加到末班' : `撑到 ${hm(d.until)}`}；一列不加，约 ${about(d.none)} 人赶不上。${
    d.until != null && less >= 50
      ? `加密多撑 10 分钟，到 ${hm(d.until + TEN)}，就剩约 ${about(d.more)} 人，也要地铁答应。`
      : ''
  }`
}
/** 做了安排以后，要是地铁一列不加，剩多少人 */
export const withoutDense = (model: Model, s: Scenario): number | undefined =>
  model.rushOf(bareOf(s)).length ? model.left({ ...model.locked(s), rushMin: 0 }) : undefined
