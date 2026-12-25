/** 协调会上人手一张的那一页：要谁拍什么板、当晚几点做什么、多少人多少钱。
 *  只从协调会单（runsheet.ts）里取数，不另算。怎么排、放不放得下一张 A4，看 sheet.ts */
import { BUS_LOAD, type Model, type Scenario } from '../state/scenario.ts'
import { dueText, overdue, STAGES, type Stage } from '../analysis/due.ts'
import { about, at, dateText, tidy, worse } from '../text/text.ts'
import { clock as hm } from '../../engine/network.ts'
import { driveUri } from '../../amap/uri.ts'
import { RULE } from '../analysis/proof.ts'
import { fits, RULER, squeeze, type Block, type Mark, type Scale, type Sheet } from './sheet.ts'
import { AUTO_NOTE } from '../state/spot.ts'
import { type Core, type Extra, type Face, type Late, type Runsheet, type Stop } from './runsheet.ts'
import type { Way } from '../analysis/moves.ts'
import { cabsOf, cabsJam, cabsPoints } from '../analysis/cabs.ts'

/** 每处放几个引导员。没查到公开的配比，都是我们的假设，要改就改这里 */
export const CREW = {
  /** 每个同时上客的车位 */
  bay: 1,
  /** 每块方向牌：接驳车一个方向一块，网约车上车点一块 */
  sign: 2,
  /** 每个有人进站的车站：按两个口、每口两人 */
  gate: 4,
  /** 每条赶末班的通道：守在口上问去哪条线 */
  lane: 1,
  /** 网约车上车点：每多少个要打车的人放一个，最少几个 */
  carEach: 300,
  carMin: 2,
}
/** 包车价的出处。公告没写座位数，也没说包不包夜间，所以只能叫「估」 */
const YUAN_FROM = '北京经开区 2025 年 3 月的成交价'

/** 方向牌的一面管的那一拨车 */
export interface Leg {
  /** 牌子翻面前还是翻面后，写成钟点：「22:46 前」「22:46 起」 */ face: string
  change: string
  call: string
  first: string
  last: string
  until: string
  runs: number
}

export interface Ask {
  who: string
  what: string
  /** 最晚几号前 */
  by: string
  /** 活动还没到，这个日子已经过了 */
  past: boolean
  /** 不批会怎样；还没算完是空的 */
  risk: string
  /** 放不下时，挪到整张表下面写的那一句 */
  aside?: string
  /** 不批会剩多少人，画在尺子上比长短；说的不是剩多少人时没有 */
  left?: number
  /** 没批、当晚又来不及改派，剩的还要多：浅色接着画到这里 */
  most?: number
  /** 一张纸放不下时改写的短句；again 是这一张别处也写着，放不下时先省掉。下面几处一样 */
  short?: string
  /** 「不批会怎样」的短句 */ riskShort?: string
  again?: boolean
}
export interface Brief {
  title: string
  /** 几点散场 */
  end: string
  /** 哪天、几点散、多少人 */
  facts: string
  /** 不做安排剩多少人，照这张单剩多少人 */
  say: string
  /** 八成情形；误差范围没算完时是空的 */
  range: string
  /** 定稿前还没定的事 */
  todo: string[]
  /** 同样两个数，画成一把尺子 */
  none: Mark
  plan?: Mark
  /** 照这张单，放进高德的路况里走一遍 */
  check?: Mark
  /** 要当场拍板的几件事，签字格由界面留 */
  asks: Ask[]
  tonight: { at: string; who: string; act: string; short?: string; again?: boolean }[]
  /** 接驳车每个方向一行；没派车是空的 */
  buses: {
    rows: {
      stop: string
      /** 到站以后换哪条线；下车就到的是空的 */ change: string
      /** 广播里叫的名字 */ call: string
      first: string
      last: string
      /** 最晚几点发的车还接得上地铁；要翻面的看 legs */ until: string
      legs: Leg[]
      runs: number
      cars: number
      /** 单程几分钟 */ drive: number
      /** 司机扫码导航的链接 */ nav: string
    }[]
    /** 离场馆不远的去处，为什么不让人自己走 */ why: string
    note: string
  } | null
  /** 晚散几分钟各剩多少人；没算完时是空的。没配对策时没有 plan */
  late: { end: string; none: string; plan?: string; hold?: string }[]
  /** 上面 hold 那一行叫什么：加密仍照原来的钟点收 */
  held: string
  /** 提前散没做到、加密又按提前的钟点收，比什么都不安排还糟：提醒一句。不会这样时是空的 */
  heldNote: string
  /** 人和钱 */
  cost: { what: string; much: string; how: string; short?: string; again?: boolean }[]
  /** 什么安排都没定的时候，还能怎么办 */
  ways?: Way[]
  foot: string
  /** 放不下时的短落款 */
  tail: string
  /** 规定的原文，一个字都不改 */
  law: string
}

/** 「不批会怎样」要另外推演的几个设定：延时、空车没批；加密一列都不加，或者早收 10 分钟；站口没放开、通道没留；离场馆最近的站当晚封了。
 *  别的都照这张单，接驳去处也不变 */
