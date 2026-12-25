/** 开口就行的两样：请地铁把加密多撑一会儿，把放行最慢的站口放开。都只管站外排队。
 *  和三招分开算、不排名：默认假设下看着很管用，换了假设多半没这么多，排在一起会把人带偏 */
import { bandOf, draws } from './doubt.ts'
import { TEN } from './dense.ts'
import { BUSES, EARLY, fleetOf, FEW, LEAST, TIMES, type Moves } from './moves.ts'
import { bareOf, endEarly, rushTo, type Model, type Scenario } from '../state/scenario.ts'
import { clock as hm } from '../../engine/network.ts'
import { about, lessOf } from '../text/text.ts'

export interface Ease {
  id: 'rush' | 'gate'
  /** 只做这一样，还剩多少人赶不上 */
  left: number
  /** 自己能定的那几样都做了，再加这一样，剩多少人 */
  own: number
  /** 加密平时撑到几点、请撑到几点 */
  until?: { from: number; to: number }
  /** 放开哪个站口，每分钟从放进多少人提到多少人 */
  gate?: { station: string; from: number; to: number }
  /** 换了假设，这一样能少几人：八成情形落在 low 到 high，中间是 mid */
  cut?: { low: number; mid: number; high: number }
  /** 换过的假设里，几组能少 LEAST 人以上；几组反而多出这么多：站口快了，人往这一站挤 */
  good: number
  bad: number
}
export interface Easy {
  base: number
  /** 按固定的先后排，不比高下。少不到 LEAST 人的不在里面 */
  rows: Ease[]
  /** 自己能定的是哪几样，都做了剩多少人 */
  mine: Moves['mine']
  own: number
  /** 已经换了几组假设 */
  n: number
}

type Part = Pick<Scenario, 'rushMore' | 'gateTo'>
/** 这一样要改的那一项。别的站口已经说定的不动 */
const put = (s: Part, r: Pick<Ease, 'id' | 'gate'>): Partial<Scenario> =>
  r.id === 'rush' ? { rushMore: TEN } : { gateTo: { ...s.gateTo, [r.gate!.station]: r.gate!.to } }
/** 这一样现在采用了没有 */
export const taken = (s: Part, r: Pick<Ease, 'id' | 'gate'>): boolean =>
  r.id === 'rush' ? s.rushMore === TEN : s.gateTo?.[r.gate!.station] === r.gate!.to
/** 点一下要改的那一项：没采用的采用，采用了的退回 */
export function flip(s: Part, r: Pick<Ease, 'id' | 'gate'>): Partial<Scenario> {
  if (!taken(s, r)) return put(s, r)
  if (r.id === 'rush') return { rushMore: undefined }
  const { [r.gate!.station]: _, ...rest } = s.gateTo!
  return { gateTo: Object.keys(rest).length ? rest : undefined }
}

/** mine 是三招里自己能定、值得做的那几样。tick：每算完一步给一次，返回 true 就停下不算，结果是 null */
export async function easy(
  model: Model,
  s0: Scenario,
  mine: Moves['mine'],
  n: number,
  tick: (now: Easy | null) => Promise<boolean>,
): Promise<Easy | null> {
  const s = bareOf(s0),
    base = model.left(s),
    none: Easy = { base, rows: [], mine, own: base, n: 0 }
  if (base < FEW) return none
  const found: Pick<Ease, 'id' | 'left' | 'until' | 'gate'>[] = [],
    alone = (r: Pick<Ease, 'id' | 'gate'>) => model.left({ ...s, ...put(s, r) })
  // 公告没写间隔、只按惯例加几列的，说不上撑到几点，不出这一样
  if (model.rushOf(s).some((x) => x.headway)) {
    const until = { from: s.end + s.rushMin, to: s.end + rushTo({ ...s, rushMore: TEN }) }
    found.push({ id: 'rush', left: alone({ id: 'rush' }), until })
    if (await tick(null)) return null
  }
  const speed = model.access(s).map((a) => Math.round(a.gatePerMin)),
    to = Math.max(...speed)
  let best: (typeof found)[number] | null = null
  for (const [k, { station }] of model.gates(s).entries()) {
    if (speed[k] >= to) continue
    const gate = { station, from: speed[k], to },
      left = alone({ id: 'gate', gate })
    if (!best || left < best.left) best = { id: 'gate', left, gate }
    if (await tick(null)) return null
  }
  if (best) found.push(best)
  const list = found.filter((r) => base - r.left >= LEAST)
  if (!list.length) return none
  const both: Scenario = {
      ...s,
      ...(mine.includes('early') && endEarly(s, EARLY)),
      ...(mine.includes('bus') && { buses: fleetOf(model, s) }),
    },
    // 和页面上先采用那几样、再采用这一样是同一场，接驳去处按这一场排
    own = model.left(model.locked(both)),
    then = list.map((r) => model.left(model.locked({ ...both, ...put(both, r) }))),
    saved = list.map((): { stranded: number }[] => [])
  let done = 0
  const give = (): Easy => ({
    base,
    rows: list.map((r, k) => ({
      ...r,
      own: then[k],
      good: saved[k].filter((x) => x.stranded >= LEAST).length,
      bad: saved[k].filter((x) => x.stranded <= -LEAST).length,
      ...(done > 0 && { cut: bandOf(saved[k]) }),
    })),
    mine,
    own,
    n: done,
  })
  if (await tick(give())) return null
  for (const p of draws(s, n)) {
    const plain = model.left({ ...s, ...p })
    list.forEach((r, k) => saved[k].push({ stranded: plain - model.left({ ...s, ...p, ...put(s, r) }) }))
    done++
    if (await tick(give())) return null
  }
  return give()
}

