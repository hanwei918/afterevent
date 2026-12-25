/** 没放进 48 组假设的四条，一条一条单独算给人看：站内走路、换乘、听不听引导、路上堵。
 *  前两条照现在这一场算；后两条只跟接驳车有关，还没派车的先试派。只在「依据」页算，不改任何默认的数 */
import { walkTable } from '../../engine/walk.ts'
import { SHUTTLE_DEFAULT } from '../../engine/levers.ts'
import { EARLY, fleetOf, SOONEST } from './moves.ts'
import { endEarly, hasMoves, sooner, type Model, type Scenario } from '../state/scenario.ts'
import { about, gap, placeText } from '../text/text.ts'
import { lastExit } from '../state/view.ts'
import { clock as hm } from '../../engine/network.ts'

/** 从闸机走到站台，最少、最多几分钟 */
export const INSIDE = [1, 4] as const
/** 换乘至少留几分钟 */
export const CHANGE = 3
/** 排队才会赶不上的人，几成肯听引导去坐接驳车 */
export const HEED = 0.5
/** 接驳车在路上花几倍的时间 */
export const SLOW = 1.5
/** 最晚几点走，提前这么多分钟才数进去 */
export const NOTABLE = 3

export interface Apart {
  /** 现在这一场剩多少人 */
  now: number
  /** 站内多走最少、最多几分钟，各剩多少人 */
  inside?: [number, number]
  change?: {
    left: number
    /** 出门时就没车的、排队耽误的，各比现在多几人，负的是少 */
    late: number
    queued: number
    /** 「最晚几点走」提前 NOTABLE 分钟以上的站有几个，一共几个站 */
    moved: number
    all: number
    /** 同样这么数，但要一直坐到本站，不靠骑车打车接 */
    strict: number
    /** 提前得最多的站；一样多时取去的人最多的 */
    most: { station: number; from: number; to: number } | null
  }
  /** 接驳车的两条。试派了也凑不满一班的，是 null */
  bus?: {
    /** 还没派车，是照这样试派的：早散几分钟、几辆车 */
    tried: { early: number; buses: number } | null
    /** 听引导的都去、路上照估的时间，剩多少人 */
    now: number
    /** 只有一半人肯听 */
    heed?: number
    /** 路上多花一半：剩多少人，几班里有几班会有人接不上末班，一共几人 */
    slow?: { left: number; runs: number; late: number; lost: number }
  } | null
}

/** 有车就用现在这套；没有就试派：什么对策都没做的早 10 分钟散、派一队车（最多 20 辆），已经做了几样的只加车 */
export const withBus = (model: Model, s: Scenario): Scenario =>
  s.buses > 0
    ? s
    : {
        ...s,
        ...(!hasMoves(s) && s.end - EARLY >= SOONEST && endEarly(s, EARLY)),
        busStops: s.busStops,
        buses: fleetOf(model, s),
      }

/** 换乘多留几分钟，「最晚几点走」会提前多少 */
function movedBy(model: Model, s: Scenario): { from: Int32Array; to: Int32Array; n: number } {
  const from = lastExit(model, s),
    to = lastExit(model, { ...s, change: CHANGE })
  return { from, to, n: from.reduce((n, x, d) => n + (x - to[d] >= NOTABLE ? 1 : 0), 0) }
}