export function whatIf(model: Model, s0: Scenario): Partial<Record<keyof Risks, Scenario>> {
  const s = model.locked(s0),
    [near, other] = model.gates(s)
  return {
    ...((s.specials > 0 || Object.values(s.extend).some((m) => m > 0)) && {
      refused: { ...s, extend: {}, oneWay: undefined, specials: 0 },
      // 车的去处是按延时排的。延时没批，还照原来的去处开，和重新派一遍，差得多
      ...(s0.buses > 0 && {
        swap: { ...s0, extend: {}, oneWay: undefined, specials: 0, onlyStops: undefined, specialEnd: undefined },
      }),
    }),
    // 定了提前散、又没提前成：车跟着原定时刻重新排，剩多少
    ...(s0.orig != null &&
      s0.buses > 0 && {
        kept: { ...s0, end: s0.orig, orig: undefined, onlyStops: undefined, specialEnd: undefined },
      }),
    ...(model.rushOf(s).some((x) => x.headway) && {
      early: { ...s, rushMin: s.rushMin - 10 },
      bare: { ...s, rushMin: 0 },
    }),
    ...((s.lane > 0 || Object.values(s.gateTo ?? {}).some((x) => x > 0)) && {
      slow: { ...s, gateTo: undefined, lane: 0 },
    }),
    ...(other && { shut: { ...s, closed: [...(s.closed ?? []), near.station] } }),
  }
}
/** 上面几个设定各剩多少人。直接并进 runsheet 的最后一个参数 */
export type Risks = Pick<Extra, 'refused' | 'swap' | 'kept' | 'early' | 'bare' | 'slow' | 'shut'>
/** 算出一个给一个 */
export function* risks(model: Model, s: Scenario): Generator<Risks> {
  const out: Risks = {}
  for (const [k, x] of Object.entries(whatIf(model, s)) as [keyof Risks, Scenario][]) {
    const left = model.left(x)
    if (k === 'shut') out.shut = { station: model.gates(s)[0].station, left }
    else out[k] = left
    yield { ...out }
  }
}

const list = (xs: string[]) => xs.join('、')
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const people = (n: number) => `约 ${about(n)} 人`
/** 接在汉字后面的时刻：「最晚 22:00」「最晚次日 00:10」 */
const when = (t: number) => at(t).replace(/^(?=\d)/, ' ')
const used = (r: Runsheet) => r.gates.filter((g) => g.people >= 20)
/** 照单执行时剩多少人；没配对策时就是不做安排的数 */
const left = (r: Runsheet, x: Late) => (r.core.any ? x.plan : x.none)

/** 要几个引导员，各放在哪 */
export function crewOf(r: Runsheet): { where: string; n: number; how: string }[] {
  const { bays, plan, lane } = r.core,
    signs = r.stops.length + 1,
    gates = used(r).length
  return [
    { where: '上客车位', n: bays * CREW.bay, how: `${bays} 个车位，每个 ${CREW.bay} 人` },
    { where: '方向牌', n: signs * CREW.sign, how: `${signs} 块牌子，每块 ${CREW.sign} 人` },
    { where: '车站口', n: gates * CREW.gate, how: `${gates} 个进站的站，每站 ${CREW.gate} 人` },
    { where: '赶末班通道', n: lane ? gates * CREW.lane : 0, how: `${gates} 个站，每条 ${CREW.lane} 人` },
    {
      where: '网约车上车点',
      n: Math.max(CREW.carMin, Math.ceil(plan / CREW.carEach)),
      how: `每 ${CREW.carEach} 个要打车的人放 1 人，最少 ${CREW.carMin} 人`,
    },
  ].filter((x) => x.n > 0)
}
/** 要花多少、要地铁多开几列 */
export function costOf(r: Runsheet): {
  crew: number
  buses: number
  /** 包车一共多少元 */ yuan: number
  /** 引导员工钱一共多少元；没填单价是空的，不替人编 */ pay: number | null
  trains: number
} {
  const { buses, longer, empties, yuan } = r.core,
    crew = sum(crewOf(r).map((x) => x.n))
  return {
    crew,
    buses,
    yuan: buses * yuan.bus,
    pay: yuan.crew && crew * yuan.crew,
    trains: sum(longer.map((x) => x.trains)) + (empties?.trains ?? 0),
  }
}
const wan = (yuan: number) => `约 ${(yuan / 10000).toFixed(1).replace(/\.0$/, '')} 万元`
const money = (yuan: number) => (yuan >= 1000 ? wan(yuan) : `约 ${Math.round(yuan)} 元`)
/** 摊到每位到场观众头上：「6 毛钱」「1.2 元」 */
export const eachSay = (yuan: number, people: number): string => {
  const x = yuan / Math.max(1, people)
  return x < 0.095
    ? '不到 1 毛钱'
    : x < 0.95
      ? `约 ${Math.round(x * 10)} 毛钱`
      : `约 ${x.toFixed(1).replace(/\.0$/, '')} 元`
}
/** 包车多送走一个人合多少钱。比打车还贵的，提醒先问打车补贴 */
export const busEach = (yuan: number, more: number): string => {
  if (yuan <= 0 || more < 20) return ''
  const x = yuan / more
  return `多送走约 ${about(more)} 人，每人约 ${Math.round(x)} 元${x > 100 ? '，先和打车补贴比价' : ''}`
}
/** 一共要花多少、合每人多少、哪些没算进去。车和工钱都没有时是空的 */
export function totalOf(r: Runsheet): { yuan: number; much: string; each: string; less: string } | null {
  const { yuan, pay, trains, buses } = costOf(r),
    all = yuan + (pay ?? 0),
    less = [...(pay == null ? ['引导员工钱'] : []), ...(buses ? [] : ['包车']), ...(trains ? ['地铁加开的费用'] : [])]
  return all
    ? {
        yuan: all,
        much: money(all),
        each: `合每位到场观众${eachSay(all, r.core.attendance)}`,
        less: less.length ? `不含${list(less)}` : '',
      }
    : null
}
/** 问答里答「要多少引导员」 */
export function crewSay(r: Runsheet): string {
  return tidy(
    `约 ${costOf(r).crew} 个引导员：${crewOf(r)
      .map((x) => `${x.where} ${x.n} 人（${x.how}）`)
      .join('；')}。每处放几个人是我们的假设，没查到公开的配比，请按自己的惯例改。场馆原有的安保不算在内。`,
  )
}
/** 问答里答「要花多少钱」 */
export function costSay(r: Runsheet): string {
  const { crew, buses, yuan, trains, pay } = costOf(r),
    { own, bus, crew: each } = r.core.yuan,
    one = bus.toLocaleString('zh-CN'),
    all = totalOf(r),
    wage =
      pay == null ? `引导员约 ${crew} 人，工钱也没有算。` : `引导员约 ${crew} 人，每人按 ${each} 元，${money(pay)}。`,
    end = all && buses ? `合起来${all.much}，${all.each}${all.less && `，${all.less}`}。` : ''
  if (own)
    return `${buses ? `${buses} 辆接驳车${wan(yuan)}，每辆按你填的 ${one} 元算。` : `现在的安排里没有接驳车，没有包车费。要包的话，按你填的每辆 ${one} 元算。`}${trains ? `请地铁多开 ${trains} 列车` : '地铁延时和加开'}要多少钱，没查到公开的标准，没有算。${wage}${end}`
  return [
    buses
      ? `${buses} 辆接驳车${wan(yuan)}，每辆按 ${one} 元的参考价估，`
      : `现在的安排里没有接驳车，没有包车费。要包的话，一辆大巴一晚的参考价约 ${one} 元，`,
    `是${YUAN_FROM}，一次 4 到 8 小时。公告没写座位数，也没说包不包夜间，请按实际报价改。`,
    `${trains ? `请地铁多开 ${trains} 列车` : '地铁延时和加开'}要多少钱，没查到公开的标准，没有算。${wage}`,
    end,
  ].join('')
}

