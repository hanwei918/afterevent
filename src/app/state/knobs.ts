/** 「依据」页里可以动的假设：每一项的上下限、怎么写成人话、凭什么。
 *  只有数据，不碰界面；要用到推演的地方，由界面把 model 传进来 */
import type { Model, Scenario } from './scenario.ts'

export interface Knob {
  key: keyof Scenario
  name: string | ((s: Scenario, model: Model) => string)
  min: number
  max: number
  step: number
  show: (x: number, s: Scenario, model: Model) => string
  /** 一句话的理由 */ why: string
  /** 长一点的说明，折起来看 */ more?: string
  /** 出处：机构加日期，网址 */ src?: [string, string][]
  /** 只跟某些场次有关的 */ when?: (s: Scenario, model: Model) => boolean
  /** 滑到最左边是「没有」：存成 0 */ none?: boolean
}

/** 每分钟进多少人，取整到 10 */
export const gateRate = (x: number) => Math.round(x / 10) * 10

export const KNOBS: readonly Knob[] = [
  {
    key: 'metroShare',
    name: '坐地铁走的比例',
    min: 0.1,
    max: 0.9,
    step: 0.05,
    show: (x) => `${Math.round(x * 100)}%`,
    why: '工体一场约 39%，杭州奥体一晚 36% 到 43%',
    more: '用公布的地铁人次除以现场人数推算。依据多是 22 点前后散场的场次，越晚越可能偏高。',
    src: [
      ['工体球赛，北京号 2025-04-01', 'https://peking.bjd.com.cn/content/s67ebb5e2e4b08edd28f701a0.html'],
      [
        '杭州奥体，杭州日报 2024-10-29',
        'https://hznews.hangzhou.com.cn/shehui/content/2024-10/29/content_8806171_0.htm',
      ],
      [
        '杭州当天预计人数，2024-10-24',
        'https://hznews.hangzhou.com.cn/chengshi/content/2024-10/24/content_8804596.htm',
      ],
    ],
  },
  {
    key: 'visitorShare',
    name: '外地观众比例',
    min: 0,
    max: 0.95,
    step: 0.05,
    show: (x) => `${Math.round(x * 100)}%`,
    why: '北京市文旅局：几场热门演唱会跨城观众占半数以上',
    more: '球赛和中小场馆请调低一些。外地观众回酒店，去向更集中。',
    src: [['北京市文旅局数据，千龙网 2026-08-31', 'https://www.bjnews.com.cn/detail/1788129450189124.html']],
  },
  {
    key: 'clearMin',
    name: '走空场馆要多久',
    min: 15,
    max: 75,
    step: 5,
    show: (x) => `${x} 分钟`,
    why: '鸟巢 6 万多人，三次报道都是 30 到 40 分钟',
    more: '4 万人的一场，报道说十余分钟。人少的场次可以往短里调。',
    src: [
      ['京报网 2026-11-08', 'https://news.bjd.com.cn/2026/11/08/12023191.shtml'],
      ['央视新闻，京报网 2026-06-29', 'https://xinwen.bjd.com.cn/content/s6a422194e4b03fa51a809768.html'],
      ['北京日报，首都之窗 2025-07-22', 'https://www.beijing.gov.cn/ywdt/yaowen/202507/t20250722_4154369.html'],
      ['4 万人那场，北京发布 2026-10-07', 'https://www.sina.cn/weibo/detail/5351373132269143.html'],
    ],
  },
  {
    key: 'pace',
    name: '走到车站的速度',
    min: 40,
    max: 85,
    step: 1,
    show: (x) => `每分钟 ${x} 米`,
    why: '北京市地方标准里两个数的中间：46 米和 69 米',
    more: '标准写，场馆集中退场每分钟 46 米，最拥挤的公共空间 69 米。取中间的 58 是我们的假设。想保守就调到 46。',
    src: [
      [
        '北京市地方标准 DB11/1666-2019，条文说明表 6',
        'https://bzh.scjgj.beijing.gov.cn/bzh/apifile/file/2021/20210325/bb160b00-0720-421a-a94f-3012573ac047.PDF',
      ],
    ],
  },
  {
    key: 'earlyShare',
    name: '提前离场的人',
    min: 0,
    max: 0.4,
    step: 0.05,
    show: (x) => `${Math.round(x * 100)}%`,
    why: '在结束前 25 分钟内陆续走。没查到公开数据，是假设',
  },
  {
    key: 'gateFactor',
    name: (s, model) => `${model.mainGate(s).station}站口每分钟进多少人`,
    min: 0.4,
    max: 2,
    step: 0.1,
    show: (x, s, model) => `${gateRate(model.mainGate(s).gatePerMin * x)} 人`,
    why: '换乘大站按每分钟 250 人，合每小时 1.5 万，是假设',
    more: '上海赛车场站 2024 年 F1 正赛日一小时进了 14,621 人。鸟巢 2026 年 5 月有一场散场时闸机全部打开、不用刷卡，会更快，快多少没有公开数据。这一条和加密撑到几点一样要紧，开演前要向地铁公司问到。',
    src: [['上海市交通委 2024-08-13', 'https://news.qq.com/rain/a/20240813A02QWU00']],
  },
  {
    key: 'gateRest',
    name: '其余站口每分钟进多少人',
    min: 0.4,
    max: 4,
    step: 0.1,
    show: (x, s, model) =>
      model
        .gates(s)
        .filter((a) => a.station !== model.mainGate(s).station)
        .slice(0, 2)
        .map((a) => `${a.station} ${gateRate(a.gatePerMin * x)}`)
        .join('、'),
    why: '普通车站按每分钟 170 人，奥体中心站按 105 人',
    more: '105 人是照千舆那晚四个站口的人数定的。散场时要是把闸机全打开，能快得多。',
    when: (s, model) => model.gates(s).length > 1,
  },
  {
    key: 'rushMin',
    name: '活动运行图撑到几点',
    // 只撑到 40 分钟以内，加开的几列还没赶上人最多的时候，和公布的列数也对不上，不给选
    min: 40,
    max: 90,
    none: true,
    step: 10,
    show: (x) => (x ? `散场后 ${x} 分钟` : '不加密'),
    why: '公告写了散场时几分钟一班，没写撑到几点',
    more: '北京地铁 2026 年四次公告都写：鸟巢散场时 8 号线约 2 分 30 秒一班，10 号线 3 分 30 秒，15 号线 5 分钟。但都只说「散场阶段」，没写到几点。撑到散场后 60 分钟，加开的列数和公布的（每晚 21 到 29 列）对得上，先按它算。这一条最要紧，开演前要和地铁公司说定。',
    src: [
      ['首都之窗 2026-04-02', 'https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202604/t20260402_4573121.html'],
      ['北京地铁，京报网 2026-04-14', 'https://news.bjd.com.cn/2026/04/14/11687585.shtml'],
      ['北京地铁，京报网 2026-05-29', 'https://xinwen.bjd.com.cn/content/s6a195c81e4b0e45f3fd23dc1.html'],
      ['北京地铁，京报网 2026-06-25', 'https://xinwen.bjd.com.cn/content/s6a3cf26ce4b0e45f3fd39bc6.html'],
    ],
    when: (s) => !!s.rush,
  },
  {
    key: 'usual',
    name: '地铁惯例加开',
    min: 0,
    max: 12,
    step: 1,
    show: (x) => (x ? `每方向 ${x} 列` : '不加'),
    why: '大型活动时地铁会加开临时列车，加几列是我们的假设',
    more: '没公布间隔的场馆才用这一项：每条线每个方向加几列。只多送人，不改末班。',
    src: [
      ['工体球赛加开 54 列，北京号 2025-04-01', 'https://peking.bjd.com.cn/content/s67ebb5e2e4b08edd28f701a0.html'],
    ],
    when: (s) => !s.rush,
  },
  {
    key: 'blind',
    name: '不看排队、只按平时最快的路走的人',
    min: 0,
    max: 1,
    step: 0.05,
    show: (x) => `${Math.round(x * 100)}%`,
    why: '其余的人会绕开队伍长的站。没查到公开数据，是假设',
    more: '绕开的人，是照导航或现场引导走的。',
  },
  {
    key: 'lastMile',
    name: '最后几公里能自己解决',
    min: 1,
    max: 5,
    step: 1,
    show: (x) => `${x} 公里`,
    why: '坐到离家这么近，再骑车或短途打车，就算能到家',
  },
  {
    key: 'baseLoad',
    name: '车到站时已占的位子',
    min: 0,
    max: 0.7,
    step: 0.05,
    show: (x) => `${Math.round(x * 100)}%`,
    why: '夜间车上原有乘客占的位子。没查到公开数据，是假设',
  },
]