/** step：算完一条给一条，返回 true 就停下不算 */
export async function apart(model: Model, s0: Scenario, step: (now: Apart) => Promise<boolean>): Promise<Apart | null> {
  // 去处照这张单不变：换假设是看同一套安排经不经得住
  const s = model.locked(s0),
    was = model.solve(s)
  let out: Apart = { now: was.stranded }
  const put = (x: Partial<Apart>) => step((out = { ...out, ...x }))
  if (await put({})) return null

  const [least, most] = INSIDE.map((inside) => model.left({ ...s, inside }))
  if (await put({ inside: [least, most] })) return null

  const now = model.solve({ ...s, change: CHANGE }),
    { from, to, n } = movedBy(model, s),
    went = was.crowd.demand
  let top = -1
  from.forEach((x, d) => {
    const by = x - to[d],
      had = top < 0 ? 0 : from[top] - to[top]
    if (by > 0 && (by > had || (by === had && went[d] > went[top]))) top = d
  })
  const change = {
    left: now.stranded,
    late: now.crowd.totals.tooLate - was.crowd.totals.tooLate,
    queued: now.crowd.totals.queued - was.crowd.totals.queued,
    moved: n,
    all: from.length,
    strict: 0,
    most: top < 0 ? null : { station: top, from: from[top], to: to[top] },
  }
  // 最后几公里填 0，就是一直坐到本站
  if (await put({ change: { ...change, strict: movedBy(model, { ...s, lastMile: 0 }).n } })) return null

  const x = model.locked(withBus(model, s0)),
    { shuttle, stranded } = model.solve(x)
  if (!shuttle) {
    await put({ bus: null })
    return out
  }
  const bus: NonNullable<Apart['bus']> = {
    tried: s0.buses > 0 ? null : { early: sooner(x) - sooner(s0), buses: x.buses },
    now: stranded,
    heed: model.left({ ...x, heed: HEED }),
  }
  if (await put({ bus })) return null
  // 发车表一班不动，去处不重排，只把路上的时间拉长。车回来晚了，同一辆车的下一班也跟着晚
  const drive = new Map(shuttle.stops.map((y) => [y.stop, y.driveMin])),
    r = walkTable({
      net: model.network(x),
      foot: model.footOf(x.service, x.lastMile),
      runs: shuttle.runs,
      minutes: (stop) => drive.get(stop)! * SLOW,
      lastMileKm: x.lastMile,
      turnaround: SHUTTLE_DEFAULT.turnaround,
    })
  await put({ bus: { ...bus, slow: { left: stranded + r.lost, runs: r.runs, late: r.late, lost: r.lost } } })
  return out
}

