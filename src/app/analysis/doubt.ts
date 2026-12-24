/** 没有实测的几项假设各有多大把握：给一个合理的上下限，看结果会差多少 */
import { DEFAULTS, type Model, type Scenario } from '../state/scenario.ts'

type Key =
  | 'metroShare'
  | 'visitorShare'
  | 'clearMin'
  | 'earlyShare'
  | 'gateFactor'
  | 'gateRest'
  | 'baseLoad'
  | 'near'
  | 'usual'
  | 'rushMin'
  | 'blind'
  | 'lastMile'
  | 'pace'
export interface Doubt {
  key: Key
  name: string
  range: (s: Scenario) => [number, number]
  /** 上下限怎么写，单位只出现一次 */ span: (lo: number, hi: number) => string
  /** 只跟某些场次有关的；没写就都有关 */ when?: (s: Scenario) => boolean
}
const pct = (a: number, b: number) => `${Math.round(a * 100)}% 到 ${Math.round(b * 100)}%`
/** 上下限取自公开资料。你把某一项改成自己场馆的数以后，上下限跟着平移，主数字才不会落到范围外面；比例类加减，快慢类乘除 */
const around =
  (
    key: Exclude<Key, 'near' | 'usual' | 'rushMin' | 'visitorShare'>,
    lo: number,
    hi: number,
    [least, most]: [number, number],
    times = false,
  ) =>
  (s: Scenario): [number, number] => {
    const x = s[key] as number,
      d = DEFAULTS[key] as number,
      to = (y: number) => Math.round(Math.min(most, Math.max(least, times ? (x * y) / d : x + y - d)) * 1000) / 1000
    return x === d ? [lo, hi] : [Math.min(x, to(lo)), Math.max(x, to(hi))]
  }
/** 本身就有实测来源的一项：范围不动，改到外面时撑开 */
const between =
  (key: Key, lo: number, hi: number) =>
  (s: Scenario): [number, number] => [Math.min(lo, s[key] as number), Math.max(hi, s[key] as number)]
export const DOUBTS: Doubt[] = [
  // 工体、杭州、南京两场，地铁人次除以现场人数是 36% 到 43%；上海一场最多 51%，数了两小时、混着普通乘客，只当上限
  { key: 'metroShare', name: '坐地铁走的比例', range: around('metroShare', 0.35, 0.5, [0.05, 0.95]), span: pct },
  // 鸟巢自己就有两个数：千舆那一晚 51%；2026 年 4 月 4 日主办方说 85%，那天是小长假头一天，比平时高，只当上限
  { key: 'visitorShare', name: '外地观众比例', range: between('visitorShare', 0.35, 0.85), span: pct },
  {
    key: 'clearMin',
    name: '走空场馆要多久',
    range: around('clearMin', 20, 45, [10, 90], true),
    span: (a, b) => `${a} 到 ${b} 分钟`,
  },
  // 没有公布过每分钟进多少人。默认的两个数，推演出来四个站的分法和千舆 2026-11-07 那晚差不到 2 个百分点；
  // 闸机全开时能快多少不知道，所以往上放得宽。两样分开变：往往只有一个站全开
  { key: 'gateFactor', name: '主要站口每分钟进多少人', range: around('gateFactor', 0.8, 2, [0.2, 4], true), span: pct },
  { key: 'gateRest', name: '其余站口每分钟进多少人', range: around('gateRest', 0.6, 2.4, [0.2, 5], true), span: pct },
  {
    key: 'pace',
    name: '走到车站的速度',
    range: around('pace', 46, 75, [30, 100], true),
    span: (a, b) => `每分钟 ${a} 到 ${b} 米`,
  },
  { key: 'baseLoad', name: '车到站时已占的位子', range: around('baseLoad', 0.15, 0.5, [0, 0.95]), span: pct },
  { key: 'earlyShare', name: '提前离场的人', range: around('earlyShare', 0, 0.15, [0, 0.5]), span: pct },
  {
    key: 'rushMin',
    name: '活动运行图撑到几点',
    // 公告只写「散场阶段」，没写钟点。撑到散场后 60 分钟，加开的列数和公布的（每晚 21 到 29 列）对得上
    range: (s) => [Math.min(50, s.rushMin), Math.max(70, s.rushMin)],
    span: (a, b) => `散场后 ${a} 到 ${b} 分钟`,
    when: (s) => !!s.rush,
  },
  {
    key: 'usual',
    name: '地铁惯例加开',
    range: (s) => (s.usual > 0 ? [Math.min(2, s.usual), Math.max(8, s.usual)] : [0, 2]),
    span: (a, b) => `每方向 ${a} 到 ${b} 列`,
    when: (s) => !s.rush,
  },
  { key: 'blind', name: '不看排队、只按平时最快的路走的人', range: around('blind', 0, 0.3, [0, 1]), span: pct },
  {
    key: 'lastMile',
    name: '最后几公里能自己解决',
    range: around('lastMile', 1, 5, [1, 5]),
    span: (a, b) => `${a} 到 ${b} 公里`,
  },
  { key: 'near', name: '本地观众住得近不近', range: () => [0, 15], span: () => '不分远近，到多数住在附近' },
]