const STEP: Record<Stage, string> = {
  apply: '随安全许可申请一起报',
  check: '最后核一遍',
  eve: '前一天',
  day: '当天',
}
/** 倒排日程：哪一步最晚哪天，各办什么 */
export const schedule = (r: Runsheet): { step: string; by: string; items: { who: string; what: string }[] }[] =>
  STAGES.flatMap((k) => {
    const xs = r.before.filter((x) => x.stage === k)
    return xs.length ? [{ step: STEP[k], by: xs[0].by, items: xs.map(({ who, what }) => ({ who, what })) }] : []
  })

/** 各方向末班：同一条线的两头写在一起。几个站都有的写最早那个站的，照它指路，到哪个站都不会晚；end 是最后收的那一班 */
function lastsOf(r: Runsheet): { first: number; end: number; text: string } | null {
  const m = new Map<string, Map<string, number>>()
  let end = 0,
    many = false
  for (const g of used(r))
    for (const x of g.lasts) {
      const by = m.get(x.line) ?? m.set(x.line, new Map()).get(x.line)!,
        had = by.get(x.toward)
      if (had != null && had !== x.at) many = true
      by.set(x.toward, Math.min(x.at, had ?? Infinity))
      end = Math.max(end, x.at)
    }
  const at = used(r).filter((g) => g.lasts.length),
    all = [...m]
      .map(([line, by]) => ({ line, to: [...by].sort((a, b) => a[1] - b[1]) }))
      .sort((a, b) => a.to[0][1] - b.to[0][1])
  return all.length
    ? {
        first: all[0].to[0][1],
        end,
        text: `${many ? '（几个站都有的，写最早那个站）' : at.length === 1 ? `（${at[0].station}站）` : ''}${all.map((x) => `${x.line}${list(x.to.map(([to, t]) => `往${to} ${hm(t)}`))}`).join('；')}`,
      }
    : null
}

