/** 一个岗位一页：只写这个岗位要办的事，打出来拿在手里用。内容都从协调会单里取，全本在附件。
 *  片区太多、一页放不下时，先少写几个名字（写明一共几处），再把同一时刻的几条并成一段 */
import { about, at, lineText, tidy, worse } from '../text/text.ts'
import { clock as hm } from '../../engine/network.ts'
import { blocksOf, brief, briefText, costOf, CREW, crewOf, type Brief } from './brief.ts'
import { searchUri } from '../../amap/uri.ts'
import { enlarge, fits, sheetText, squeeze, type Block, type Sheet } from './sheet.ts'
import { AUTO_NOTE } from '../state/spot.ts'
import type { Way } from '../analysis/moves.ts'
import {
  changeText,
  doorText,
  lastText,
  leaveText,
  onwardText,
  signRows,
  type Board,
  type Row,
  type Runsheet,
  type Stop,
} from './runsheet.ts'

/** 按协调会上坐下来的次序 */
export const POSTS = ['现场指挥', '广播和大屏', '引导员', '接驳车队', '地铁', '公安和场馆', '主办方'] as const
export type Post = (typeof POSTS)[number]
/** 单独要得到的每一页 */
export const PAGES = ['协调会单', ...POSTS] as const

/** 写到多细：名单最多列几个名字；tight 是名字少写了还放不下，要并段、把细的留给附件；last 是还放不下，一站一行的表也并成一句 */
interface Level {
  n: number
  tight?: boolean
  last?: boolean
}
const LEVELS: Level[] = [
  ...[12, 10, 8, 6, 4, 3].map((n) => ({ n })),
  ...[6, 4, 3, 2].map((n) => ({ n, tight: true })),
  { n: 2, tight: true, last: true },
]

const list = (xs: string[]) => xs.join('、')
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const people = (n: number) => `约 ${about(n)} 人`
/** 名字最多写几个；自己带顿号的一项算一处，中间用分号 */
function some(xs: string[], n: number): string {
  const gap = xs.some((x) => x.includes('、')) ? '；' : '、'
  return xs.length > n + 1 ? `${xs.slice(0, n).join(gap)}等 ${xs.length} 处` : xs.join(gap)
}
/** 「A、B、C、D一带」「1 号线、2 号线、3 号线沿线」里的名字也一起少写 */
const short = (x: string, n: number): string =>
  x.replace(/((?:[^、，；。（）]+、){2,}[^、，；。（）]+?)(一带|沿线)/g, (all, names: string, end: string) => {
    const xs = names.split('、')
    return xs.length > n + 1 ? `${list(xs.slice(0, n))}等 ${xs.length} ${end === '一带' ? '站一带' : '条线沿线'}` : all
  })

