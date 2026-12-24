/** 高德给的末班比我们算的早时，照更早的走：写给人看的时刻换成它的，再按它折算这几处会多几个人赶不上。
 *  标题的人数仍按我们的时刻表算，多出来的另写一句。查到的只在内存里 */
import { edges, heed, lastOf, type Last } from '../analysis/last.ts'
import { base, model } from '../state/store.ts'
import { checked, exits } from './live.ts'
import { about } from '../text/text.ts'
import { moreIf, type View } from '../state/view.ts'

/** 高德早几分钟。不早、没法比，都是 0；高德没算公告的延时，那也不算它早 */
export const earlyBy = (e: { ours: number; amap: number | null; told?: number | null }): number =>
  e.amap == null || e.ours < 0 || e.told != null ? 0 : Math.max(0, e.ours - e.amap)

/** 这个片区高德核过而且更早，照它最晚几点走出场馆；没核过、不早、或者眼前这套延了末班，是 null */
export function amapFor(v: View, d: number): number | null {
  const x = checked.value.get(d),
    b = base.value
  if (!x || x.error || !b) return null
  const e = exits(x)
  // 高德按平常的末班给；给这条线延了时，它不知道，不能拿来往早里改
  return earlyBy(e) > 0 && lastOf(model, v, d).strict === lastOf(model, b, d).strict ? e.amap : null
}
/** 写在片区卡上的几个时刻。was 是换之前我们自己算的；没换是 null */
export function heeded(v: View, d: number): Last & { was: Last | null } {
  const own = lastOf(model, v, d),
    amap = amapFor(v, d),
    x = amap == null ? own : heed(own, amap)
  if (x === own) return { ...own, was: null }
  const plan = x.at !== own.at && x.at >= 0 ? model.journey(v.scenario, d, x.at) : null
  return { ...x, plan: plan?.legs.length ? plan : own.plan, was: own }
}
/** 表格里只要两个时刻；by 是照高德换过 */
export function heededEdges(v: View, d: number): { at: number; sure: number; by: boolean } {
  const amap = amapFor(v, d)
  if (amap == null) return { ...edges(model, v, d), by: false }
  const own = lastOf(model, v, d),
    { at, sure } = heed(own, amap)
  return { at, sure, by: at !== own.at }
}

/** 照高德的走，这个片区再多几个人赶不上；没核过、不早，是 0 */
export function moreAt(v: View, d: number): number {
  const amap = amapFor(v, d)
  return amap == null ? 0 : moreIf(v, d, lastOf(model, v, d).strict - amap)
}
/** 核过的几处加起来。一处更早的都没有，是 null */
export function moreAll(v: View): number | null {
  const ds = [...checked.value.keys()].filter((d) => amapFor(v, d) != null)
  return ds.length ? ds.reduce((n, d) => n + moreAt(v, d), 0) : null
}
/** 「照高德的走，这几处再多约 90 人赶不上」 */
export const moreSay = (n: number, one = false): string =>
  n < 10 ? '照高德的走，人数几乎不变' : `照高德的走，${one ? '这一处' : '这几处'}再多约 ${about(n)} 人赶不上`

/** 首屏那一句：几个片区高德更早，早得最多的是哪几个，照它走会多几个人。前面接「几点请高德现查了」 */
export function earlierSay(rows: { name: string; ours: number; amap: number }[], more: number | null = null): string {
  const n = rows.length,
    early = rows.filter((x) => x.amap < x.ours),
    head = `${n} 个片区最晚几点出场`
  if (!early.length) {
    const late = Math.max(0, ...rows.map((x) => x.amap - x.ours))
    return `${head}，${late ? `没有比我们早的，最多晚 ${late} 分钟，照我们的走` : '和我们算的一分钟不差'}`
  }
  const most = Math.max(...early.map((x) => x.ours - x.amap)),
    top = early.filter((x) => x.ours - x.amap === most).map((x) => x.name),
    then = more == null ? '照更早的走' : moreSay(more, early.length === 1),
    who = `${top.slice(0, 2).join('、')}${top.length > 2 ? `等 ${top.length} 个` : ''}`
  return early.length === 1
    ? `${head}，${who}高德早 ${most} 分钟；${then}`
    : `${head}，${early.length === n ? '都' : `${early.length} 个`}比我们早，最多早 ${most} 分钟；${then}`
}