function asksOf(r: Runsheet): Ask[] {
  const { core: c } = r,
    due = (k: Stage) => ({ by: dueText(k, c.date), past: overdue(k, c.date, c.today) }),
    risk = (when: string, n: number | null | undefined) =>
      n == null
        ? { risk: '' }
        : worse(c.plan, n)
          ? { risk: `${when}：剩${people(n)}`, left: n }
          : { risk: `${when}：人数差不多` },
    /** 延时没批：车照这张单开剩多少，车跟着改派剩多少。差不多时只写一个 */
    refused = (): Pick<Ask, 'risk' | 'left' | 'most'> => {
      const a = c.refused,
        b = c.swap
      if (!c.buses || a == null || b == null || a - b < 50) return risk('不批', a)
      return {
        risk: `不批，车跟着改派：${worse(c.plan, b) ? `剩${people(b)}` : '人数差不多'}；车还照这张单开：剩${people(a)}`,
        left: Math.max(b, c.plan),
        most: a,
      }
    },
    /** 没提前成：车还照这张单发，和车跟着改点，差得多，两个数都写，免得和「怎么办」那一页对不上 */
    stay = (): Pick<Ask, 'risk' | 'left' | 'most'> => {
      const a = late && left(r, late),
        b = c.kept,
        h = late?.hold
      // 加密撑到几点最要紧：和「现场指挥」那一页写同样两个数
      if (c.orig && a != null && h != null && c.dense?.until && worse(a, h))
        return {
          risk: `不提前：剩${people(a)}；加密仍到 ${hm(c.dense.until)} 收：剩${people(h)}`,
          left: Math.max(a, c.plan),
          most: h,
        }
      if (!c.orig || a == null || b == null || a - b < 50) return risk(c.orig ? '不提前' : '晚 10 分钟', a)
      return {
        risk: `不提前，车也不改点：剩${people(a)}；车跟着改点：剩${people(b)}`,
        left: Math.max(b, c.plan),
        most: a,
      }
    },
    /** 备车别只按默认假设备：八成情形的上限也写上 */
    most = c.range && c.range.high > c.plan * 1.2 ? `约 ${about(c.plan)} 到 ${about(c.range.high)} 人` : people(c.plan),
    top =
      c.range && c.range.high > c.plan * 1.2
        ? cabsOf(c.range.high, { cabBays: c.cabs.bays, cabMin: c.cabs.each })
        : null,
    // 提前散的，没提前就是晚到原定那一刻
    late = r.late.find((x) => x.end === (c.orig ?? c.end + 10)),
    same = new Set(c.longer.map((x) => x.minutes)).size === 1,
    until = [...new Set(c.told.map((x) => x.until))],
    peak = longest(r),
    // 不做安排时，散到这一刻，换哪组假设都有一成以上坐地铁的人回不去
    stop = c.limit != null && c.limit > c.end ? `；拖过${when(c.limit)}，换哪组假设都有一成以上赶不上` : '',
    thin = c.bare != null && worse(c.plan, c.bare) ? `一列不加：剩${people(c.bare)}；` : ''
  return [
    {
      who: '主办方',
      what: c.orig
        ? `提前到${when(c.end)} 散场（原定${when(c.orig)}），谁来叫停返场${stop}`
        : `最晚${when(c.end)} 散场，谁来叫停返场${stop}`,
      short: `${c.orig ? `提前到${when(c.end)} 散场（原定${when(c.orig)}）` : `最晚${when(c.end)} 散场`}，谁来叫停返场${stop && `，怎么都不过${when(c.limit!)}`}`,
      ...due('apply'),
      ...stay(),
    },
    ...(peak && peak.peak >= 500
      ? [
          {
            who: '公安、场馆',
            what: '各看台放行先后，路上在哪里分批',
            ...due('apply'),
            risk: `站外会排到${people(peak.peak)}`,
          },
        ]
      : [
          {
            who: '公安、场馆',
            what: '各看台放行先后，分区限流设在哪',
            ...due('apply'),
            risk: '站外不会排长队',
            again: true,
          },
        ]),
    ...(c.longer.length || c.empties
      ? [
          {
            who: '地铁',
            what: [
              ...(!c.longer.length
                ? []
                : same
                  ? [
                      `${list(c.longer.map((x) => x.name))}${c.longer.length > 1 ? '各' : ''}延 ${c.longer[0].minutes} 分钟，加 ${list(c.longer.map((x) => `${x.trains} 列`))}`,
                    ]
                  : c.longer.map((x) => `${x.name}延 ${x.minutes} 分钟，加 ${x.trains} 列`)),
              ...(c.empties ? [`${list(c.empties.lines)}备 ${c.empties.trains} 列空车`] : []),
            ].join('；'),
            ...due('apply'),
            ...refused(),
          },
        ]
      : []),
    ...(c.dense
      ? [
          {
            who: '地铁',
            what: `${list(c.dense.lines.map((x) => x.name))}照活动运行图加密，${c.dense.until ? (c.dense.more ? `比平时多撑 ${c.dense.more} 分钟，到${when(c.dense.until)}` : `撑到${when(c.dense.until)}`) : '一直到末班'}`,
            ...due('apply'),
            ...((x) => ({ ...x, risk: `${thin}${x.risk}` }))(
              risk(c.dense.more === 10 ? '不多撑' : '早收 10 分钟', c.early),
            ),
          },
        ]
      : []),
    ...(c.wider.length || c.lane
      ? [
          {
            who: '地铁、公安',
            what: [
              ...c.wider.map((x) => `${x.station}站口散场时每分钟放进 ${x.perMin} 人，开闸、免检、多开口都行`),
              ...(c.lane ? ['每个站口给赶末班的人留一条通道'] : []),
            ].join('；'),
            short: [
              ...c.wider.map((x) => `${x.station}站口每分钟放进 ${x.perMin} 人`),
              ...(c.lane ? ['每个站口留一条赶末班通道'] : []),
            ].join('；'),
            ...due('apply'),
            ...risk(c.wider.length ? '没放开' : '没留', c.slow),
          },
        ]
      : []),
    ...(c.buses
      ? [
          {
            who: '车队、交管',
            what: `${c.buses} 辆 49 座大巴；${c.pickup ? `在${c.pickup}上客，要能同时停 ${c.bays} 辆；定好 ` : `定好能同时停 ${c.bays} 辆的上客点、`}${r.stops.length} 个下客点`,
            ...due('apply'),
            ...risk('没有车', c.nobus),
          },
        ]
      : []),
    ...(c.plan >= 50
      ? [
          {
            who: '网约车平台',
            what: `定上车点，按多接${most}备车${c.ride ? `。${c.ride.say.replace(/。$/, '')}（高德 ${hm(c.ride.at)} 查）` : ''}`,
            short: `定上车点，按多接${most}备车`,
            ...(c.ride && {
              aside: `网约车和夜班车（高德 ${hm(c.ride.at)} 查）：${c.ride.say.replace(/^(剩下|还赶不上)的人里?，/, '').replace(/。$/, '')}。`,
            }),
            ...due('apply'),
            riskShort: `${c.cabs.bays} 个车位接 ${five(c.cabs.minutes)}${top ? ` 到 ${five(top.minutes)}` : ''} 分钟${top && cabsJam(top) && !cabsJam(c.cabs) ? '，备好第 2 处' : ''}`,
            risk: cabsJam(c.cabs)
              ? `${c.cabs.bays} 个车位要接约 ${five(c.cabs.minutes)} 分钟：${cabsPoints(c.cabs) > 3 ? '接不完，先谈提前散' : `设 ${cabsPoints(c.cabs)} 处，或先谈提前散`}`
              : `没定：${people(c.plan)}没处叫车；${c.cabs.bays} 个车位约 ${c.cabs.minutes} 分钟接完`,
          },
        ]
      : []),
    ...(used(r).length
      ? [
          {
            who: '地铁',
            what: `${r.gates.length > 2 ? `${r.gates[0].station}等 ${r.gates.length} 个站` : `${list(r.gates.map((g) => g.station))}站`}当晚开不开${r.gates.some((g) => g.doors) ? '，出入口是否和公告一致' : c.mouths?.[r.gates[0].station] ? `；${r.gates.length > 1 ? `${r.gates[0].station}站 ` : ''}${c.mouths[r.gates[0].station].main}当晚只进不出，行不行（高德列出的最近口）` : '，哪个口只进不出'}`,
            ...due('check'),
            ...risk(`${c.shut?.station}站进不去`, c.shut?.left),
          },
        ]
      : []),
    ...(c.askBus ? [{ who: '公交集团', what: c.askBus, ...due('check'), risk: '没问清就不往那边引' }] : []),
    ...(c.told.length
      ? [
          {
            who: '地铁',
            what: `核对公告的延时没有变：${until.map((t) => `${list(c.told.filter((x) => x.until === t).map((x) => `${x.line}${x.station}站`))}延到${when(t)}`).join('；')}`,
            ...due('day'),
            ...risk('不延', c.without),
            again: true,
          },
        ]
      : []),
  ]
}