export interface Row {
  id: 'inside' | 'change' | 'heed' | 'slow'
  name: string
  /** 假设的是什么 */
  if: string
  /** 「约 4,000 变成」；没变就没有 */
  from?: string
  /** 「约 4,600 到 6,200 人」；还没算到就没有 */
  to?: string
  say?: string
}
/** 差得不到这么多，就说差别不大 */
const small = (from: number, to: number) => Math.abs(gap(from, to)) < Math.max(30, from * 0.05)
const turn = (from: number, ...to: number[]): Pick<Row, 'from' | 'to'> => {
  const [a, ...b] = [from, ...to].map(about),
    same = b[0] === b[b.length - 1]
  if (same && a === b[0]) return { to: from < 1 ? '仍然都赶得上' : `还是约 ${a} 人` }
  return { from: `约 ${a} 变成`, to: `约 ${same ? b[0] : `${b[0]} 到 ${b[b.length - 1]}`} 人` }
}
/** 四条各写一行：假设什么，从多少变到多少，一句说明什么 */
export function rowsOf(a: Apart, name: (station: number) => string): { own: Row[]; bus: Row[] } {
  const { inside: i, change: c, bus: b } = a,
    top = c?.most
  return {
    own: [
      {
        id: 'inside',
        name: '从闸机走到站台',
        if: `每人多花 ${INSIDE[0]} 到 ${INSIDE[1]} 分钟`,
        ...(i && {
          ...turn(a.now, ...i),
          say: small(a.now, i[1])
            ? '站里多走几分钟，这一场差不了几个人。'
            : '只会往多里变，首屏没有算进去。平时拿表从闸机走到站台量一趟，这一条就能定下来。',
        }),
      },
      {
        id: 'change',
        name: '换乘多留一点时间',
        if: `至少留 ${CHANGE} 分钟，同台换乘除外`,
        ...(c && {
          ...turn(a.now, c.left),
          say: `${small(a.now, c.left) ? '总数变得不多，' : ''}${
            c.moved && top
              ? `要紧的是单个片区：${c.all} 个站里有 ${c.moved} 个，最晚几点走要提前 ${NOTABLE} 分钟以上。提前最多的是${placeText(name(top.station)).replace(/^(?=[\dA-Z])/, ' ')}，从 ${hm(top.from)} 变成 ${hm(top.to)}。`
              : `没有哪个站最晚几点走要提前 ${NOTABLE} 分钟以上。`
          }`,
        }),
      },
    ],
    bus:
      b === null
        ? []
        : [
            {
              id: 'heed',
              name: '一半人不听引导',
              if: '出门时还有车、要排队的人，只有一半肯去坐',
              ...(b?.heed != null && {
                ...turn(b.now, b.heed),
                say: small(b.now, b.heed)
                  ? '这一场差别不大。出门时就没车的人，算都去坐。'
                  : '没人指路，他们不知道自己排到最后会没车。出门时就没车的人，算都去坐。',
              }),
            },
            {
              id: 'slow',
              name: '接驳车路上堵',
              if: '每一趟多花一半时间',
              ...(b?.slow && {
                ...turn(b.now, b.slow.left),
                say: b.slow.late
                  ? `发车表不改，${b.slow.runs} 班里有 ${b.slow.late} 班到站时会有人接不上末班，约 ${about(b.slow.lost)} 人要另叫车。`
                  : `发车表不改，${b.slow.runs} 班也都能把人送到家。`,
              }),
            },
          ],
  }
}
/** 后两条按哪一套接驳车算的 */
export const busSay = (b: Apart['bus']): string =>
  b === undefined
    ? '下面两条只跟接驳车有关。'
    : b === null
      ? '接驳车的两条没有算：这一场赶不上的人太少、太散，派车也凑不满一班。'
      : b.tried
        ? `下面两条只跟接驳车有关。现在还没派车，先按${b.tried.early ? `早 ${b.tried.early} 分钟散、` : ''}派 ${b.tried.buses} 辆车试算，剩约 ${about(b.now)} 人。`
        : '下面两条只跟接驳车有关，按现在这套安排算。'
/** 这几条怎么算的，给要查证的人看 */
export const howOf = (a: Apart, lastMile: number): { name: string; text: string }[] => {
  const c = a.change,
    late = c ? Math.round(c.late / 10) * 10 : 0,
    quick = c ? -Math.round(c.queued / 10) * 10 : 0
  return [
    { name: '站内走路', text: '每个人到站台都晚这几分钟，站口放行快慢不变。' },
    {
      name: '换乘',
      text: '现在不同线路之间的换乘，有两成只按 1 分钟算。时刻表数据里记成 0 分钟的六个站，是走到对面就上车的同台换乘，没有动：国家图书馆、北京西站、郭公庄、朱辛庄、阎村东、东坝北。',
    },
    ...(c
      ? [
          {
            name: '几个站要提前',
            text: `按下车后 ${lastMile} 公里以内能自己解决，是 ${c.moved} 个站；非要一直坐到本站，是 ${c.strict} 个。`,
          },
        ]
      : []),
    ...(c && c.left < a.now && late >= 10 && quick > late
      ? [
          {
            name: '总数为什么反而少',
            text: `出门时就没车的多了约 ${about(late)} 人，排队耽误的少了约 ${about(quick)} 人。`,
          },
        ]
      : []),
    ...(a.bus
      ? [
          { name: '听引导', text: '少去的一半照旧去排地铁，能赶上几个算几个。车开往哪几个站不变，照来的人发车。' },
          { name: '路上堵', text: '开往哪几个站不重排。车回来晚了，同一辆车的下一班也跟着晚发。' },
        ]
      : []),
  ]
}
