/** 附件：协调会单全本。协调会单和岗位页删短了的，这里都写全。内容全从协调会单里取，排成一页页 A4 */
import { about, at, lineText } from '../text/text.ts'
import { clock as hm } from '../../engine/network.ts'
import { BUS_LOAD } from '../state/scenario.ts'
import { doorText, lastText, leaveText, onwardText, signOf, signRows, type Runsheet } from './runsheet.ts'
import { brief } from './brief.ts'
import { paginate, type Block, type Sheet } from './sheet.ts'

const people = (n: number) => `约 ${about(n)} 人`
/** 几点到几点 */
const span = (a: number, b: number) => (b > a ? `${at(a)} 到 ${hm(b)}` : at(a))

/** 只有打开网页时才有的几样：高德比我们早的末班 */
export interface Live {
  /** 执行前要向车站核的末班 */
  confirm?: { name: string; via?: string | null; ours: string; amap: string; gap: number }[]
  /** 按哪天查的、几点查的 */
  asked?: string
  /** 高德附带的甩站、停运提示 */
  alerts?: string[]
}

/** 逐班发车表。一行两班，省一半纸；左边一列看完再看右边 */
function runsOf(r: Runsheet): Block | null {
  const xs = r.stops
    .flatMap((x) => x.deps.map((y) => ({ ...y, stop: x.stop, drive: x.drive })))
    .sort((a, b) => a.at - b.at || a.car - b.car)
  if (!xs.length) return null
  const half = Math.ceil(xs.length / 2),
    cell = (x?: (typeof xs)[number]) =>
      x ? [at(x.at), `${x.car} 号`, x.stop, hm(Math.round(x.at + x.drive))] : ['', '', '', '']
  return {
    title: `逐班发车表，共 ${xs.length} 班`,
    head: ['发车', '车号', '开往', '到站', '发车', '车号', '开往', '到站'],
    cols: [24, 15, 36, 18, 24, 15, 36, 18],
    rows: xs.slice(0, half).map((x, i) => [...cell(x), ...cell(xs[i + half])]),
    note: '到站时刻按估的单程时间推。',
    grid: true,
  }
}

/** 接驳车的全名单。站名一多就是一长条，所以把几点撤收在左边，名单占满剩下的宽度 */
function namesOf(r: Runsheet): Block {
  return {
    title: '接驳车全名单，大屏滚动放，引导员手里留一份。早停的单写一行，到点撤掉',
    head: ['开往', '几点撤', '去这些地方的人'],
    cols: [28, 22, 136],
    rows: r.stops.flatMap((x) => signOf(x).map((y) => [x.stop, hm(y.until), y.names.join('、')])),
  }
}