/** 高德路况复核的结论，写在接驳车那一块。没查过也老实写 */
export function checkSay(c: Pick<Core, 'check'>): string {
  const x = c.check
  if (!x) return '还没用高德的路况复核。定稿前，按当晚同一时段查一次'
  return `${x.redone ? `高德路况：${hm(x.at)} 查，发车表已经按这个路况重排，剩${people(x.left)}` : `高德路况复核：${hm(x.at)} 查，发车表不改，剩${people(x.left)}，${x.runs} 班${x.late ? `里 ${x.late} 班接不上末班` : '都能把人送到家'}`}${x.from ? `，从${x.from}起步` : ''}${x.off ? '。查的不是散场那个时段，定稿前按当晚同一时段再查一次' : ''}`
}

/** 站外队伍排得最长的那个站 */
const longest = (r: Runsheet) => [...used(r)].sort((a, b) => b.peak - a.peak)[0]

function tonightOf(r: Runsheet): Brief['tonight'] {
  const { core: c } = r,
    out: ({ t: number } & Omit<Brief['tonight'][number], 'at'>)[] = [],
    add = (t: number, who: string, act: string, less?: { short?: string; again?: boolean }) =>
      out.push({ t, who, act, ...less }),
    peak = longest(r),
    lasts = lastsOf(r),
    /** 哪个站都没车了的那一行；散场时就没车的没有这一行 */
    stop = r.rows.find((x) => x.at === c.quit && x.steps?.[0].do === '不再往车站引'),
    last = r.rows.find((x) => x.at === c.quit && x.ver),
    asked = [
      ...(c.longer.length || c.told.length || c.empties ? ['延时下达了没有'] : []),
      ...(c.wider.length || c.lane ? ['站口安排好了没有'] : []),
    ]
  add(
    c.end - 60,
    '现场指挥',
    `核对几点散${asked.map((x) => `、${x}`).join('')}。差 10 分钟以上${asked.length ? '或没办成' : ''}，重出一张单子`,
  )
  if (c.buses)
    add(
      c.end - 30,
      '车队、引导员',
      `${c.buses} 辆车到${c.pickup ?? '上客点'}，按方向排好；${hm(c.end - 15)} 引导员到位，方向牌立好`,
      {
        short: `${c.buses} 辆车到${c.pickup ?? '上客点'}，按方向排好；${hm(c.end - 15)} 引导员到位${r.stops.length ? `；${hm(Math.min(...r.stops.map((x) => x.first)))} 发首班车` : '，方向牌立好'}`,
      },
    )
  else add(c.end - 15, '引导员', '到位，方向牌立好')
  add(
    c.end,
    '广播、大屏',
    `散场开播第 1 版${c.turns.length > 1 ? `；${list(c.turns.map((t) => hm(t)))} 各换一版` : c.turns.length ? `；${hm(c.turns[0])} 换第 2 版` : ''}`,
  )
  if (r.stops.length) {
    const first = Math.min(...r.stops.map((x) => x.first)),
      last = Math.max(...r.stops.map((x) => x.last))
    add(first, '车队', `发首班接驳车；末班 ${hm(last)}，发完撤牌`, { again: true })
  }
  if (peak && peak.peak >= 50)
    add(peak.peakAt, '公安、场馆', `${peak.station}站外队伍最长，${people(peak.peak)}。路上要不要分批，现场指挥定`, {
      short: `${peak.station}站外队伍最长，${people(peak.peak)}`,
    })
  if (c.dense?.until)
    add(
      c.dense.until - 10,
      '现场指挥',
      `站外还在排队，就请地铁先别收，把加密再撑一会儿（原定到${when(c.dense.until)}）`,
    )
  if (lasts && stop) {
    const clear = `${r.stuck ? `，还在站里的${people(r.stuck)}要引出来` : ''}。清站后告诉场馆`
    add(lasts.first, '地铁', `末班：${lasts.text}${clear}`, {
      short: `末班 ${lasts.first === lasts.end ? `${hm(lasts.first)} 收` : `${hm(lasts.first)} 到 ${hm(lasts.end)} 陆续收`}，看地铁那一页${r.stuck ? `；站里剩的${people(r.stuck)}引出来，清站后告诉场馆` : '。清站后告诉场馆'}`,
    })
  }
  if (stop)
    add(
      stop.at,
      `引导员${last ? '、广播' : ''}`,
      `不再往车站引，${stop.steps![0].who[0]}${last ? `；广播换第 ${last.ver} 版` : ''}`,
    )
  return out.sort((a, b) => a.t - b.t).map(({ t, ...x }) => ({ at: at(t), ...x }))
}

/** 各方向在广播里叫的名字，写得下一行的前几个；全的在引导员那一页。一个地名前后去过两个方向的，能不写就不写，免得看成两块牌子 */
const callOf = (x: Stop, all: Stop[]): string => {
  const names = x.call.length ? x.call : x.names.slice(0, 2),
    own = names.filter((y) => !all.some((z) => z !== x && z.call.includes(y)))
  return (own.length ? own : names).reduce((a, y) => (a.length + y.length < 7 ? `${a}、${y}` : a))
}
/** 到站以后换哪条线 */
const changeOf = (fs: Face[]): string => list([...new Set(fs.flatMap((f) => f.change.map((y) => y.line)))])
/** 这一面的车，最晚几点发的还接得上地铁。到最后一班都接得上的写「全部」；只断了一条线的，写明是哪条 */
const untilOf = (f: Face): string => {
  if (!f.change.length) return '不用换'
  const [cut] = f.change.filter((y) => y.until).sort((a, b) => a.until! - b.until!)
  return cut ? `${f.change.length > 1 ? `${cut.line} ` : ''}${hm(cut.until!)} 及以前` : '全部'
}
const keptOf = (f: Face): string[] => {
  const xs = f.big.filter((y) => !f.cut.some((z) => z.names.includes(y)))
  return (xs.length ? xs : f.big).slice(0, 2)
}
/** 牌子要翻面的方向，前后两拨车去的不是一处、断的钟点也不同：一面一行，和牌子上写的对得上 */
const legsOf = (x: Stop): Leg[] =>
  x.faces.length < 2
    ? []
    : x.faces.map((f, i) => ({
        // 牌子翻面的钟点，就是后一拨车的头一班
        face: i ? `${hm(f.first)} 起` : `${hm(x.faces[1].first)} 前`,
        change: changeOf([f]),
        // 中途要划掉的不写，免得和接着送它的那个方向重名
        call: list(keptOf(f)),
        first: hm(f.first),
        last: hm(f.last),
        until: untilOf(f),
        runs: f.runs,
      }))

