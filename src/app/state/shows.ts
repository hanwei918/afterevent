/** 我的场次：存在这台浏览器里，一场一条，几种安排跟在后面。不上传，也不要账号。
 *  存的是网址里说场次的那一段，打开时整场重算。高德量回来的路程和时间不存，按它们算出来的人数也不存 */
import { computed, signal } from '@preact/signals'
import { canQuery } from '../../amap/config.ts'
import { config } from '../live/live.ts'
import { lineText } from '../text/text.ts'
import { ownPatch, type Moves } from '../analysis/moves.ts'
import { ask } from './client.ts'
import { nameOf, toHash } from './link.ts'
import type { Row } from './paste.ts'
import { shortName, venueIn } from './spot.ts'
import { busFee, planned, sooner, type Scenario, type Service } from './scenario.ts'
import { driveSource, hasLevers, packs, plain, scenario, set, told } from './store.ts'

const STORE = 'hubugui.shows'
/** 一场最多并排比几种安排 */
export const PLANS = 4
/** left 是空的：这份人数按高德量的路算过，打开那一场再现算 */
export interface Plan {
  hash: string
  left: number | null
  say: string
  yuan: number
}
export interface Show {
  id: string
  /** 不带对策、不带名字的这一场，用来认是不是同一场 */
  of: string
  name?: string
  venue: string
  /** 场馆编号；高德找到的地方是「~名字」 */
  venueId: string
  date?: string
  service: Service
  people: number
  end: number
  base: Plan
  plans: Plan[]
  /** 贴进来时没写、替他定的几项 */
  notes?: string[]
}

const isPlan = (x: any): x is Plan =>
  !!x && typeof x.hash === 'string' && (x.left === null || Number.isFinite(x.left)) && typeof x.say === 'string'
const isShow = (x: any): x is Show =>
  !!x &&
  ['id', 'of', 'venue', 'venueId'].every((k) => typeof x[k] === 'string') &&
  Number.isFinite(x.people) &&
  Number.isFinite(x.end) &&
  isPlan(x.base) &&
  Array.isArray(x.plans) &&
  x.plans.every(isPlan)
/** 读回来：看不懂的那一条不要 */
export function readShows(text: string | null): Show[] {
  try {
    const xs = JSON.parse(text ?? '[]')
    return Array.isArray(xs) ? xs.filter(isShow) : []
  } catch {
    return []
  }
}
const load = (): Show[] => {
  try {
    return readShows(localStorage.getItem(STORE))
  } catch {
    return [] /* 隐私模式下读不到，就当没有 */
  }
}
export const shows = signal<Show[]>(load())
/** 这个浏览器不让存 */
export const refused = signal(false)
const put = (xs: Show[]) => {
  shows.value = xs
  try {
    localStorage.setItem(STORE, JSON.stringify(xs))
    refused.value = false
  } catch {
    refused.value = true
  }
}
// 另一个标签页里存了、删了，这边跟着变
if (typeof addEventListener === 'function')
  addEventListener('storage', (e) => {
    if (e.key === STORE) shows.value = load()
  })

const link = (s: Scenario) => toHash(s, packs.peek()!.venues, packs.peek()!.networks)
/** 眼前这一场在网址里怎么写 */
export const sceneNow = (): string => link(scenario.peek())
/** 发给同事的链接。自己拼，不抄地址栏：带 Key 的那一段不会跟着走 */
export const linkTo = (hash: string, seen = ''): string => {
  const { origin, protocol, pathname, search } = location,
    at = protocol === 'file:' ? `file://${pathname}` : `${origin}${pathname}${search}`,
    tail = [hash, seen].filter(Boolean).join('&')
  return tail ? `${at}#${tail}` : at
}

/** 采用了哪几样，写成一句 */
export function planSay(s: Scenario): string {
  const early = sooner(s),
    wide = Object.values(s.gateTo ?? {}).filter((x) => x > 0).length,
    late = Object.entries(s.extend).filter(([, m]) => m > 0)
  return [
    early > 0 && `早 ${early} 分钟散`,
    s.buses > 0 && `派 ${s.buses} 辆接驳车`,
    (s.rushMore ?? 0) > 0 && `加密多撑 ${s.rushMore} 分钟`,
    late.length > 2 ? `${late.length} 条线延时` : late.map(([l, m]) => `${lineText(l)}延时 ${m} 分钟`).join('，'),
    s.specials > 0 && `加开 ${s.specials} 列空车`,
    wide > 0 && `${wide} 个站口放开`,
    s.lane > 0 && '另开一条进站通道',
  ]
    .filter(Boolean)
    .join('，')
}

