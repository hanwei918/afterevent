/** 引导员小卡：一个位置一张，一张 A4 剪四张，揣在兜里。只写他站的那个位置要知道的：
 *  在哪、几点到、几点最挤、末班几点、过了末班跟人怎么说 */
import { about, tidy } from '../text/text.ts'
import { clock as hm } from '../../engine/network.ts'
import { crewOf } from './brief.ts'
import { doorText, type Runsheet } from './runsheet.ts'
import type { Sheet } from './sheet.ts'

const list = (xs: string[]) => xs.join('、')

export interface Card {
  /** 牌号：A、B、C，对讲机里报牌号就知道是哪个位置 */
  id: string
  /** 站在哪 */
  at: string
  /** 几个人 */
  crew: string
  /** 几点做什么 */
  rows: [string, string][]
  /** 照着说的话 */
  say: string[]
}

export function cardsOf(r: Runsheet): Card[] {
  return spots(r).map((x, i) => ({ id: String.fromCharCode(65 + (i % 26)), ...x }))
}
type Spot = Omit<Card, 'id'>
function spots(r: Runsheet): Spot[] {
  const c = r.core,
    here = Math.min(...r.rows.filter((x) => x.steps?.some((y) => y.do === '到位')).map((x) => x.at), c.end - 15),
    crew = new Map(crewOf(r).map((x) => [x.where, x.n])),
    car = '网约车上车点',
    gates = r.gates.filter((x) => x.people >= 20).slice(0, 5),
    each = (where: string, n: number) => (crew.has(where) ? `${Math.max(1, Math.round(crew.get(where)! / n))} 人` : '')
  return [
    ...gates.map((g): Spot => {
      const last = [...g.lasts].sort((a, b) => a.at - b.at)
      return {
        at: `${g.station}站口`,
        crew: each('车站口', gates.length),
        rows: [
          [hm(here), '到位'],
          ...(g.peak >= 100 ? [[hm(g.peakAt), `队最长，约 ${about(g.peak)} 人`] as [string, string]] : []),
          ...last.slice(0, 6).map((x): [string, string] => [hm(x.at), tidy(`${x.line}往${x.toward}末班`)]),
          ...(g.doors ? [['出入口', doorText(g.doors)] as [string, string]] : []),
        ],
        say: [
          ...(last[0] ? [`「去${last[0].toward}方向的，${hm(last[0].at)} 是最后一班，请往前走。」`] : []),
          `「您要坐的末班已经开走了，请去${car}。」`,
        ],
      }
    }),
    ...r.stops.map(
      (s): Spot => ({
        at: `往${s.stop}的接驳车`,
        crew: '2 人',
        rows: [
          [hm(here), `到位，把牌子立好`],
          [hm(s.first), '头一班发车'],
          [hm(s.last), '最后一班发车，走了就撤牌'],
          ...s.drops.slice(0, 2).map((x): [string, string] => [hm(x.at), `起不再接去${list(x.names.slice(0, 3))}的`]),
        ],
        say: [
          `「去${list((s.call.length ? s.call : s.names).slice(0, 4))}的，请在这里上车。」`,
          `「这趟车开到${s.stop}，约 ${Math.round(s.drive)} 分钟。」`,
        ],
      }),
    ),
    {
      at: car,
      crew: each(car, 1),
      rows: [
        [hm(here), '到位，把方向牌立好'],
        [hm(c.end), '散场，去的片区已没车的人先到'],
        ...(c.plan >= 20 ? [['一共', `约 ${about(c.plan)} 人要在这里打车`] as [string, string]] : []),
      ],
      say: ['「请先叫好车再过来，按车牌尾号排队。」', '「老人、孩子和行动不便的，请到前面来。」'],
    },
  ]
}

export const PER = 4
export const cardText = (x: Card): string =>
  [`${x.id}　${x.at}（${x.crew}）`, ...x.rows.map((y) => y.join('　')), ...x.say].join('\n')

/** 四张一页 */
export function cardPages(r: Runsheet, facts: string): Sheet[] {
  const xs = cardsOf(r)
  return Array.from({ length: Math.ceil(xs.length / PER) }, (_, i) => ({
    title: '引导员小卡',
    end: hm(r.core.end),
    facts: facts.replace(/，按[^，]+时刻表$/, ''),
    lead: '',
    blocks: [],
    foot: '',
    cards: xs.slice(i * PER, (i + 1) * PER),
  }))
}