/** 一页协调会单。ways 是还能怎么办，只在什么安排都没定的时候写 */
export function brief(r: Runsheet, ways: Way[] = []): Brief {
  const { core: c } = r,
    { yuan, trains, crew, pay } = costOf(r),
    all = totalOf(r),
    one = c.yuan.bus.toLocaleString('zh-CN'),
    wage = pay == null ? '工钱没有算' : `每人按 ${c.yuan.crew} 元，${money(pay)}`,
    runs = sum(r.stops.map((x) => x.runs)),
    per = busEach(yuan, (c.nobus ?? 0) - c.plan),
    cars = r.stops.flatMap((x) => x.deps.map((y) => y.car)),
    /** 跑得最多的那辆车跑几趟 */
    trips = Math.max(0, ...cars.map((k) => cars.filter((y) => y === k).length)),
    bad = worse(c.none, c.plan),
    held = !!c.dense?.until && r.late.some((x) => x.hold != null && worse(left(r, x), x.hold))
  return tidy({
    title: `${c.full}散场协调会单`,
    end: at(c.end),
    facts: `${c.name ? `${c.name}，` : ''}${c.venue}，${c.date ? `${c.date.slice(0, 4)} 年 ${dateText(c.date)}` : '日期待定'}，${at(c.end)} 散场${c.orig ? `（原定 ${hm(c.orig)}）` : ''}，${c.attendance.toLocaleString('zh-CN')} 人到场，按${c.service}时刻表${c.date && c.date < c.today ? '。这一场已经办完，单子是重排的样张' : ''}`,
    say: `${c.told.length ? '按公告的延时' : '不做安排'}${c.orig ? `、照原定${when(c.orig)} 散` : ''}，${people(c.none)}赶不上回家的地铁${
      !c.any
        ? '。'
        : bad
          ? `；照这张单反而变成${people(c.plan)}，不要照这一份执行。`
          : `；${c.told.length ? '再' : ''}照这张单做，还剩${people(c.plan)}${c.range && c.range.high >= 50 ? `，八成情形 ${about(c.range.low)} 到 ${about(c.range.high)} 人${c.range.mid != null ? `，正中间约 ${about(c.range.mid)} 人` : ''}` : ''}。${c.check && !c.check.redone ? `按高德 ${hm(c.check.at)} 的路况，剩${people(c.check.left)}。` : ''}`
    }`,
    range: c.range
      ? `人数是仿真估算${c.any ? `，范围是换 48 组假设重算的。备车、备人按上限想。` : `：换 48 组假设重算，八成情形在 ${about(c.range.low)} 到 ${about(c.range.high)} 人之间。`}`
      : '',
    none: {
      name: c.told.length ? '照公告' : '不做安排',
      n: c.none,
      ...((c.any ? c.range?.was : c.range) && { range: c.any ? c.range!.was : c.range! }),
    },
    ...(c.any && { plan: { name: '照这张单', n: c.plan, ...(c.range && { range: c.range }) } }),
    // 重排过的，人数就是照那个路况算的，不用再画一根
    ...(c.any &&
      c.check &&
      !c.check.redone && {
        check: {
          name: '按高德路况',
          n: c.check.left,
          note: `${hm(c.check.at)} 查，${c.check.late ? `${c.check.late} 班接不上` : '班班都能把人送到家'}`,
        },
      }),
    todo: [
      ...(c.date ? [] : ['活动日期']),
      ...(c.buses && !c.pickup ? ['接驳车上客点'] : []),
      ...(c.buses && !c.yuan.own ? ['包车报价'] : []),
    ],
    asks: asksOf(r),
    tonight: tonightOf(r),
    buses: r.stops.length
      ? {
          why: r.stops.flatMap((x) => (x.why ? [`${x.why}。`] : [])).join(''),
          rows: r.stops.map((x) => ({
            stop: x.stop,
            change: changeOf(x.faces),
            call: callOf(x, r.stops),
            first: hm(x.first),
            last: hm(x.last),
            until: untilOf(x.faces[0]),
            legs: legsOf(x),
            runs: x.runs,
            cars: x.cars,
            drive: Math.round(x.drive),
            nav: driveUri(null, x.to, c.around.find((y) => y.stop === x.stop)?.via),
          })),
          note: `${r.stops.some((x) => x.faces.some((y) => y.change.some((z) => z.until))) ? WHICH : ''}${checkSay(c)}。共 ${runs} 班${trips > 1 ? `，一辆车最多跑 ${trips} 趟（几辆按第一趟算）` : ''}，一班按坐 ${BUS_LOAD} 人算，约 ${about(runs * BUS_LOAD)} 个座位${c.idle > 0 ? `，另有 ${c.idle} 辆${c.idle > Math.max(2, c.buses * 0.1) ? '没排上班，可以少订' : '机动'}` : ''}。上客点${c.pickup ? `在${c.pickup}，从场馆走约 ${c.walk} 分钟` : `还没定，按从场馆走 ${c.walk} 分钟算`}`,
        }
      : null,
    late: r.late.map((x) => ({
      end: at(x.end),
      none: about(x.none),
      ...(c.any && { plan: about(x.plan) }),
      // 差得出来才另起一行：说好的加密不跟着往后挪
      ...(held && { hold: about(x.hold ?? (c.any ? x.plan : x.none)) }),
    })),
    held: c.dense?.until ? `加密仍 ${hm(c.dense.until)} 收` : '',
    heldNote:
      held && c.orig && c.dense?.until && r.late.some((x) => x.hold != null && worse(x.none, x.hold))
        ? `提前散要是没把握，请地铁仍撑到 ${hm(c.dense.until + c.orig - c.end)}；按提前的钟点收，比不安排还糟`
        : '',
    ...(ways.length > 0 && !c.any && { ways }),
    cost: [
      {
        what: '引导员',
        // 是后面几处加起来的，不取整：一加就对得上
        much: `约 ${crew} 人`,
        how: `${list(crewOf(r).map((x) => `${x.where} ${x.n} 人`))}。${wage}`,
        short: wage,
      },
      ...(c.buses
        ? [
            {
              what: '包车',
              much: `${c.buses} 辆${wan(yuan)}`,
              how: c.yuan.own
                ? `每辆按 ${one} 元，是自己填的价${per && `。${per}`}`
                : `每辆按 ${one} 元估，待核价：${YUAN_FROM}，夜间请另外询价${per && `。${per}`}`,
              short: `每辆按 ${one} 元${c.yuan.own ? '' : '估，待核价'}${per && `，${per.replace(/^.*?，每/, '多送走一')}`}`,
            },
          ]
        : []),
      ...(all ? [{ what: '合计', much: all.much, how: [all.each, all.less || '车和工钱都在内'].join('，') }] : []),
      ...(trains
        ? [
            {
              what: '地铁',
              much: `多开 ${trains} 列`,
              how: '没查到公开的收费标准，没有算钱',
              again: true,
            },
          ]
        : []),
    ],
    law: `依据：${RULE.from}：「${RULE.quote}」`,
    tail: `${c.auto ? `${AUTO_NOTE}。` : ''}人数是仿真估算，执行前要复核；离家 ${c.home} 公里内有站能到，算到家。`,
    foot: `${c.auto ? `${AUTO_NOTE}。` : ''}人数是仿真估算，执行前用实际售票和当日运行图复核；离家 ${c.home} 公里内有站能到，算能到家。引导员按假设估，可以改。细节见附件。`,
  })
}

