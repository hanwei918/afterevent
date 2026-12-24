/** 「几点散场，留下多少人」这条曲线上的几个读数。网页和问答共用，免得两处说法不同 */
/** rough：还没真算到，先用两边连线顶着，只画形状不报数字 */
export type CurvePoint = { end: number; stranded: number; rough?: boolean }
export const STEP = 5
/** 曲线的横轴范围 */
export const CURVE = { from: 20 * 60 + 30, to: 24 * 60 + 30, step: STEP }

/** 某一时刻的值，线性插值；两头还没真算到时是 null */
export function valueAt(c: CurvePoint[], end: number): number | null {
  if (!c.length || end < c[0].end || end > c[c.length - 1].end) return null
  if (c.length < 2) return c[0].stranded
  const i = Math.min(c.length - 2, Math.max(0, Math.floor((end - c[0].end) / STEP)))
  const a = c[i],
    b = c[i + 1]
  if (a.end === end) return a.rough ? null : a.stranded
  if (b.end === end) return b.rough ? null : b.stranded
  if (a.rough || b.rough) return null
  return a.stranded + ((b.stranded - a.stranded) * (end - a.end)) / (b.end - a.end)
}
/** 涨得最快的一段：不止十分钟时，把涨幅差不多的相邻时段并在一起。rate 是每拖一分钟多几个人 */
export function steepestOf(c: CurvePoint[]): { from: number; to: number; rate: number } | null {
  let k = -1,
    top = 0
  for (let i = 0; i + 2 < c.length; i++) {
    const add = c[i + 2].stranded - c[i].stranded
    if (add > top) {
      top = add
      k = i
    }
  }
  if (k < 0) return null
  const near = (i: number) => i >= 0 && i + 2 < c.length && c[i + 2].stranded - c[i].stranded >= top * 0.9
  let a = k,
    b = k
  while (near(a - 1)) a--
  while (near(b + 1)) b++
  return { from: c[a].end, to: c[b + 2].end, rate: (c[b + 2].stranded - c[a].stranded) / (c[b + 2].end - c[a].end) }
}
