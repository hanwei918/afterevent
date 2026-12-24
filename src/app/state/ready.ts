/** 五个场馆默认场次的结论，提前算好写在网页里，打开和换场馆时不用等。
 *  后台照样从头算一遍，算完换成现算的。数字变了就重出一份：npm run ready */
import table from '../../../data/app/ready.json' with { type: 'json' }
import type { CurvePoint } from '../analysis/curve.ts'
import type { Cutoff } from '../analysis/cutoff.ts'
import { matters, untilText, type Dense } from '../analysis/dense.ts'
import type { Moves } from '../analysis/moves.ts'
import type { Sure } from '../analysis/sure.ts'
import { packed, type Pack, type Ribbon } from '../analysis/ribbon.ts'
import { bareOf, type Scenario } from './scenario.ts'
import { about, basis, cut, gap, tenText } from '../text/text.ts'

export interface Ready {
  event: Partial<Scenario>
  /** 从几点散场算起，每 5 分钟一个：赶不上几个人 */
  curve: number[]
  /** 换 48 组假设，八成落在 low 到 high */
  band: { low: number; mid: number; high: number }
  /** 自己能定的几样都做了以后，八成落在哪两个数之间；没有值得做的场次没有 */
  own?: { low: number; mid: number; high: number }
  /** 「怎么办」一打开就能看的：三招各做一样剩多少人，还值不值得去求地铁 */
  moves: Moves
  /** 地铁散场加密这个前提各剩多少人；没有加密的场次是 null */
  dense: Dense | null
  /** 底线：散到几点，换哪组假设都有一成以上的人赶不上 */
  cutoff: Cutoff
  /** 要稳，早散几分钟得配几辆车；不做安排就在目标以内的场次没有 */
  sure?: Sure
  /** 「几点散场」那条带。没有这一项时，网页在后台补算 */
  ribbon?: Pack
}
/** 首屏三个入口用的数：最近要办的那一场剩多少人、公告里的延时没有会剩多少人；全城最晚的站撑到几点、一共几个站 */
export interface Lead {
  case: string
  left: number
  without: number
  top: number
  stations: number
}
export const {
  from: FROM,
  step: STEP,
  events,
  lead,
} = table as unknown as { from: number; step: number; events: Ready[]; lead: Lead }

/** 除了散场时刻，设定要和当时算的一模一样才算数。只是换个时刻，曲线还是那一条 */
const keyOf = (s: Partial<Scenario>): string =>
  JSON.stringify(
    Object.entries({ ...bareOf(s as Scenario), end: 0, rev: undefined })
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
const byKey = new Map(events.map((e) => [keyOf(e.event), e]))

/** 这一场有没有提前算好的：整条曲线；散场时刻也没改过的，再带上误差范围和三招的比较 */
export function readyOf(s: Scenario): {
  curve: CurvePoint[]
  band: Ready['band'] | null
  own: Ready['band'] | null
  moves: Moves | null
  dense: Dense | null
  cutoff: Cutoff | null
  sure: Sure | null
  ribbon: Ribbon | null
} | null {
  const e = byKey.get(keyOf(s))
  return e
    ? {
        curve: e.curve.map((stranded, i) => ({ end: FROM + i * STEP, stranded })),
        band: s.end === e.event.end ? e.band : null,
        own: s.end === e.event.end ? (e.own ?? null) : null,
        moves: s.end === e.event.end ? (e.moves ?? null) : null,
        dense: s.end === e.event.end ? (e.dense ?? null) : null,
        // 底线跟原定几点散没有关系
        cutoff: e.cutoff ?? null,
        sure: s.end === e.event.end ? (e.sure ?? null) : null,
        ribbon: packed(e.ribbon),
      }
    : null
}

const bits = (t: string) =>
  cut(t)
    .map((x) => `<span class="bit">${x}</span>`)
    .join('')
/** 网页还在下载时先露出来的几行，和 Headline.tsx 里的写法、位置一样，打开以后不跳。
 *  打包时写进 index.html；默认那一场不是平常情形时不写 */
export function opening(venue: string, clock: (t: number) => string): string {
  const { event, curve, band, dense } = events[0],
    end = event.end!,
    at = (t: number) => curve[(t - FROM) / STEP],
    n = at(end),
    all = event.attendance! * event.metroShare!
  if (!(n >= 50 && n < all * 0.5)) return ''
  return `<header class="head">
<div class="head-top"><p class="head-brand"><b>胡不归</b><span>散场末班车推演，给场馆和主办方</span></p><div class="page-switch"><button type="button" aria-pressed="true" disabled>这一场</button><button type="button" aria-pressed="false" disabled>全城</button></div></div>
<p class="head-set"><span class="pick">${event.service === 'weekend' ? '周末' : '工作日'}</span><span class="pick">${venue}</span><span class="head-has">有</span><span class="head-n"><span class="pick pick-num">${event.attendance!.toLocaleString('zh-CN')}</span><span>人，</span></span><span class="head-n"><span class="pick">${clock(end)}</span><span>散场</span></span><button type="button" class="head-other" disabled>换个地方办</button></p>
<h1 class="head-answer">约 ${about(n)} 人赶不上回家的地铁</h1>
<p class="head-ten">${tenText(gap(n, at(end + 10)), false, end + 20 <= FROM + (curve.length - 1) * STEP ? gap(n, at(end + 20)) : null, matters(dense) ? gap(dense!.now, dense!.hold) : null)}</p>
<p class="head-band"><span class="head-range">${bits(basis(band, event.metroShare!, matters(dense) ? untilText(dense) : ''))}</span></p>
</header>
<div class="boot-deck"></div><div class="boot-spine"></div>`
}