/** 尺子画到多少人：几个数都放得下，格子取整 */
function scaleOf(b: Brief): Scale {
  const top = Math.max(
      100,
      ...[b.none, b.plan, b.check].flatMap((x) => (x ? [x.n, x.range?.high ?? 0] : [])),
      ...b.asks.map((x) => x.most ?? x.left ?? 0),
    ),
    unit = 10 ** Math.floor(Math.log10(top)),
    step = [0.2, 0.5, 1, 2, 5].map((k) => k * unit).find((k) => top / k <= 4.2)!
  return {
    none: b.none,
    ...(b.plan && { plan: b.plan }),
    ...(b.check && { check: b.check }),
    step,
    max: Math.ceil(top / step) * step,
  }
}

const WHICH = '哪一班接得上哪趟地铁，看车队那一页。'
/** 表里写着钟点的，过了这个点再发的车，坐的是哪些人 */
const AFTER = '更晚发的车只坐家在下车站附近的人，下车走路、骑车或短途打车。'
/** 接驳车方向太多、一张纸放不下时，只列班次最多的几个 */
const BUS_ROWS = 4
/** 一页单的几块。岗位页也用其中几块。放不下时，tight 1 换成短句，别处已经写了的先省掉；
 *  2、3 再把接驳车少列几行，最多 stops 个方向，别的在车队那一页 */
