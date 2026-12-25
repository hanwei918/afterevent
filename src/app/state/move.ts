/** 换到另一个地方办。换场馆就是一场新的推演：上一处的对策、问答都收起来。
 *  人数、散场时刻亲手改过的带着走，没改过的按那里平时的来 */
import { batch, computed, effect, signal } from '@preact/signals'
import { CASES, endsOf } from '../analysis/cases.ts'
import { ask } from './client.ts'
import { near } from './layout.ts'
import { DEFAULTS, planned, roomOf, typical, type Scenario, type Venue } from './scenario.ts'
import { venueIn } from './spot.ts'
import type { Job } from './worker.ts'
import {
  advice,
  adviceNote,
  adviceSteps,
  adviceTried,
  clock,
  packs,
  ranking,
  ranks,
  scenario,
  selected,
  set,
  steady,
  tiers,
} from './store.ts'

/** 换到哪儿都说得通的几项假设，在「依据」页亲手改过就带着走。
 *  站口放行、活动加密、惯例加开、售票分布说的是上一个场馆，不带 */
const CARRY = [
  'attendance',
  'end',
  'metroShare',
  'visitorShare',
  'clearMin',
  'pace',
  'earlyShare',
  'blind',
  'lastMile',
  'baseLoad',
  'near',
] as const
export type Carried = (typeof CARRY)[number]
/** 带过去的人数超过那里平时的这么多倍，多半不是同一场，先按平时的算 */
const CROWD = 1.5
export const usualOf = (v: Venue) => ({ ...DEFAULTS, ...typical(v) })
/** 请主办方早散几分钟是对策，不带走；原定几点散才是这一场的 */
const own = (s: Scenario): Scenario => ({ ...s, end: planned(s) })
/** 亲手改过的：和这个场馆的默认值不一样，也不是重放的那一场自带的。球赛按 39% 坐地铁算，那是那一场的，不是人改的 */
export const handmade = (x: Scenario, v: Venue): Carried[] => {
  const usual = usualOf(v),
    s = own(x),
    told = CASES.filter((c) => c.set.venue === v.id),
    // 人数和时刻要正在看那一场才算它自带的：22:30 哪一场都可能有人自己填
    here = told.filter((c) => c.date === s.date)
  return CARRY.filter(
    (k) =>
      s[k] !== usual[k] &&
      !(k === 'end'
        ? here.some((c) => endsOf(c).includes(s.end))
        : (k === 'attendance' ? here : told).some((c) => c.set[k] === s[k])),
  )
}
/** 换过来时带上了哪几项，标题下面要说一声。full 是坐不下，或者比那里平时多得多，没带过来的人数 */
export const carried = signal<{ venue: string; keys: Carried[]; full?: number } | null>(null)
/** 带过来的里面，现在还和默认值不一样的几项。后来在「依据」里改回去的，就不再说 */
export const kept = computed<Carried[]>(() => {
  const x = carried.value,
    s = scenario.value,
    v = x && x.venue === s.venue && packs.value ? venueIn(packs.value, x.venue) : null
  if (!v) return []
  const usual = usualOf(v)
  return x!.keys.filter((k) => own(s)[k] !== usual[k])
})
/** 上一处的人数这里坐不下，已经换成这里平时的。人数又改过就不再说 */
export const tooMany = computed<number | null>(() => {
  const x = carried.value,
    s = scenario.value,
    v = x?.full && x.venue === s.venue && packs.value ? venueIn(packs.value, x.venue) : null
  return v && s.attendance === usualOf(v).attendance ? x!.full! : null
})
/** 坐得下，只是比这里平时多得多：点一下仍按原来的人数算 */
export const canKeep = computed(() => {
  const n = tooMany.value,
    v = n && venueIn(packs.value!, scenario.value.venue)
  return !!v && n! <= roomOf(v)
})
export const keepCrowd = () => set({ attendance: tooMany.peek()! })
/** 带过来的几项改回这个场馆的默认值 */
export function dropCarried() {
  const usual = usualOf(venueIn(packs.peek()!, scenario.peek().venue)!),
    keys = kept.peek()
  batch(() => {
    set(Object.fromEntries(keys.map((k) => [k, usual[k]])))
    if (keys.includes('end')) clock.value = scenario.peek().end
    carried.value = null
  })
}

/** 上一处配的方案、比过的线都不算数了。还在算的也停下：同一个频道来了新任务，旧的就作废 */
function forget(s: Scenario) {
  advice.value = null
  adviceNote.value = null
  adviceSteps.value = []
  adviceTried.value = 0
  tiers.value = null
  ranks.value = null
  ranking.value = false
  steady.value = null
  const stop = { scenario: s, minutes: [] as [number, number][], runs: [], slow: [] }
  for (const channel of ['recommend', 'rank', 'tiers'])
    void ask({ kind: 'walk', ...stop }, channel).catch(() => {
      /* 只为叫停，算不算得成都行 */
    })
  // 这两样在另一条后台线程上，要用它自己的活儿去顶
  for (const [job, channel] of [
    [{ kind: 'steady', scenario: s, lines: [], minutes: 0, n: 0 }, 'steady'],
    [{ kind: 'trials', scenarios: [], target: 0, n: 0 }, 'trials'],
  ] as const)
    void ask(job as unknown as Job, channel).catch(() => {
      /* 同上 */
    })
}
/** 上面清过的是哪个场馆。按返回、贴网址、在问答里换场馆，都不经过下面的 moveTo，所以再盯一道 */
let seen = scenario.peek().venue
effect(() => {
  const s = scenario.value
  if (s.venue === seen) return
  seen = s.venue
  // 网页刚打开时还没有旧东西可清
  if (packs.peek()) batch(() => forget(s))
})

/** id 是场馆编号，也可以是 spot.ts 的 spotId()。返回认不认得这个地方 */
export function moveTo(id: string, patch: Partial<Scenario> = {}): boolean {
  const all = packs.peek()!,
    v = venueIn(all, id)
  if (!v) return false
  const s = own(scenario.peek()),
    hand = handmade(s, venueIn(all, s.venue)!),
    // 人数超过这里坐得下的，或者是这里平时的一倍半以上，就先不带
    full =
      hand.includes('attendance') &&
      s.attendance > Math.min(roomOf(v), usualOf(v).attendance * CROWD) &&
      !('attendance' in patch),
    keys = full ? hand.filter((k) => k !== 'attendance') : hand,
    // 从默认值重新拼一场，不在旧的上面改：延时、空车、接驳车、封站、上客点，都不会漏带
    next: Scenario = {
      ...usualOf(v),
      venue: v.id,
      // 选过日期的，周末还是工作日是跟着那一天定的，日期不带走，它也不带
      service: s.date ? DEFAULTS.service : s.service,
      rev: s.rev,
      ...Object.fromEntries(keys.map((k) => [k, s[k]])),
      ...patch,
    }
  batch(() => {
    seen = v.id
    forget(next)
    scenario.value = next
    clock.value = next.end
    selected.value = -1
    // 没有街区数据的地方，近处什么也看不见，先看全城
    if (v.auto) near.value = false
    const usual = usualOf(v),
      left = keys.filter((k) => next[k] !== usual[k] && !(k in patch))
    carried.value = left.length || full ? { venue: v.id, keys: left, ...(full && { full: s.attendance }) } : null
  })
  return true
}
