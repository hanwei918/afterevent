/** 按公告和报道重放：能查到公告或报道的几场，点一下就照当时的条件再算一遍 */
import raw from '../../../data/app/cases.json'
import { BARE, DEFAULTS, typical, type Scenario } from '../state/scenario.ts'
import venues from '../../../data/app/venues.json'

/** 公告里写明的当晚出入口，照抄公告；公告没写的不补 */
export interface Doors {
  station: string
  /** 几点起；公告没写就空着 */ from?: number
  /** 只进不出 */ enter: string[]
  /** 只出不进 */ exit: string[]
  /** 封闭 */ shut: string[]
  /** 进出都照常 */ both: string[]
  src: [string, string]
}
export interface Case {
  id: string
  name: string
  date: string
  set: Partial<Scenario>
  say: string
  src: [string, string][]
  /** 公告里有、但没算进来的安排，写进协调会单 */ also?: string
  /** 上面这条要找公交集团问什么，写进一页协调会单 */ bus?: string
  /** 公告里写明的出入口管控，写进引导员的指令 */ doors?: Doors[]
  /** 公告自己说以后还会改，散场前要再查一次 */ later?: string
  /** 散场时刻没有官方说法的，并排看几个：[时刻, 怎么来的]。头一个就是 set 里的，都是假设 */ ends?: [number, string][]
}
/** 跨年夜的加车是 12 月 22 日发布会上说的，原话是「后续还将根据各区活动安排动态调整重点车站加车计划」 */
const LATER = '公告说后续还会调整加车计划'
/** 公告里跟现场怎么走有关、又不影响推演的几句 */
const NOTES: Record<string, Pick<Case, 'doors' | 'later'>> = {
  nye2026s: { later: LATER },
  nye2026: { later: LATER },
  nest2024: {
    doors: [
      {
        station: '奥体中心',
        from: 21 * 60,
        enter: ['B2'],
        exit: ['B1'],
        shut: [],
        both: ['C', 'D'],
        src: ['北京日报客户端 2024-10-26', 'https://finance.sina.com.cn/jjxw/2024-10-26/doc-inctwaez3992510.shtml'],
      },
    ],
  },
  gongti2025: {
    doors: [
      {
        station: '工人体育场',
        enter: ['G', 'F'],
        exit: ['C'],
        shut: ['A', 'B', 'D'],
        both: [],
        src: ['北京日报 2025-03-29', 'https://xinwen.bjd.com.cn/content/s67e7ab2de4b068c68f11a91f.html'],
      },
    ],
  },
}
export const CASES = (raw as unknown as Case[]).map((k): Case => ({ ...k, ...NOTES[k.id] }))
/** 这个日期、这个场馆是哪一场。两样都对上才算，别的日子不能照搬那晚的公告 */
export const caseOn = (s: Pick<Scenario, 'date' | 'venue'>): Case | undefined =>
  s.date ? CASES.find((k) => k.date === s.date && k.set.venue === s.venue) : undefined
/** 这一场要看的几个散场时刻；说法只有一个的，就一个 */
export const endsOf = (c: Case): number[] => c.ends?.map(([t]) => t) ?? [c.set.end!]

const clean: Partial<Scenario> = { ...BARE, notice: undefined, skip: undefined, noStop: undefined, near: 0 }
/** 从默认值出发套上这一场的条件，免得带着上一场改过的假设。有几个散场时刻的，end 说看哪一个 */
export const caseScenario = (c: Case, end = c.set.end!): Partial<Scenario> => ({
  ...DEFAULTS,
  ...typical((venues as any[]).find((v) => v.id === c.set.venue)),
  ...clean,
  date: c.date,
  ...c.set,
  end,
})
/** 当前设定是不是就在看这一场：日期和写明的条件要全对上，散场时刻对上其中一个就行；另外派的车、延的线不影响。
 *  日期也要比：五棵松 12 月 29 日那场的条件和默认值差不多，只比条件会把没选日期的人也认成那一场 */
export const isCase = (c: Case, s: Scenario): boolean =>
  s.date === c.date &&
  Object.entries(c.set).every(([k, x]) =>
    k === 'end' ? endsOf(c).includes(s.end) : JSON.stringify(x) === JSON.stringify(s[k as keyof Scenario]),
  ) &&
  !!s.notice === !!c.set.notice