/** 叫什么 */
export const easeName = (r: Ease): string =>
  r.id === 'rush' ? `请地铁把加密多撑 ${TEN} 分钟` : `请地铁把${r.gate!.station}站口放开`
/** 要谁点头，具体改什么，默认假设下能少多少人。soon 是现在采用了早散几分钟：加密从散场算起，跟着往前挪 */
export const whoSay = (r: Ease, e: Pick<Easy, 'base'>, soon = 0): string =>
  `${
    r.id === 'rush'
      ? `要地铁公司点头。加密${soon ? `跟着早散往前挪 ${soon} 分钟，` : ''}按撑到 ${hm(r.until!.from - soon)} 算，请撑到 ${hm(r.until!.to - soon)}`
      : `要地铁公司和公安点头。每分钟从放进约 ${r.gate!.from} 人，提到约 ${r.gate!.to} 人，和最快的站一样`
  }。按默认假设少约 ${lessOf(e.base, r.left)} 人。`
/** 什么时候才管用，换了假设还能少多少人。默认假设下好看、换了假设多半不行的，要说破 */
export function whenSay(r: Ease, e: Pick<Easy, 'base' | 'n'>, all = TIMES): string {
  const when =
    r.id === 'rush' ? '加密收车时，站外的队伍还没散尽，它才有用' : `有人在${r.gate!.station}站外排到错过末班，它才有用`
  if (!r.cut || e.n < all) return `${when}。正在换 ${all} 组假设重算，已算 ${e.n} 组。`
  const { low, mid, high } = r.cut,
    n = (x: number) => about(Math.max(0, x)),
    some = `八成情形少约 ${n(low)} 到 ${n(high)} 人，${r.good ? `有 ${r.good} 组` : '没有一组'}能少 ${LEAST} 人以上${
      r.bad ? `，有 ${r.bad} 组反而多 ${LEAST} 人以上` : ''
    }。`
  // 过半的情形，连默认假设的一半都少不到
  return mid < (e.base - r.left) / 2
    ? `默认假设下看着很管用，换 ${e.n} 组假设，中间只少约 ${n(mid)} 人：${when}。${some}`
    : `${when}。换 ${e.n} 组假设，中间少约 ${n(mid)} 人，${some}`
}
/** 自己能定的都做了以后，再加这一样；自己没有什么可做的场次不说 */
export function thenSay(r: Ease, e: Pick<Easy, 'mine' | 'own'>): string {
  if (!e.mine.length) return ''
  const done =
    e.mine.length > 1 ? '早散、派车都做了' : e.mine[0] === 'early' ? `早 ${EARLY} 分钟散` : `派了 ${BUSES} 辆车`
  const less = e.own - r.own,
    then =
      less >= 10
        ? `从约 ${about(e.own)} 人降到约 ${about(r.own)} 人`
        : less > -LEAST
          ? '几乎不再少人'
          : `反而多约 ${lessOf(r.own, e.own)} 人`
  return `${done}以后，再加这一样，${then}。`
}