/** 跟这一场有关的几项 */
export const doubtsOf = (s: Scenario): Doubt[] => DOUBTS.filter((d) => !d.when || d.when(s))
/** 上下限写成人看得懂的数。站口两项按这个场馆的车站换算成每分钟多少人 */
export function spanOf(d: Doubt, s: Scenario, m: Model): { name: string; span: string } {
  const [lo, hi] = d.range(s)
  if (d.key !== 'gateFactor' && d.key !== 'gateRest') return { name: d.name, span: d.span(lo, hi) }
  const main = m.mainGate(s),
    rest = m.gates(s).filter((a) => a !== main)
  const a = d.key === 'gateFactor' ? main : rest[0],
    n = (x: number) => Math.round((a.gatePerMin * x) / 10) * 10
  if (!a) return { name: d.name, span: d.span(lo, hi) }
  return {
    name: `${a.station}站口每分钟进多少人`,
    span: `${n(lo)} 到 ${n(hi)} 人${d.key === 'gateRest' && rest.length > 1 ? '，另外几个站同比例变' : ''}`,
  }
}

/** 各项假设在上下限之间同时变动。每一项都均匀分层抽样，同样的设定每次得到同样的结果 */
export function draws(s: Scenario, n: number): Partial<Scenario>[] {
  let seed = 20261227
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const list = doubtsOf(s)
  const cols = list.map((d) => {
    const [lo, hi] = d.range(s)
    const u = Array.from({ length: n }, (_, i) => (i + rnd()) / n)
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[u[i], u[j]] = [u[j], u[i]]
    }
    // 住得近不近：一半情形按全市一样，另一半从 40 公里收紧到 12 公里
    if (d.key === 'near') return u.map((x) => (x < 0.5 ? 0 : 40 - (x - 0.5) * 56))
    // 换一个距离就要重排行程表，只取整公里
    if (d.key === 'lastMile') return u.map((x) => Math.min(hi, lo + Math.floor(x * (hi - lo + 1))))
    // 多撑几分钟就要重排时刻表，按 10 分钟一档
    if (d.key === 'rushMin') return u.map((x) => Math.min(hi, lo + Math.floor((x * (hi - lo + 10)) / 10) * 10))
    return u.map((x) => lo + (hi - lo) * x)
  })
  return Array.from({ length: n }, (_, i) => Object.fromEntries(list.map((d, k) => [d.key, cols[k][i]])))
}

/** 八成情形落在哪两个数之间。网页、协调会单、方案文档都用这一套取法，免得同一件事出两个数 */
export function bandOf(xs: readonly { stranded: number }[]): { low: number; mid: number; high: number } {
  const v = xs.map((x) => x.stranded).sort((a, b) => a - b),
    q = (f: number) => v[Math.round(f * (v.length - 1))]
  return { low: q(0.1), mid: q(0.5), high: q(0.9) }
}
