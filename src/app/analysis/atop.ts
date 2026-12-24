/** 已经定了一套安排，再求地铁延一条线，还能少几人。和「怎么办」页「再请××延时」同一个算法：
 *  拿现在这套当底，先不算接驳车挑出最有希望的三条，再带着车各算一遍；只延一头就够的，不求两头 */
import { extMax } from './recommend.ts'
import { bareOf, lineBar, withLine, type Model, type Scenario } from '../state/scenario.ts'

/** 一条线最多延到两小时 */
const MOST = 120
/** 问哪条最没用时，算几条 */
const WORST = 8
export interface More {
  line: string
  /** 现在这套里，它已经延了几分钟；没延是 0 */
  had: number
  /** 再延完一共几分钟 */
  minutes: number
  /** 只延第几个方向；两头都延的没有 */
  dir?: number
  /** 比现在这套再少几人；反而多了是负数 */
  saved: number
  /** 比现在这套再多开几列车 */
  trains: number
}
export interface Atop {
  /** 照现在这套还剩几人 */
  base: number
  /** 问到的那几条，按再少几人排好 */
  asked: More[]
  /** 最管用的那条；哪条都帮不上是 null */
  best: More | null
}
/** 默认再延几分钟：和那一页一样，后半夜散场的延两小时 */
export const moreMin = (s: Scenario): number => (extMax(bareOf(s)) > 60 ? MOST : 30)

/** lines 是点名要问的几条；worst 是问「哪条最没用」：从最没希望的里头挑几条算。
 *  tick：每试一条让出一次，返回 true 就停下，结果是 null */
export async function atop(
  model: Model,
  s: Scenario,
  minutes: number,
  lines: string[] = [],
  worst = false,
  tick: () => Promise<boolean> = async () => false,
): Promise<Atop | null> {
  const bare = { ...s, buses: 0 },
    base = model.left(s),
    was = model.left(bare),
    bar = lineBar(was),
    had = (l: string) => s.extend[l] ?? 0,
    add = (l: string, dir?: number) => withLine(s, l, Math.min(MOST, had(l) + minutes), dir)
  /** 在现在这套上延这条。已经在延的照原来的方向接着延，不把另一头退掉 */
  const more = (l: string): More => {
    const both = model.left({ ...s, ...add(l, s.oneWay?.[l]) }),
      dir = had(l) ? s.oneWay?.[l] : [0, 1].find((d) => model.left({ ...s, ...add(l, d) }) - both < Math.max(1, bar)),
      x = { ...s, ...add(l, dir) }
    return {
      line: l,
      had: had(l),
      minutes: x.extend[l],
      ...(dir != null && { dir }),
      saved: base - model.left(x),
      trains: model.extras(x) - model.extras(s),
    }
  }
  const all = model.packs.networks[s.service].lines.map((l) => l.n).filter((l) => had(l) < MOST),
    /** 不算车，各条线最多有几人用得上，从多到少 */
    tries = all
      .map((l) => ({ l, most: model.atMost(bare, { ...bare, ...add(l, s.oneWay?.[l]) }) }))
      .sort((a, b) => b.most - a.most),
    asked: More[] = []
  for (const l of worst ? tries.slice(-WORST).map((x) => x.l) : lines.filter((x) => all.includes(x))) {
    asked.push(more(l))
    if (await tick()) return null
  }
  asked.sort((a, b) => b.saved - a.saved)
  // 不算车的时候一条条试：从最有希望的试起，剩下的追不上就停
  const got: { l: string; v: number }[] = []
  let low = Infinity
  for (const x of tries) {
    if (x.most < 1 || x.most + bar < was - low) break
    const v = model.left({ ...bare, ...add(x.l, s.oneWay?.[x.l]) })
    got.push({ l: x.l, v })
    low = Math.min(low, v)
    if (await tick()) return null
  }
  got.sort((a, b) => a.v - b.v)
  let best: More | null = null
  for (const { l } of s.buses ? got.slice(0, 3) : got.slice(0, 1)) {
    const x = asked.find((y) => y.line === l) ?? more(l)
    if (!best || x.saved > best.saved) best = x
    if (await tick()) return null
  }
  // 点名问的里头有更管用的，就是它
  for (const x of asked) if (!best || x.saved > best.saved) best = x
  return { base, asked, best: best && best.saved >= 1 ? best : null }
}