/** 时间表里归这个岗位的几行，一行一件事 */
const evening = (r: Runsheet, who: RegExp): Block => ({
  title: '当晚',
  cols: [26, 160],
  rows: r.rows.filter((x) => who.test(x.who)).map((x) => [at(x.at), x.act]),
})
/** 引导员、车队的：带到哪块牌子、去哪些片区的人。names 是这一条要写的名字 */
function steps(
  r: Runsheet,
  who: RegExp,
  { n, tight }: Level,
  head: string[],
  names = (x: Row, k: number) => x.steps![k].who,
): Block {
  const rows = r.rows
    .filter((x) => x.steps && who.test(x.who))
    .map((x) => ({ at: at(x.at), xs: x.steps!.map((y, k) => [y.do, short(some(names(x, k), n), n)]) }))
  return tight
    ? {
        title: '当晚',
        cols: [26, 160],
        // 同一分钟的几件事并成一行，省出纸面
        rows: rows
          .filter((x, i) => rows.findIndex((y) => y.at === x.at) === i)
          .map((x) => [
            x.at,
            `${rows.flatMap((y) => (y.at === x.at ? y.xs.map((z) => z.join('：')) : [])).join('。')}。`,
          ]),
      }
    : {
        title: '当晚',
        head,
        cols: [25, 45, 116],
        rows: rows.flatMap((x) => x.xs.map((y, k) => [k ? '' : x.at, ...y])),
      }
}
/** 细的在附件里，实在放不下就只写头一句 */
const headOf = (what: string, { n, tight }: Level) => `${tight && n < 4 ? what.split(/[；。]/)[0] : what}。`
const before = (r: Runsheet, who: RegExp, level: Level): Block => ({
  title: '开演前要定的',
  cols: [30, 156],
  rows: r.before.filter((x) => who.test(x.who)).map((x) => [x.by, headOf(x.what, level)]),
})
/** 当晚走哪个口（公告写了才有）、多少人进了站还是赶不上 */
function noteOf(r: Runsheet): { note?: string } {
  const say = [
    ...r.gates.flatMap((g) => (g.doors ? [`${g.station}站${doorText(g.doors)}，公告见${g.doors.src[0]}。`] : [])),
    r.stuck ? `${people(r.stuck)}进站后仍赶不上末班，要从站内引出来，送到网约车上车点。` : '',
  ].join('')
  return say ? { note: say } : {}
}
/** 各站几点排得最长、末班几点 */
const stations = (r: Runsheet, lasts: boolean): Block => {
  const near = lasts ? null : r.core.mouths,
    { note = '' } = noteOf(r)
  return {
    title: '各站多少人',
    head: ['车站', '进站', '队伍最长', ...(lasts ? ['末班'] : near ? ['先到的口'] : [])],
    cols: lasts ? [28, 31, 40, 87] : near ? [40, 40, 52, 54] : [46, 46, 94],
    rows: r.gates
      .filter((g) => g.people >= 20)
      .map((g) => [
        g.station,
        people(g.people),
        g.peak >= 50 ? `${hm(g.peakAt)}，${people(g.peak)}` : '不排队',
        ...(lasts ? [g.lasts.map(lastText).join('；')] : near ? [near[g.station]?.main ?? '现场看'] : []),
      ]),
    ...((note || near) && { note: `${near ? `${NEAREST}。` : ''}${note}` }),
  }
}
/** 队伍排到多长做什么。米数和「看站口」同一个折算：每平方米 2.5 人、通道宽 10 米，25 个人排一米 */
const PER_METER = 25
const lineRules = (r: Runsheet, { last }: Level): Block | null => {
  const top = [...r.gates].sort((x, y) => y.peak - x.peak)[0],
    far = [...r.gates]
      .filter((g) => g !== top && g.peak < top.peak / 2 && g.people >= 20)
      .sort((x, y) => x.peak - y.peak)[0]
  if (last || !top || top.peak < 1500) return null
  const m = (n: number) => Math.max(20, Math.round(n / PER_METER / 10) * 10),
    a = m(top.peak / 3),
    b = m(top.peak * 1.15)
  return {
    title: `${top.station}站外排到多长，做什么`,
    head: ['队伍', '约多少人', '做什么'],
    cols: [34, 32, 120],
    rows: [
      [`${a} 米以内`, `${about(a * PER_METER)} 以内`, '照常放行'],
      [`${a} 到 ${b} 米`, `到 ${about(b * PER_METER)}`, '路上分批：放一批、停一批，队伍不许压到路口'],
      [
        `超过 ${b} 米`,
        `${about(b * PER_METER)} 以上`,
        `比推演的还长：先停止往这个站引${far ? `，改引到${far.station}站` : ''}，告诉现场指挥`,
      ],
    ],
    note: `推演里最长约 ${m(top.peak)} 米，${hm(top.peakAt)} 前后。每平方米按 2.5 人、通道宽 10 米折算；两条线是建议，由公安和场馆定。`,
  }
}
const NEAREST = '先到的口是高德列出的最近口，当晚开哪几个请地铁定'
/** 车站口的人各守哪个口，一站一行。没有高德的口名就不出，人数在最上面那句里 */
const mouthsOf = (r: Runsheet): Block | null => {
  const near = r.core.mouths
  return (
    near && {
      title: `守车站口的人站哪，每站 ${CREW.gate} 人`,
      head: ['车站', '先到的口', '排长了分流到', '进站'],
      cols: [44, 52, 52, 38],
      rows: r.gates
        .filter((g) => g.people >= 20)
        .map((g) => [g.station, near[g.station]?.main ?? '到了现场看', near[g.station]?.next ?? '', people(g.people)]),
      note: `${NEAREST}。`,
    }
  )
}
/** 上面那张表写不下时，并成一句放在纸头 */
const mouthsIn = (r: Runsheet): string => {
  const near = r.core.mouths,
    xs = r.gates.filter((g) => g.people >= 20 && near?.[g.station])
  return near && xs.length
    ? `车站口先到${list(xs.map((g) => `${g.station} ${near[g.station].main}`))}，是高德列出的最近口，开哪几个请地铁定。`
    : ''
}
/** 每块方向牌怎么写：大字是广播叫的名字，小字最多几个大站，写不下的都看大屏 */
const signsOf = (r: Runsheet, { n, tight }: Level): Block =>
  tight && n < 4
    ? {
        // 方向多到一页写不下：小字留给附件，换哪条线、大字、到点还在这里
        title: '方向牌怎么写',
        head: ['开往', '到站换什么', '大字', '到点'],
        cols: [30, 70, 44, 42],
        rows: signRows(r).map((x) => [x[0], x[1], x[2], x[4]]),
        note: '小字写哪几个站，照附件里的那张表。',
      }
    : {
        title: '方向牌怎么写',
        head: ['开往', '到站换什么', '大字', '小字，别的站看大屏', '到点'],
        cols: [27, 36, 32, 63, 28],
        rows: signRows(r),
      }