const bareKey = (s: Scenario) => link(plain(s))
/** 眼前这一场存过没有；存过的话，这套安排是不是也在里面 */
export const savedAs = computed<Show | null>(() => {
  if (!packs.value) return null
  const of = bareKey(scenario.value)
  return shows.value.find((x) => x.of === of) ?? null
})
export const keptNow = computed<boolean>(() => {
  const x = savedAs.value,
    s = scenario.value
  if (!x || x.name !== s.name) return false
  return !hasLevers(s) || x.plans.some((p) => p.hash === link(s))
})

/** 一场记成一条；配了安排的，安排也并排记上。已经有的更新，不重复 */
function record(s: Scenario, before: number | null, now: number | null, notes?: string[]): Show {
  const of = bareKey(s),
    had = shows.peek().find((x) => x.of === of),
    round = (n: number | null) => (n == null ? null : Math.round(n)),
    plan: Plan | null = hasLevers(s)
      ? { hash: link(s), left: round(now), say: planSay(s), yuan: s.buses * busFee(s) }
      : null,
    // 改了名字，几种安排的网址也跟着改
    rest = (had?.plans ?? []).map((p) => ({ ...p, hash: rename(p.hash, s.name) })).filter((p) => p.hash !== plan?.hash),
    x: Show = {
      id: had?.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      of,
      name: s.name,
      venue: shortName(venueIn(packs.peek()!, s.venue)!.name),
      venueId: s.venue,
      date: s.date,
      service: s.service,
      people: s.attendance,
      end: planned(s),
      base: {
        hash: link({ ...plain(s), name: s.name }),
        left: round(before ?? had?.base.left ?? null),
        say: '不做安排',
        yuan: 0,
      },
      plans: [...rest, ...(plan ? [plan] : [])].slice(-PLANS),
      ...((notes ?? had?.notes)?.length && { notes: notes ?? had?.notes }),
    }
  put([x, ...shows.peek().filter((y) => y.id !== x.id)])
  return x
}
/** 存下眼前这一场 */
export function keep(): Show {
  const s = scenario.peek(),
    t = told.peek(),
    // 高德的路程只能现查现用，照它算的人数也不落盘
    own = driveSource.peek() !== 'amap' && !(canQuery(config.peek()) && s.rev)
  return record(s, t && own ? t.before : null, t && own ? t.now : null)
}

/** 正在算的那几场 */
export const counting = signal<ReadonlySet<string>>(new Set())
/** 贴进来的几场：先全摆出来，再一场一场算不做安排剩多少、自己能定的都做了剩多少 */
export async function addRows(rows: Row[]): Promise<void> {
  const todo = rows.map(({ s, notes }) => ({ s, x: record(s, null, null, notes) }))
  counting.value = new Set([...counting.peek(), ...todo.map(({ x }) => x.id)])
  for (const { s, x } of todo) {
    const m = await new Promise<Moves | null>((ok) => {
      // 自己能定的几样先算好，会先送回来；求地铁延哪条线要试很久，这里用不着，不等
      ask<Moves | null>({ kind: 'moves', scenario: s, n: 0 }, 'season', (p: Moves | null) => p && ok(p)).then(ok, () =>
        ok(null),
      )
    })
    // 算的时候被删掉的，不再记回来
    if (m && shows.peek().some((y) => y.id === x.id)) {
      record(s, m.base, m.base)
      if (m.mine.length && m.base - m.own >= 1) record({ ...s, ...ownPatch(s, m) }, m.base, m.own)
    }
    counting.value = new Set([...counting.peek()].filter((id) => id !== x.id))
  }
}
/** 头一回存、又没配安排的，顺手把自己能定的那套也算出来并排摆上，免得右边空着。接了高德的不落盘，不算 */
export function keepWithPlan(): Show {
  const fresh = !savedAs.peek(),
    s = scenario.peek(),
    x = keep()
  if (fresh && !hasLevers(s) && driveSource.peek() !== 'amap' && !canQuery(config.peek()))
    void addRows([{ s, notes: [] }])
  return x
}
/** 网址里只换名字那一项 */
const rename = (hash: string, name?: string): string =>
  [
    ...hash.split('&').filter((p) => p && !p.startsWith('name=')),
    ...(name ? [`name=${encodeURIComponent(name)}`] : []),
  ].join('&')
export const drop = (id: string) => put(shows.peek().filter((x) => x.id !== id))
export const dropPlan = (id: string, hash: string) =>
  put(shows.peek().map((x) => (x.id === id ? { ...x, plans: x.plans.filter((p) => p.hash !== hash) } : x)))
export const callIt = (text: string) => set({ name: nameOf(text) })
