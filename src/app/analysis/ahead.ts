/** 先写下来，等那一晚过去再对：开演以前写下的数，写下以后不改。
 *  数在 data/app/ahead.json，预先算一次，之后不改 */
import raw from '../../../data/app/ahead.json' with { type: 'json' }
import type { Scenario } from '../state/scenario.ts'
import { about, afterText, at, lineText, shareText } from '../text/text.ts'

/** 按某个散场时刻算出来的一组数。人数都取整到个位，时刻是当天零点起的分钟 */
export interface Look {
  end: number
  /** 这个时刻怎么来的 */ why: string
  /** 坐地铁的人 */ ride: number
  /** 赶不上、要另叫车的人 */ left: number
  /** 换 48 组假设，八成落在 low 到 high */ band: { low: number; mid: number; high: number }
  /** 公告的延时没有兑现会剩多少；没有公告的场次是 null */ without: number | null
  /** 最多的人最晚都得坐的那趟车；at 是最晚几点走出场馆 */
  train: { station: string; dep: number; line: string; toward: string; at: number; people: number } | null
  /** 从几点起，这时走出场馆的人过半没车；整夜都有车是 -1 */ half: number
  /** 最后几公里只肯自己走 1 公里、肯走 5 公里，各有多少人赶不上 */ mile: [number, number]
  /** 坐得上车的人，到几点开的那趟车走了就差不多都上了车 */ done: number
  /** 场馆周边各站进站多少人。只算坐地铁能到家的：走出来就到不了家的不算，哪怕他能先坐一段 */
  enter: [string, number][]
  /** 家门口的线比平时多排几趟：[哪条线, 在哪站数的, 照公告延出来几趟, 照惯例假设几趟]，两个方向合计 */
  more: [string, string, number, number][]
  /** 赶不上的人最多的几个片区、几个区 */ areas: [string, number][]
  zones: [string, number][]
}
export interface Show {
  id: string
  name: string
  date: string
  /** 当时用的全部设定，照它能原样再算一遍 */ given: Scenario
  /** 头一个是主要看的散场时刻，后面的是别的说法 */ looks: Look[]
}
/** 一次写一行。头一行是最早写下的，往后每一行都要说改了什么 */
export interface Written {
  day: string
  why: string
  shows: Show[]
}
export const WRITTEN = raw as unknown as Written[]