/** 连着三个以上的车号并成一段：7 到 16 */
export function spans(xs: number[]): string[] {
  const a = [...new Set(xs)].sort((x, y) => x - y),
    out: string[] = []
  for (let i = 0, j = 0; i < a.length; i = j + 1) {
    for (j = i; a[j + 1] === a[j] + 1; ) j++
    if (j - i >= 2) out.push(`${a[i]} 到 ${a[j]}`)
    else out.push(...a.slice(i, j + 1).map(String))
  }
  return out
}

/** 逐班发车：同一分钟发的写在一起，「22:13 1 号，22:14 2、3 号」 */
function runsText(x: Stop): string {
  const by = new Map<number, number[]>()
  for (const y of x.deps) by.set(y.at, [...(by.get(y.at) ?? []), y.car])
  return [...by].map(([t, cars]) => `${hm(t)} ${list(spans(cars))} 号`).join('，')
}
/** 大屏一行的短名字 */
const label = (x: Board): string =>
  `「${x.stop ?? { longer: '今晚延长', bus: '', off: '地铁接不上了', go: '直接去车站', ok: '时间充足' }[x.kind]}」`

type Page = { lead: string; small?: string; blocks: (Block | null)[] }
const MAKE: Record<Post, (r: Runsheet, b: Brief, level: Level) => Page> = {
  现场指挥: (r, b, { n }) => {
    const { core: c } = r,
      rest = r.late.filter((x) => x.end > c.end),
      ready: Partial<Record<Post, number>> = { 接驳车队: 30, 地铁: 60, 主办方: 60 },
      hit = (what: string, left: number | null | undefined, then: string) =>
        left == null ? [] : [[what, worse(c.plan, left) ? people(left) : '人数差不多', then]]
    return {
      lead: r.gates.some((g) => g.peak >= 50)
        ? '你定三件事：按不按这张单走，路上要不要分批，几点起不再往车站引。'
        : '你定两件事：按不按这张单走，几点起不再往车站引。',
      blocks: [
        blocksOf(b).tonight,
        {
          title: '出了岔子怎么办',
          head: ['出了什么事', '会剩多少人', '怎么办'],
          cols: [40, 44, 102],
          rows: [
            ...rest.map((x, i) => [
              `${at(x.end)} 才散场`,
              // 加密撑到几点是谈好了写在公告里的，晚散了不会自己往后挪：先按不挪算，肯挪的另写
              x.hold != null && worse(c.any ? x.plan : x.none, x.hold)
                ? `${people(c.any ? x.plan : x.none)}；加密仍 ${hm(c.dense?.until ?? c.end)} 收，${people(x.hold)}`
                : people(x.hold ?? (c.any ? x.plan : x.none)),
              [
                i
                  ? '同上，先请网约车加派'
                  : `按新时刻重出一张单子。${c.buses ? '来不及就把发车往后推同样几分钟；' : '来不及就照这一张做：'}换版、停止往车站引的钟点都不变，末班车不等人`,
              ].join(''),
            ]),
            ...hit(
              c.told.length ? '另外请延的没批下来' : '延时没批下来',
              c.refused,
              c.buses && c.refused != null && c.swap != null && c.refused - c.swap >= 50
                ? `这是车还照这张单开的数。车去哪几站是按延时排的，没批就要重新派：换成不延时的那一张，剩${people(c.swap)}；大屏上不写「今晚延长」`
                : `换成不延时的那一张${c.buses ? '，照样派车' : ''}；大屏上不写「今晚延长」`,
            ),
            ...hit('公告的延时取消了', c.without, '按不延重出一张单子，广播和大屏一起换'),
            ...hit('加密早收了 10 分钟', c.early, '马上请地铁再撑一会儿；站外的人往队伍短的站分'),
            ...hit(
              c.wider.length ? '站口没放开' : '站口没留通道',
              c.slow,
              [
                ...(c.wider.length ? ['当场请地铁多开闸机'] : []),
                ...(c.lane ? ['没留通道的，大屏上「走赶末班通道」那半句撤掉'] : []),
              ].join('；'),
            ),
            ...hit(
              '路上堵，接驳车单程慢一半',
              c.jam?.left,
              c.jam?.stops.length
                ? `${c.jam.stops.map((x) => `「${x.stop}」${hm(x.from)} 起`).join('、')}发的车，到站多半接不上末班。从那时起，把牌子下的人改领到网约车上车点；别的方向照发`
                : r.stops.some((x) => x.faces.some((f) => f.change.length))
                  ? '照样发车，每一班都还有过半的人接得上末班'
                  : '照样发车。这几个地方下车就到，晚一些到站，不影响回家',
            ),
            ...hit('接驳车没有来', c.nobus, '叫坐接驳车的那一句不念，请这些人去网约车上车点'),
            ...hit(
              `${c.shut?.station}站进不去`,
              c.shut?.left,
              `把人分到${list(r.gates.filter((g) => g.station !== c.shut?.station).map((g) => g.station))}站`,
            ),
          ],
        },
        {
          title: '谁在哪',
          head: ['岗位', '几点到位', '负责人', '电话'],
          cols: [44, 32, 50, 60],
          rows: postsOf(r)
            .filter((x) => x !== '现场指挥')
            .map((x) => [x, at(c.end - (ready[x] ?? 15)), '', '']),
        },
        {
          title: '各线最晚几点走出场馆。只给你看，不要念给观众',
          note: '没算安检和下站台，请再早 5 分钟。',
          head: ['回家坐到', '建议不晚于', '多少人'],
          cols: [118, 32, 36],
          rows: r.groups
            .filter((g) => g.state !== 'gone' && g.safe > 0)
            .sort((x, y) => x.safe - y.safe)
            .slice(0, n)
            .map((g) => [`${lineText(g.line)}：${list(g.areas.slice(0, 3))}`, leaveText(g, c.end), people(g.people)]),
        },
      ],
    }
  },

  广播和大屏: (r, _, { tight }) => {
    const vers = r.rows.filter((x) => x.ver),
      change = (x: Row, was: Board[]): string => {
        const now = x.board!.map(label),
          cut = was.map(label).filter((y) => !now.includes(y)),
          fresh = x.board!.filter((y) => y.fresh).map(label)
        return [fresh.length && `换${fresh.join('')}`, cut.length && `撤${cut.join('')}`].filter(Boolean).join('，')
      }
    return {
      lead: '一版念完停 10 秒，从头再念。到点整版换，不用记哪一句改了。',
      small: '不报还剩几分钟，不催；站名清单不念，看大屏。散场改了时刻，先问现场指挥再开播。',
      blocks: [
        {
          title: '广播',
          cols: [22, 20, 144],
          rows: vers.map((x) => [
            at(x.at),
            `第 ${x.ver} 版`,
            x.say ? x.say.map((y, i) => `${i + 1}. ${y}`).join('\n') : '广播照念，只换大屏',
          ]),
        },
        // 大屏的词不能删着写：放不下就都看附件
        tight
          ? null
          : {
              title: '大屏第 1 版',
              cols: [52, 134],
              rows: (vers[0]?.board ?? []).map((x) => [
                x.head,
                `${x.text}${x.kind === 'longer' ? '（地铁确认了再上屏）' : ''}`,
              ]),
            },
        {
          title: `${tight ? '' : '后面几版，'}大屏换哪几行（全文在附件里）`,
          cols: [22, 20, 144],
          rows: vers.slice(1).map((x, i) => [at(x.at), `第 ${x.ver} 版`, change(x, vers[i].board!)]),
        },
      ],
    }
  },

  引导员: (r, _, level) => {
    const c = r.core
    return {
      lead: '只做一件事：把人领到对的牌子下。拿不准的，先带到大屏前。',
      small: `一共约 ${costOf(r).crew} 人：${list(crewOf(r).map((x) => `${x.where} ${x.n} 人${level.n > 4 ? `（${x.how}）` : ''}`))}。这是按假设估的，人不够就先保${c.buses ? '上客车位和' : ''}车站口。${level.last ? mouthsIn(r) : ''}`,
      blocks: [
        {
          ...signsOf(r, level),
          title: `方向牌怎么写（接驳车在${c.pickup ?? '上客点'}，从场馆走约 ${c.walk} 分钟）`,
        },
        level.last ? null : mouthsOf(r),
        steps(r, /引导员/, level, ['几点', '带到哪、做什么', '去哪里的人']),
      ],
    }
  },

  接驳车队: (r, b, level) => {
    const c = r.core,
      runs = r.stops.reduce((a, x) => a + x.runs, 0),
      full = !level.tight || level.n > 3,
      // 照高德复核过的，有几班到站时接不上；没复核的，发车表里只排接得上的班次
      missed = new Map(c.check && !c.check.redone ? c.check.by.map((x) => [x.stop, x.at.length]) : [])
    return {
      lead: `${c.pickup ? '' : '上客点还没定，这张发车表先别发给司机。'}${c.buses} 辆车，${at(c.end - 30)} 前到${c.pickup ?? '上客点'}。首班 ${hm(Math.min(...r.stops.map((x) => x.first)))}，末班 ${hm(Math.max(...r.stops.map((x) => x.last)))}，共 ${runs} 班。`,
      blocks: [
        {
          ...blocksOf(b).buses!,
          title: '往哪开。到站前跟车上的人说一声换哪条线',
          head: ['导航到', '到站怎么走', '首班', '末班', '几班', '接得上末班', '几辆', '单程约'],
          cols: [26, 69, 15, 15, 11, 18, 15, 17],
          rows: r.stops.map((x) => [
            x.stop,
            x.faces
              .map(
                (y, i) =>
                  `${i ? `${hm(y.first)} 起，` : ''}${changeText(y, level.tight)}${level.tight && x.faces.length < 2 ? '' : `，去${list(y.big)}`}`,
              )
              .join('；'),
            hm(x.first),
            hm(x.last),
            `${x.runs}`,
            missed.get(x.stop) ? `${x.runs - missed.get(x.stop)!} 班` : '都接得上',
            x.cars ? `${x.cars}` : '跑回来的',
            `${Math.round(x.drive)} 分钟`,
          ]),
          note: `${aroundSay(r)}${r.stops.flatMap((x) => (x.why ? [`${x.why}。`] : [])).join('')}${c.drive}。司机用高德地图 App 或手机相机扫下面的码，在手机上看就直接点，从他当时的位置开始导航${c.meet ? `；上客点那个码按名字搜，点开搜到的那一处再导航` : ''}。${full ? '' : '每辆车几点发，看附件里的逐班发车表。'}${level.tight && r.stops.some((x) => x.faces.some((y) => y.change.some((z) => z.until))) ? '写着「几点及以前发车」的，再晚发的车到站就没有地铁了，乘客要骑车或打车，路上先说清楚。' : ''}`,
          codes: [
            ...(c.meet ? [{ name: '上客点', url: searchUri(c.meet.name, c.meet.near) }] : []),
            ...b.buses!.rows.map((x) => ({ name: x.stop, url: x.nav })),
          ],
        },
        c.check && !c.check.redone && c.check.by.length
          ? {
              title: `高德路况复核（${hm(c.check.at)} 查）：${c.check.runs} 班里这 ${c.check.late} 班接不上末班`,
              head: ['开往', '几点发的', '多少人'],
              cols: [28, 124, 34],
              rows: c.check.by.map((x) => [x.stop, list(x.at.map(hm)), people(x.lost)]),
              note: '这几班发车前先问现场指挥，接不上的人改领到网约车上车点。',
            }
          : null,
        // 方向太多的，一页写不下逐班：上面那张表有首末班，逐班的看附件
        full
          ? {
              title: `哪辆车几点发${c.idle > 0 ? `（另有 ${c.idle} 辆机动）` : ''}`,
              cols: [28, 158],
              rows: r.stops.map((x) => [x.stop, runsText(x)]),
            }
          : null,
        {
          ...steps(r, /接驳车队/, level, ['几点', '做什么', '哪些片区、多少人'], (x, k) =>
            // 请人去哪上车由引导员说，车队只要知道哪些人不再接、留几个人；放不下时省掉
            level.tight
              ? x.steps![k].who.map((y) =>
                  y.replace(/^去(.*)的接不上了.*/, '不再接去$1的人').replace(/，(后面的人|还在排队的人)去.*/, ''),
                )
              : x.steps![k].who,
          ),
          ...(!level.tight &&
            r.stops.some((x) => x.drops.length) && {
              note: '划掉的、说接不上了的片区，再发的车就不接了：到站已经没有地铁可换。',
            }),
        },
        level.tight ? null : before(r, /车队/, level),
      ],
    }
  },

  地铁: (r, _, level) => {
    const { longer, told, empties, dense, wider, lane } = r.core,
      asked = [
        ...(longer.length
          ? [`加 ${sum(longer.map((x) => x.trains))} 列车，${list(longer.map((x) => x.name))}延时`]
          : []),
        ...(empties ? [`在${list(empties.lines)}备 ${empties.trains} 列空车`] : []),
        ...(wider.length ? [`把${list(wider.map((x) => x.station))}站口放开`] : []),
        ...(lane ? ['每个站口留一条「赶末班」通道'] : []),
        ...(dense?.until ? [`加密撑到 ${hm(dense.until)}`] : []),
      ]
    return {
      lead: asked.length
        ? `请${asked.join('；')}。`
        : told.length
          ? '公告的延时请照办，没有另外请加车。'
          : '没有请地铁加车，请看住各站末班和站外队伍。',
      blocks: [
        {
          title: '请地铁办的',
          cols: [62, 124],
          // 从哪站几点发是这一页最要紧的，别的都省过了还放不下，才留给附件
          rows: r.metro.map((x) => [x.what, `${x.detail}${x.from && level.n > 2 ? `。${x.from}` : ''}`]),
          ...(level.n > 2 || !r.metro.some((x) => x.from) ? {} : { note: '加的车从哪站几点发，看附件。' }),
        },
        // 放不下时先省「没批会怎样」，别的页上也有；几点从哪站发车只有这一页写，最后才省
        before(r, /地铁/, level.tight ? { n: 2, tight: true } : level),
        stations(r, true),
        {
          title: '接驳车送人过去，请留人接应',
          cols: [28, 158],
          rows: r.waves.flatMap((x) =>
            onwardText(x)
              .filter((y) => y.includes('接应'))
              .map((y) => [x.stop, `${y}。`]),
          ),
        },
        evening(r, /地铁|车站/),
      ],
    }
  },

  公安和场馆: (r, _, level) => {
    const top = [...r.gates].sort((x, y) => y.peak - x.peak)[0]
    return {
      lead:
        top?.peak >= 50
          ? `${hm(top.peakAt)} 前后${top.station}站外队伍最长，${people(top.peak)}。路上要不要分批，看现场排队定。`
          : '各站外都不会排长队，照平时的方案放行。',
      blocks: [before(r, /公安|场馆|交管/, level), stations(r, false), lineRules(r, level), evening(r, /公安|场馆/)],
    }
  },

  主办方: (r, b, level) => {
    const { late, cost } = blocksOf(b),
      { n, tight } = level
    return {
      lead: b.say,
      small: b.range,
      blocks: [
        {
          title: '哪天以前找谁办什么',
          cols: [28, 36, 122],
          rows: r.before.map((x) => [x.by, x.who, headOf(x.what, level)]),
        },
        r.sms ? { title: '前一天发给观众的短信', cols: [186], rows: [[r.sms]], sms: true } : null,
        // 这两块协调会单上也有，放不下就看那一张。左边那块不写了，费用这块要占满整行，不然会挤到纸外
        tight ? null : late,
        tight && n < 4 ? null : tight && cost ? { ...cost, side: undefined, cols: [16, 170] } : cost,
      ],
    }
  },
}