export function blocksOf(
  b: Brief,
  tight: 0 | 1 | 2 | 3 = 0,
  stops = BUS_ROWS,
): Record<'asks' | 'tonight' | 'buses' | 'late' | 'cost' | 'ways', Block | null> {
  const [x0] = b.late,
    short = tight > 0,
    all = b.buses?.rows ?? [],
    rows = tight < 2 ? all : [...all].sort((x, y) => y.runs - x.runs).slice(0, stops),
    rest = all.filter((x) => !rows.includes(x)),
    keep = <T extends { again?: boolean }>(xs: T[]) => (short ? xs.filter((x) => !x.again) : xs),
    asks = keep(b.asks),
    side = b.late.length > 1,
    past = [...new Set(b.asks.flatMap((x) => (x.past ? [x.by] : [])))],
    under = [
      past.length ? `写着「马上办」的，本该 ${list(past)}定下来，已经过了。` : '',
      ...(short ? asks.map((x) => x.aside ?? '') : []),
    ].join('')
  return {
    asks: {
      title: '要当场拍板的',
      head: ['找谁', '定什么', '最晚', '不批会怎样', '签字'],
      cols: [21, 59, 26, RULER.w, 22],
      rows: asks.map((x) => [
        x.who,
        ((short && x.short) || x.what).replace(tight > 2 ? /按多接约 [\d,]+ 到/ : /$^/, '按最多'),
        x.past ? '马上办' : x.by,
        ((short && x.riskShort) || x.risk).replace(tight > 2 ? '，备好第 2 处' : /$^/, ''),
        '',
      ]),
      bars: { col: 3, to: asks.map((x) => x.left ?? null), most: asks.map((x) => x.most ?? null) },
      ...(under && { note: under }),
    },
    tonight: {
      title: '当晚',
      cols: [23, 27, 136],
      rows: keep(b.tonight).map((x) => [x.at, x.who, (short && x.short) || x.act]),
    },
    buses: b.buses && {
      title: '接驳车',
      head: [
        '导航到',
        '到站换',
        '广播里叫',
        '首班',
        '末班',
        short ? '能换地铁到' : '这些班能换地铁',
        '几班',
        '几辆',
        '单程',
      ],
      cols: [25, 31, 27, 15, 15, 26, 11, 16, 20],
      rows: rows.flatMap((x) =>
        (x.legs.length ? x.legs : [{ ...x, face: '' }]).map((y, i) => [
          y.face ? `${x.stop}，${y.face}` : x.stop,
          y.change || '下车就到',
          y.call,
          y.first,
          y.last,
          short ? y.until.replace(/ 及以前/g, '') : y.until,
          `${y.runs}`,
          i ? '同一批车' : x.cars ? `${x.cars}` : '跑回来的',
          i ? '一样' : `约 ${x.drive} 分钟`,
        ]),
      ),
      note: `${tight < 2 && rows.some((x) => [x, ...x.legs].some((y) => /\d:/.test(y.until))) ? AFTER : ''}${rest.length ? `另外 ${rest.length} 个方向在车队那一页：${list(rest.map((x) => x.stop))}。` : ''}${tight > 2 ? '' : b.buses.why}${tight > 1 ? b.buses.note.replace(WHICH, '') : b.buses.note}。`,
      grid: true,
    },
    late:
      b.late.length > 1
        ? {
            title: x0.plan && b.buses ? '临时晚了，车仍按这张单发，约剩多少人' : '散场晚了，约剩多少人',
            // 从左到右一路往后数，过了零点不用每格都写「次日」
            head: ['几点散', ...b.late.map((x) => x.end.replace('次日 ', ''))],
            cols: [26, ...b.late.map(() => 14.5)],
            rows: [
              ...(tight > 2 && x0.plan ? [] : [[x0.plan ? '不安排' : '赶不上', ...b.late.map((x) => x.none)]]),
              ...(x0.plan ? [['照这张单', ...b.late.map((x) => x.plan!)]] : []),
              ...(x0.hold ? [[b.held, ...b.late.map((x) => x.hold!)]] : []),
            ],
            ...(tight < 3 && b.heldNote && { note: `${b.heldNote}。` }),
            grid: true,
          }
        : null,
    cost: {
      title: '人和钱',
      cols: side ? [15, 83] : [16, 170],
      rows: keep(b.cost).map((x) => [x.what, `${x.much}。${(short && x.short) || x.how}`]),
      ...(side && { side }),
    },
    ways: b.ways
      ? {
          title: '还能怎么办（这张单还没排进去，会上定了再重出一张）',
          head: ['做哪一样', '约剩多少人', '谁说了算'],
          cols: [82, 34, 70],
          rows: b.ways.map((x) => [x.what, about(x.left), x.who]),
        }
      : null,
  }
}
/** 分钟数约到 5 */
const five = (n: number): number => (n < 20 ? n : Math.round(n / 5) * 5)
const OFTEN = /，(八成情形[^。]*)(?=。$)/
/** 排成一张 A4。签字那一栏空着 */
export function briefSheet(b: Brief): Sheet {
  const page = (k: 0 | 1 | 2 | 3, more = false, todo = b.todo.length > 0, stops = BUS_ROWS): Sheet => {
    const { asks, tonight, buses, late, cost, ways } = blocksOf(b, k, stops)
    return {
      title: b.title,
      end: b.end,
      facts: b.facts,
      // 挤到最后一档：八成情形挪到小字里，大字少占一行
      lead: k > 2 ? b.say.replace(OFTEN, '') : b.say,
      small: k > 2 ? (OFTEN.exec(b.say)?.[1] ?? b.range) : b.range,
      ...(todo && {
        todo: `定稿前还差 ${b.todo.length} 项：${list(b.todo)}。定了再重出一张。`,
      }),
      scale: scaleOf(b),
      blocks: [asks, tonight, buses, late, cost, more ? ways : null].flatMap((y) => y ?? []),
      foot: `${b.law}\n${k ? b.tail : b.foot}`,
    }
  }
  // 纸底有地方才写还能怎么办，不为它把别的挤短
  // 事情多、纸紧时先不框「还差哪几项」：日期、上客点、报价在各自那一行都写着待定
  return (
    [
      page(0, true),
      ...(b.ways ? [page(0, true, false)] : []),
      page(0),
      page(1),
      page(0, false, false),
      page(1, false, false),
      squeeze(page(2, false, false)),
      squeeze(page(3, false, false)),
      squeeze(page(3, false, false, 3)),
    ].find(fits) ?? squeeze(page(3, false, false, 2))
  )
}

/** 复制到微信群里的文字版 */
export function briefText(b: Brief): string {
  return tidy(
    [
      b.title,
      b.facts,
      b.say + b.range,
      ...(b.todo.length ? [`定稿前还差：${list(b.todo)}。`] : []),
      '',
      '要当场拍板的',
      ...b.asks.map(
        (x, i) =>
          `${i + 1}. ${x.who}，${x.past ? `马上办，本该 ${x.by}` : x.by}：${x.what}。${x.risk ? `${x.risk}。` : ''}`,
      ),
      '',
      '当晚',
      ...b.tonight.map((x) => `${x.at}　${x.who}　${x.act}`),
      ...(b.buses
        ? [
            '',
            '接驳车',
            ...b.buses.rows.flatMap((x) => [
              ...(x.legs.length ? x.legs : [{ ...x, face: '' }]).map(
                (y, i) =>
                  `开往${x.stop}${y.face ? `（${y.face}）` : ''}${y.change ? `，到站换${/^\d/.test(y.change) ? ' ' : ''}${y.change}` : ''}（广播叫${y.call}）：${y.first}${y.last === y.first ? '' : ` 到 ${y.last}`}${/\d:/.test(y.until) ? `，还能换地铁的是${/^\d/.test(y.until) ? ' ' : ''}${y.until}发的车` : ''}，${y.runs} 班，${i ? '同一批车' : `${x.cars ? `${x.cars} 辆` : '用跑回来的车'}，单程约 ${x.drive} 分钟`}`,
              ),
            ]),
            `${b.buses.note}。司机导航的链接在车队那一页。`,
          ]
        : []),
      ...(b.late.length > 1
        ? [
            '',
            b.buses ? '临时晚了，车仍按这张单发，约剩多少人' : '散场晚了，约剩多少人',
            ...b.late.map(
              (x) =>
                `${x.end} 散场：${x.plan ? `不安排约 ${x.none} 人，照单约 ${x.plan} 人` : `约 ${x.none} 人`}${x.hold && x.hold !== (x.plan ?? x.none) ? `；${b.held}，约 ${x.hold} 人` : ''}`,
            ),
          ]
        : []),
      '',
      '人和钱',
      ...b.cost.map((x) => `${x.what}：${x.much}。${x.how}`),
      ...(b.ways
        ? [
            '',
            '还能怎么办（这张单还没排进去）',
            ...b.ways.map((x) => `${x.what}：剩约 ${about(x.left)} 人，${x.who}`),
            '',
          ]
        : []),
      b.foot,
      b.law,
    ].join('\n'),
  )
}