/** 「次日 0:30」「23:00」 */
export const when = (t: number): string => at(t).replace(/^次日 0/, '次日 ')
/** 「12 月 29 日」。不带星期：摆在一行里太长 */
export const dayOf = (d: string): string => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8))} 日`

/** 夹在中文里的时刻：数字开头的，前面空一格 */
const gapTo = (x: string): string => `${/^\d/.test(x) ? ' ' : ''}${x} `
const range = (x: Look): string => `约 ${about(x.band.low)} 到 ${about(x.band.high)} 人之间`
/** 不点开就看得见的：哪一场、多少人、误差多大 */
export const shortOf = (x: Show): [string, string, string] => {
  const y = x.looks[0]
  return [
    `${dayOf(x.date)}，${x.name}，${when(y.end)} 散`,
    `约 ${about(y.left)} 人赶不上，要另叫车`,
    `换 48 组假设，八成落在${range(y)}。${y.without == null ? '' : `公告的延时要是没有兑现，就有约 ${about(y.without)} 人。`}`,
  ]
}
/** 多开几趟，一条线一句。公告没写列数和间隔，照惯例加的更只是我们的假设，都要说明 */
const moreText = ([l, n, told, usual]: Look['more'][number]): string =>
  told
    ? `${lineText(l)}在${n}站，两个方向一共多 ${told + usual} 趟。其中 ${told} 趟是照公告延时，公告没写间隔，按 10 分钟一趟排；${usual} 趟是照惯例加开，公告没说，是我们的假设。`
    : `没有公告。照惯例，假设${afterText(l)}在${n}站两个方向一共加开 ${usual} 趟。`
/** 点开以后逐条写：[说的是什么, 怎么说] */
export function rowsOf(x: Show): [string, string][] {
  const y = x.looks[0],
    s = x.given,
    told = s.notice ?? [],
    out: [string, string][] = [
      [
        '按什么算',
        `${s.attendance.toLocaleString('zh-CN')} 人，${shareText(s.metroShare).trim()}坐地铁，约 ${about(y.ride)} 人。${
          told.length
            ? `照公告，${told.map((n) => `${lineText(n.line)}${n.station}站`).join('、')}双向加车到${gapTo(when(told[0].until)).trimEnd()}。公告说后面还会调整，调整了也要照新的重算。`
            : '没查到延时的公告，按平时的末班算。'
        }`,
      ],
    ]
  if (y.train)
    out.push([
      '最晚坐哪趟',
      `约 ${about(y.train.people)} 人最晚都得坐同一趟车：${when(y.train.dep)} 从${y.train.station}站开出的${afterText(y.train.line)}，往${y.train.toward}。${when(y.train.at)} 以后才走出场馆，就赶不上它。`,
    ])
  if (y.half >= 0)
    out.push([
      '几点过半没车',
      y.half < y.end
        ? `${when(y.half)} 起走出场馆的人就过半没车，比散场还早。`
        : `${when(y.half)} 起走出场馆的人，过半没有车能到家。`,
    ])
  out.push(
    [
      '去哪的最多',
      `${y.zones
        .slice(0, 3)
        .map(([n, k]) => `${n}约 ${about(k)} 人`)
        .join('，')}。按站看，最多的是${y.areas
        .slice(0, 3)
        .map(([n]) => n)
        .join('、')}，人最多的一站也只有约 ${about(y.areas[0][1])} 人，很分散。`,
    ],
    ['多开几趟', y.more.map(moreText).join('')],
    [
      '进站多少人',
      `${y.enter
        .filter(([, k]) => k >= 50)
        .map(([n, k]) => `${n}站约 ${about(k)} 人`)
        .join('，')}。只算坐地铁能到家的。先坐一段再打车的、不看演出的普通乘客，都没算进来，所以公布的数应该比它大。`,
    ],
    ['几点疏散完', `坐得上车的人，到${gapTo(when(y.done))}那趟车开走，就差不多都上了车。`],
    [
      '最后几公里',
      `下了地铁，离家还有几公里，肯自己走、骑车或打车多远，对这几个数影响最大，也没有公开消息可以对。我们按 ${s.lastMile} 公里算。只肯 1 公里，约 ${about(y.mile[0])} 人赶不上；肯 5 公里，约 ${about(y.mile[1])} 人。`,
    ],
  )
  for (const z of x.looks.slice(1))
    out.push([
      `要是${gapTo(when(z.end))}散`,
      z.left > z.ride * 0.95
        ? `坐地铁的约 ${about(z.ride)} 人，几乎都赶不上。这个时刻的由来：${z.why}。`
        : `约 ${about(z.left)} 人赶不上，八成落在${range(z)}。这个时刻的由来：${z.why}。`,
    ])
  return out
}
/** 页面怎么摆：头一次写的永远在最前面，那句「写下以后不改」说的就是它。
 *  后来改的，每改一次单独一块，标明哪天改的、改了什么，不能混进前面那一份 */
export function layout(all: Written[]): { day: string; shows: Show[]; later: { title: string; shows: Show[] }[] } {
  const [first, ...rest] = all
  return {
    day: dayOf(first.day),
    shows: first.shows,
    later: rest.map((x) => ({ title: `${dayOf(x.day)}改过：${x.why}`, shows: x.shows })),
  }
}

/** 事后拿什么公开的消息来对：[拿什么, 从哪看, 对不上说明什么] */
export const CHECKS: [string, string, string][] = [
  ['人数和时刻', '看媒体报道和主办方公布的。', '和假设不一样，不算对错。先换成真的，再算一遍，然后才往下比。'],
  ['多开几趟', '当晚、次日公布的加开列数：1 号线看北京地铁，4 号线看京港地铁。', '和我们排的不一样，也要照真的重算。'],
  [
    '进站多少人',
    '看官方通报。平时不公布，2025 年 3 月工体那场公布过四个站的合计。',
    '公布的比我们写的大一些，是正常的。比我们写的还小，多半是坐地铁的比例估高了，或者散得比我们想的慢。',
  ],
  ['几点疏散完', '看官方通报和媒体报道。', '差得多，是走路快慢，或者多久走空场馆，假设得不对。'],
  [
    '全网客运量',
    '北京地铁次日会公布，但对不出什么。',
    '这三场赶不上的人，走出来时就已经没有能到家的车，和车上挤不挤无关。车上已占的位子从三成改到七成，三场的人数都没变。',
  ],
]