/** 这一份单子里有事做的岗位：没派接驳车就没有车队 */
export const postsOf = (r: Runsheet): Post[] => POSTS.filter((x) => x !== '接驳车队' || r.stops.length > 0)

/** 单独一页的文字版；这一份单子里没有这个岗位的事时说一声 */
export function pageText(r: Runsheet, page: (typeof PAGES)[number], ways: Way[] = []): string {
  if (page === '协调会单') return briefText(brief(r, ways))
  const x = postPage(r, page)
  return x ? sheetText(x) : '现在的安排里没有接驳车，车队没有要做的事。'
}
/** 一个岗位的一页；没有这个岗位的事时是空的 */
export function postPage(r: Runsheet, post: Post): Sheet | null {
  if (!postsOf(r).includes(post)) return null
  const b = brief(r),
    contact: Block = {
      title: '联系',
      cols: [16, 40, 14, 40, 30, 46],
      rows: [['负责人', '', '电话', '', '现场指挥电话', '']],
    }
  let page!: Sheet
  for (const level of LEVELS) {
    const { lead, small, blocks } = MAKE[post](r, b, level)
    page = tidy({
      title: `${r.core.venue}散场：${post}`,
      post,
      end: b.end,
      facts: b.facts,
      lead,
      small,
      blocks: [...blocks, post === '现场指挥' ? null : contact].flatMap((x) => (x?.rows.length ? x : [])),
      foot: `${r.core.auto ? `${AUTO_NOTE}。` : ''}人数是仿真估算。和别的岗位对不上时，以协调会单为准；要看全本，翻后面的附件。`,
    })
    if (fits(page)) return enlarge(page)
    // 先把行挨紧，再少写几个名字
    if (fits({ ...page, dense: true })) return { ...page, dense: true }
  }
  return squeeze(page)
}

/** 哪几个方向要绕开散场人流：码里加了途经点的，要从上客点出发时再扫 */
function aroundSay(r: Runsheet): string {
  const xs = r.core.around.filter((x) => r.stops.some((y) => y.stop === x.stop)),
    yes = xs.filter((x) => x.via).map((x) => x.stop),
    no = xs.filter((x) => !x.via).map((x) => x.stop)
  return `${yes.length ? `去${yes.join('、')}的车，平时的路要从散场人流里穿过去：下面的码已经加了一个绕行点，从上客点出发时再扫。` : ''}${no.length ? `去${no.join('、')}的车，平时的路要穿过散场人流，一个绕行点绕不开，发车前先和交管说好走哪条路。` : ''}`
}
