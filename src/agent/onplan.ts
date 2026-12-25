/** 定了安排以后再问延线：照现在这套往下算，再延一条线还能少几人。数和「怎么办」页「再请××延时」是同一个算法出的 */
import { atop, moreMin, type Atop, type More } from '../app/analysis/atop.ts'
import { askSay, busesOf, EARLY, FEW, SOON, type Moves } from '../app/analysis/moves.ts'
import { readyOf } from '../app/state/ready.ts'
import { bareOf, lineBar, sooner, type Scenario } from '../app/state/scenario.ts'
import { about, lineText } from '../app/text/text.ts'
import { clock as hm } from '../engine/network.ts'
import { leftText, lineName, measures, same, setting, type Ctx, type ToolResult } from './tools.ts'

/** 少不到这么多人的，算帮不上忙 */
const LITTLE = 10

/** 「21:50 散场、20 辆接驳车」 */
const planText = (c: Ctx, s: Scenario): string =>
  [`${hm(s.end)} 散场`, ...measures(c, s).slice(sooner(s) ? 1 : 0)].join('、')

/** 「怎么办」页比出来的三招，且现在这套正好是页上那两样都采用：再求哪条线、值不值得，照页上的说 */
function pageOf(c: Ctx, s: Scenario): Moves | null {
  const m = c.panel?.() ?? readyOf(bareOf(s))?.moves
  if (!m || m.wait || m.n < SOON || !m.mine.length) return null
  const on =
    sooner(s) === (m.mine.includes('early') ? EARLY : 0) &&
    s.buses === (m.mine.includes('bus') ? busesOf(m) : 0) &&
    !Object.values(s.extend).some((x) => x > 0) &&
    !s.specials &&
    !s.lane &&
    !Object.values(s.gateTo ?? {}).some((x) => x > 0)
  return on ? m : null
}

/** a 里的 line 已经是数据里的原名；moved 是这一句里顺带换了场次 */
export async function onPlan(
  c: Ctx,
  a: { minutes?: number; line?: string; lines?: string[]; least?: boolean },
  moved: boolean,
): Promise<ToolResult> {
  const s = c.event,
    m = Math.round(a.minutes ?? moreMin(s)),
    some = a.line ? [a.line] : [...new Set((a.lines ?? []).map((l) => lineName(c, l)))]
  const r = await c.run<Atop>({ kind: 'atop', scenario: s, minutes: m, lines: some, worst: a.least }, 'agent-atop'),
    full = some.filter((l) => !r.asked.some((x) => x.line === l)),
    plan = planText(c, s),
    way = (x: Pick<More, 'line' | 'dir'>) =>
      x.dir == null ? lineText(x.line) : c.model.extendName({ ...s, oneWay: { [x.line]: x.dir } }, x.line),
    lead = `${moved ? `${setting(c, s, false)}。` : ''}照现在这套（${plan}）${
      r.base < 20 ? `，${leftText(r.base)}` : `还剩约 ${about(r.base)} 人赶不上`
    }。`,
    less = (x: More) => (x.saved < LITTLE ? '几乎不能再减少人数' : `再少约 ${about(x.saved)} 人`),
    fleet = (x: More) => (x.saved < LITTLE ? '' : `，要多开 ${x.trains} 列车`)
  const data = {
    stranded_with_plan: Math.round(r.base),
    lines: (r.best && !r.asked.includes(r.best) ? [...r.asked, r.best] : r.asked).map((x) => ({
      line: x.line,
      ...(x.dir != null && { direction: c.model.wayText(s.service, x.line, x.dir) }),
      minutes: x.minutes,
      saved: Math.round(x.saved),
      extra_trains: x.trains,
    })),
  }
  if (r.base < 50) return { text: `${lead}用不着再延哪条线。`, data }
  /** 哪条最多。问的就是它时不再报一遍 */
  const top = (one?: string): string =>
    !r.best || r.best.saved < LITTLE
      ? '哪条线再延都几乎不能再减少人数。'
      : r.best.line === one
        ? '各条线里它最管用。'
        : `最多的是${way(r.best)}，${less(r.best)}${fleet(r.best)}。`
  /** 值不值得去求：页上换假设算过的才说 */
  const worth = (): string => {
    const p = pageOf(c, s)
    if (!p?.ask || !r.best || m !== p.ask.minutes) return ''
    const name = c.model.extendName({ ...s, ...p.ask.set }, p.ask.name),
      why = askSay(p, name).why
    if (p.ask.name === r.best.line) return why
    // 照默认假设最多的那条，换一组假设常常就不是它了：页上写的是换着假设算更常管用的那条
    return p.ask.name === a.line
      ? `可换着假设算，${lineText(a.line)}比它更常管用。${why}`
      : `可换着假设算，比它更常管用的是${name}，照默认假设${p.more < LITTLE ? '却几乎不能再减少人数' : `只再少约 ${about(p.more)} 人`}。${why}`
  }
  if (a.least) {
    const low = [...r.asked].reverse(),
      none = low.filter((x) => x.saved < LITTLE)
    return {
      text: `${lead}只再延一条线 ${m} 分钟，最不划算的有${
        none.length
          ? `${none
              .slice(0, 6)
              .map((x) => lineText(x.line))
              .join('、')}，几乎不能再减少人数`
          : low
              .slice(0, 3)
              .map((x) => `${way(x)}（${less(x)}）`)
              .join('、')
      }。${top()}这一场的设定没有动。`,
      data,
    }
  }
  const add = (x: More) => (x.had ? `${lineText(x.line)}已经延了 ${x.had} 分钟，再加 ${x.minutes - x.had} 分钟，` : '')
  if (a.line) {
    const x = r.asked[0]
    if (!x) return { text: `${lead}${lineText(a.line)}已经延满两小时，不能再延。${top()}`, data }
    return {
      text: `${lead}${add(x) || `再延${way(x)} ${m} 分钟，`}${less(x)}${fleet(x)}。${top(a.line)}${worth()}`,
      data,
    }
  }
  if (some.length) {
    const [x, y] = r.asked
    return {
      text: `${lead}只再延其中一条：${[...r.asked.map((k) => `${add(k) || `${way(k)}延 ${m} 分钟，`}${less(k)}`), ...full.map((l) => `${lineText(l)}已经延满两小时`)].join('；')}。${
        !x || x.saved < lineBar(r.base)
          ? '这几条都不值得去求。'
          : y
            ? same(x.saved, y.saved)
              ? '两条差不多。'
              : `先谈${lineText(x.line)}。`
            : ''
      }${r.best && r.best.line !== x?.line ? top() : ''}这一场的设定没有动。`,
      data,
    }
  }
  return {
    text: `${lead}${!r.best || r.best.saved < LITTLE ? '' : `只再延一条线 ${m} 分钟，`}${top()}${r.base < FEW ? '剩下的人散在很多方向，帮他们约车就行。' : worth()}`,
    data,
  }
}