export function annexBlocks(r: Runsheet, live: Live = {}): Block[] {
  const { core: c } = r,
    out: (Block | null)[] = [
      { title: '本单按这些算', cols: [34, 152], rows: r.facts, note: r.verdict },
      r.late.length > 1
        ? {
            title: '散场晚了怎么办',
            head: ['几点散', c.any ? '不做安排' : '赶不上', ...(c.any ? ['照这张单'] : []), '新增没车的线路'],
            cols: c.any ? [24, 28, 28, 106] : [24, 28, 134],
            rows: r.late.map((x) => [
              at(x.end),
              people(x.none),
              ...(c.any ? [people(x.plan)] : []),
              x.lost.length ? x.lost.join('、') : '无',
            ]),
            note: `${c.any ? '接驳方向不变，发车和换版的时刻按晚了几分钟顺延。' : ''}差 10 分钟以上，按新时刻重出一份。`,
            grid: true,
          }
        : null,
      {
        title: '开演前要定的事',
        head: ['最晚', '谁', '定什么', '联系人、电话'],
        cols: [28, 30, 96, 32],
        rows: r.before.map((x) => [x.by, x.who, `${x.what}。`, '']),
      },
      r.sms ? { title: '提前发给观众。购票短信、入场立牌都可以用', cols: [186], rows: [[r.sms]], sms: true } : null,
      {
        title: '当晚，广播和大屏的每一版都在这里',
        cols: [23, 29, 134],
        rows: r.rows.map((x) => [
          x.until ? span(x.at, x.until) : at(x.at),
          x.who,
          [
            x.act,
            ...(x.say ?? []).map((y, i) => `${x.nums?.[i] ?? i + 1}. ${y}`),
            ...(x.board ?? [])
              .filter((y) => x.ver === 1 || y.fresh)
              .map((y) => `大屏${x.ver === 1 ? '' : '改成'}：${y.head}${y.text && `：${y.text}`}`),
            ...(x.cut ? [`大屏撤掉：${x.cut.join('；')}`] : []),
          ].join('\n'),
        ]),
      },
      r.waves.length
        ? {
            title: '接驳车，到站以后怎么走',
            head: ['发车', '开往', '班次', '人数', '到站以后'],
            cols: [26, 26, 14, 24, 96],
            rows: r.waves.map((x) => [
              span(x.first, x.last),
              x.stop,
              `${x.runs}`,
              people(x.riders),
              onwardText(x)
                .map((y) => `${y}。`)
                .join('\n'),
            ]),
            note: `全部班次共约 ${about(r.waves.reduce((a, x) => a + x.runs, 0) * BUS_LOAD)} 个座位。${r.premise ?? ''}来的人更多时，请后面的人约车，不要让他们一直等。${c.drive}。`,
          }
        : null,
      {
        title: '方向牌怎么写。大字是广播叫的名字，小字最多写几个大站，别的站看大屏',
        head: ['开往', '到站换什么', '大字', '小字', '到点'],
        cols: [27, 36, 32, 63, 28],
        rows: signRows(r),
      },
      namesOf(r),
      runsOf(r),
      r.metro.length
        ? {
            title: '请地铁配合',
            cols: [46, 140],
            rows: r.metro.map((x) => [x.what, `${x.detail}。${x.from ? `${x.from}。` : ''}`]),
          }
        : null,
      live.confirm?.length || live.alerts?.length
        ? {
            title: '执行前要核的末班',
            head: ['片区', '本单按', '高德', '差'],
            cols: [86, 34, 34, 32],
            rows: (live.confirm ?? []).map((x) => [
              `${x.name}${x.via ? `，从${x.via}进站` : ''}`,
              x.ours,
              x.amap,
              `早 ${x.gap} 分`,
            ]),
            note: `都是最晚几点走出场馆。${live.asked ? `${live.asked}。` : ''}${(live.alerts ?? []).map((x) => `高德提示：${x}。`).join('')}请以车站公告为准。`,
            grid: true,
          }
        : null,
      {
        title: '各站预计进站',
        head: ['车站', '进站', '队伍最长', '末班'],
        cols: [30, 26, 40, 90],
        rows: r.gates
          .filter((g) => g.people >= 20)
          .map((g) => [
            g.station,
            people(g.people),
            g.peak >= 50 ? `${hm(g.peakAt)}，${people(g.peak)}` : '不排队',
            [g.lasts.map(lastText).join('；'), g.doors ? `${doorText(g.doors)}（公告见${g.doors.src[0]}）` : '']
              .filter(Boolean)
              .join('\n'),
          ]),
        note: `${r.stuck ? `其中${people(r.stuck)}进站后仍赶不上末班，要从站内引出来。` : ''}人数按现场有人引导、各走最快的那个站来分。车站放行速度是假设，要多少人开始限流，请车站定。`,
      },
      {
        title: '各线几点前要走出场馆。只给指挥看，不要念给观众',
        head: ['回家坐到', '建议不晚于', '车次极限', '多少人'],
        cols: [84, 34, 42, 26],
        rows: r.groups.map((g) => [
          `${lineText(g.line)}：${g.areas.slice(0, 3).join('、')}`,
          leaveText(g, c.end),
          g.from === g.to ? hm(g.from) : `${hm(g.from)} 到 ${hm(g.to)}`,
          people(g.people),
        ]),
        note: '「建议不晚于」算上了排队，按不派接驳车时的队伍算；没算安检和下站台，请再早 5 分钟，带老人孩子的再早 10 分钟。「车次极限」是不排队的最晚时刻，写成两个时刻的，是同一条线上各站断得有早有晚。每一行按回家最后一段坐的线算。',
        grid: true,
      },
      r.rest.people >= 1 && r.rest.areas.length
        ? {
            title: `还要另外安排的${people(r.rest.people)}，这几处最多`,
            head: ['片区', '多少人', '怎么走'],
            cols: [62, 34, 90],
            rows: r.rest.areas.map((x) => [
              x.name,
              people(x.people),
              x.hub ? `先坐到${x.hub}，再打车或坐夜班公交` : '附近已经坐不到，直接约车',
            ]),
            grid: true,
          }
        : null,
      {
        title: '各单位签字',
        cols: r.sign.map(() => 186 / r.sign.length),
        head: r.sign,
        rows: [r.sign.map(() => '\n\n')],
        note: r.note,
        grid: true,
      },
    ]
  return out.flatMap((x) => (x?.rows.length ? x : []))
}

/** 排成几页。页眉由界面写，每一页都带着哪天、几点散 */
export function annexPages(r: Runsheet, live: Live = {}): Sheet[] {
  const b = brief(r),
    blocks = annexBlocks(r, live),
    page = {
      title: `${r.core.venue}散场：附件`,
      end: b.end,
      facts: b.facts,
      lead: '',
      foot: '附件是全本。和前面的协调会单、岗位单对不上时，以协调会单为准；改过设定，全部作废重出。',
    },
    loose = paginate(blocks, page),
    tight = paginate(blocks, { ...page, dense: true })
  // 行挨紧一点能少一页，就不让最后几行单占一张纸
  return tight.length < loose.length ? tight : loose
}
