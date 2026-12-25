/** 主办方和场馆最常打的几句话：怎么认，怎么答。网页、命令行和 Skill 共用 */
import { awayOf, hallOf } from './places.ts'
import { typical, bareOf, BUS_YUAN, busFee, endEarly, planned, sooner, type Scenario } from '../app/state/scenario.ts'
import { askSay, fleet, BUSES, EARLY, SOONEST, FEW, SOON, type Line, type Moves } from '../app/analysis/moves.ts'
import type { Advice } from '../app/analysis/recommend.ts'
import type { Tiers } from '../app/analysis/tiers.ts'
import { readyOf } from '../app/state/ready.ts'
import { about, bareText, dateText, lessOf, placeText } from '../app/text/text.ts'
import { runsheet } from '../app/sheet/runsheet.ts'
import type { View } from '../app/state/view.ts'
import { rideHead, type Ride } from '../app/live/after.ts'
import { at as clockAt } from '../app/text/text.ts'
import { dateFor } from '../amap/date.ts'
import { nightPlan, shortLine } from '../amap/verify.ts'
import type { Walked } from '../engine/walk.ts'
import { clock as hm } from '../engine/network.ts'
import { STAY_LATE } from './limits.ts'
import { callTool, compareText, guideText, swapText, measures, movesText, setting, type Ctx } from './tools.ts'
import { cnNumber, LINE, N, SPAN, spanOf, understand, type Call } from './local.ts'

// ── 要不要请地铁延时 ──
const WORTH_IT =
    '(?:[要该用]不[要该用]|划不划算|合不合算|有没有用|管不管用|应不应该|需不需要|值不值得?|有没有必要|有无必要|是否(?:要|该|应该|需要|有必要|值得))',
  LONGER = '(?:延(?!误|迟|后|庆)|加开|加班|晚一?点?收)'
/** 「要不要请地铁延时」「地铁延时值不值」「有必要请地铁延长吗」：是在问，不是叫人延 */
const ASK_LONG = new RegExp(
  `${WORTH_IT}[^，。]{0,12}?${LONGER}|${LONGER}[^，。]{0,8}(?:${WORTH_IT}|(?:值得?|有必要|划算|需要)(?:吗|么|不))|(?:有必要|需要|用得着|应该|该|要)[^，。]{0,8}?${LONGER}[^，。\\d]{0,4}(?:吗|么)|(?:能不能|能否|可不可以|可否)[^，。\\d]{0,8}?${LONGER}(?=[^，。\\d]*(?:[，。]|$))`,
)
/** 先答结论，再说自己能做到哪一步、求的话求哪条线。只回答，不改设定。和「怎么办」页同一套算法 */
export async function metroText(c: Ctx, asked = 0): Promise<string> {
  const s = bareOf(c.event),
    m = readyOf(s)?.moves ?? (await c.run<Moves>({ kind: 'moves', scenario: s, n: SOON }, 'agent-moves'))
  if (m.base < FEW || !m.rows.length) return movesText(c)
  const way = (x: Line) => c.model.extendName({ ...s, ...x.set }, x.name),
    ask = askSay(m, m.ask ? way(m.ask) : '', m.n),
    early = m.rows.find((x) => x.id === 'early'),
    bus = m.rows.find((x) => x.id === 'bus'),
    line = m.rows.find((x) => x.id === 'line'),
    own = [
      ...(early ? [`早 ${s.end - early.set.end!} 分钟散（${hm(early.set.end!)}）`] : []),
      ...(bus ? [`派 ${bus.set.buses} 辆接驳车`] : []),
    ],
    dense = c.model.rushOf(s).some((x) => x.each.some((n) => n > 0))
  const head =
    ask.go === 'yes'
      ? `值得去求地铁延末班，越早开口越好${dense ? '；散场后的加密撑到几点，也要一起说定' : ''}。`
      : ask.go === 'no'
        ? `可以先不求地铁延末班${dense ? '，但散场后的加密要先和地铁公司说定' : ''}。`
        : `要不要求地铁延末班，这一场说不准，先把自己能定的做了${dense ? '，再和地铁公司说定散场后的加密' : ''}。`
  // 问的是延多久，就照那么久真算一遍，不拿半小时的数去顶
  const all =
    asked > 0
      ? (
          await c.run<View>(
            {
              kind: 'solve',
              scenario: {
                ...s,
                extend: Object.fromEntries(c.model.packs.networks[s.service].lines.map((l) => [l.n, asked])),
              },
            },
            'agent-solve',
          )
        ).totals.strandedAll
      : null
  return [
    head,
    all == null
      ? ''
      : `真把每条线都延 ${asked} 分钟，约剩 ${about(all)} 人，可全网每条线都要一起晚收，不是一家公司能定的。`,
    `${setting(c, s)}，不做安排约 ${about(m.base)} 人赶不上。`,
    own.length ? `${own.join('，再')}，剩约 ${about(m.own)} 人，主办方自己就能定。` : '',
    own.length ? ask.text : '',
    own.length ? (/^换[^。]*。/.exec(ask.why)?.[0] ?? '') : '',
    line ? `只求地铁一件事的话，先谈${way(m.line!)}，延时 ${m.line!.minutes} 分钟，剩约 ${about(line.left)} 人。` : '',
    '这里只是比较，这一场的设定没有动。',
  ].join('')
}

// ── 接驳车路上慢了 ──
const RIDE = /接驳|大巴|摆渡|班车|车队/,
  ON_ROAD = /堵车|路上|半路/,
  SLOWER = /晚到|迟到|晚点(?!发|走|开|出)|慢|多花|多用|多走|多跑|多开|堵|耽误|耽搁|延误/,
  /** 说的是停车场、打车、自己走路，或者地铁，不归这一条 */
  NOT_RIDE =
    /停车场|出租|网约|打车|自驾|开车|走路|步行|走得|步速|[我俺咱]|末班|号线|地铁|安检|闸机|进站|高德|散场?(?:了|得)?(?:晚|推迟|延后|拖)|堵不堵|堵吗/
/** 「接驳车堵车晚到 10 分钟」「大巴路上多花 10 分钟」。时长在不在由 timed 告诉 */
const lateRide = (k: string, timed: boolean): boolean =>
  SLOWER.test(k) && !NOT_RIDE.test(k) && (RIDE.test(k) || (timed && ON_ROAD.test(k)))
/** 跟在后面的「还能送走多少人」「怎么办」，问的是同一件事 */
const AND_THEN =
  /^(?!.*(?:住|家|最晚|几点|派|延))(?:那么?|还|又|这样|总共|一共|大概|到底)*(?:能|可以|会|要|剩|差|送|拉|运|多|少|影响|怎么|咋|有)[^，。]{0,12}(?:多少|几|怎样|怎么样|怎么办|咋办|影响|吗|呢)[^，。]*$|^(?:怎么办|咋办|会怎样|怎么样)(?:呢)?$/
/** 单程各慢几分钟，发车表不变，还接得上几班。方案里没有接驳车的，先按派 20 辆试算 */
export async function lateRideText(c: Ctx, way: { more?: number; times?: number; buses?: number }): Promise<string> {
  // 没说慢多少，又接了高德：先答高德此刻的路况，不拿假设的 10 分钟
  if (way.more == null && way.times == null && c.rest && c.refine) {
    const has = c.event.buses > 0 && way.buses == null,
      plan = has
        ? c.event
        : { ...c.event, ...(way.buses == null && { end: c.event.end - EARLY }), buses: way.buses ?? fleet(c) },
      road = await c.refine(plan, c, true)
    if (road)
      return `${has ? '' : way.buses == null ? `${c.event.buses ? '' : '现在的方案里还没有接驳车，'}照早 ${EARLY} 分钟散、派 ${fleet(c)} 辆试算。` : `照派 ${way.buses} 辆试算。`}${road}要问再慢多少会怎样，说「路上多花 20 分钟」。这一场的设定没有动。`
  }
  const own = c.event.buses > 0 && (way.buses == null || way.buses === c.event.buses),
    s: Scenario = own ? c.event : { ...c.event, buses: way.buses ?? fleet(c) },
    v = await c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve'),
    out = v.shuttle
  if (!out?.runs.length)
    return `${setting(c)}，派 ${s.buses} 辆接驳车也没有哪个方向凑得满，路上慢不慢都不影响。这一场的设定没有动。`
  const more = way.more ?? (way.times ? 0 : 10),
    times = way.times ?? 1,
    [r] = await c.run<Walked[]>(
      {
        kind: 'walk',
        scenario: v.scenario,
        runs: out.runs,
        minutes: out.stops.map((x) => [x.stop, x.driveMin * times + more]),
        slow: [1],
      },
      'agent-walk',
    ),
    P = c.model.packs.networks[s.service].stations,
    riders = out.stops.reduce((a, x) => a + x.riders, 0),
    left = v.totals.strandedAll,
    said = times > 1 ? `路上花 ${Number(times.toFixed(1))} 倍时间` : `单程各多 ${more} 分钟`
  return [
    own ? '' : `${c.event.buses ? '' : '现在的方案里还没有接驳车，'}先按派 ${s.buses} 辆试算。`,
    way.more == null && way.times == null ? `${c.rest ? '高德这次没查成' : '没接高德'}，先假设慢 ${more} 分钟。` : '',
    r.late
      ? `接驳车${said}，还能送走约 ${about(riders - r.lost)} 人，原来是约 ${about(riders)} 人：${r.runs} 班里有 ${r.late} 班会有人接不上末班，一共约 ${about(r.lost)} 人要另想办法。赶不上的人从约 ${about(left)} 变成约 ${about(left + r.lost)}。`
      : `接驳车${said}，${r.runs} 班照样能把人送到家，一共送走约 ${about(riders)} 人，赶不上的还是约 ${about(left)} 人。`,
    r.by.length
      ? `接不上的是${r.by.map((x) => `去${placeText(bareText(P[x.stop].n))}的 ${x.runs} 班约 ${about(x.lost)} 人`).join('、')}。`
      : '',
    r.behind >= 1 ? `车回得晚，后面的班次最多要晚发 ${Math.round(r.behind)} 分钟，也算进去了。` : '',
    '这一场的设定没有动。',
  ].join('')
}

// ── 接驳车怎么派、清空对策：换成听得懂的那句 ──
const CARS = '(?:接驳车?|大巴车?|摆渡车?|班车|车辆|车队|(?:^|[，。])车)'
const HOW_BUS = new RegExp(
    `${CARS}(?:要|该|应该|得|都|们|到底)*(?:怎么|咋|如何|怎样)(?:去)?(?:派|安排|排|调度?|配|分配?|开|发)(?!车多久)(?:车|比较?好|才好|合适|呢|啊)*|(?:怎么|如何|咋|怎样)(?:去)?(?:派|安排|调度?|配)(?:接驳车?|大巴车?|摆渡车?|班车|车)(?!去|到|往)|${CARS}(?:都|该|要|应该|得)*(?:往|去|开往|开到|开去|派往|派到|派去)哪(?:里|儿|些?(?:地方|方向|站)|个(?:地方|方向|站))?(?:去|开|跑|走)?`,
  ),
  /** 「不用安排接驳车」说的是车，不是清空 */
  WHAT = '(?:对策|措施|安排(?![^，。]{0,3}(?:车|接驳|大巴|人手|引导|志愿)))',
  EVERY = '(?:这些|那些|现在|刚才|已有|已经有|所有|全部|任何|一切|全|的)*',
  DROP = '(?:不要|不用|取消|去掉|撤掉|撤销|撤|删掉|删除|清掉|清空|清除|拿掉|去除|作废)(?:了|掉)?',
  CLEAR = new RegExp(
    `(?:把|将)?${EVERY}(?:对策|措施|安排|方案)(?:都|全部?|统统|通通|一律|给我?|一起)*${DROP}(?=[吧呢啊，。]|算了|重新|再|另|$)|${DROP}${EVERY}${WHAT}`,
  )
/** 有没有派车，说法不一样：派了就列出现在开往哪几处，没派就配一套 */
export const plainer = (q: string, buses: number): string =>
  q
    // 「一辆大巴坐 49 人，要几辆」：一辆不是要派的数
    .replace(/(?:一|1)(?:辆|台)(?:接驳车?|大巴车?|车)?(?:能|可以|只)?(?:坐|载|拉|装)[^，。]{0,4}\d+(?:个?人)?/g, '')
    // 「接驳车去通州堵不堵」问的是路上要多久
    .replace(
      /(?:接驳车?|大巴)[^，。]{0,3}(?:去|到|往)([^，。]{2,6}?)(?:的?路上)?(?:堵不堵|会不会堵|堵吗)/g,
      '从场馆开车到$1要多久',
    )
    // 「不用安排接驳车」说的是车
    .replace(/不(?:用|要|必)?安排(?=接驳|大巴|摆渡|班车)/g, '不派')
    .replace(CLEAR, /(?:重新|再|另外?|重)(?:配|来|出|给)/.test(q) ? '配一套方案' : '清空对策')
    .replace(HOW_BUS, (x) => `${/^[，。]/.test(x) ? '' : '，'}${buses > 0 ? '接驳车开往哪' : '配一套方案'}`)
    .replace(/^，+/, '')

// ── 够不够 ──
const ENOUGH = /够不够|够吗|够么|够用|行不行|行吗/
/** 用「配一套方案」同一条线：剩下的人不超过坐地铁的 5%，就算够 */
async function enoughText(c: Ctx): Promise<string> {
  const v = await c.run<View>({ kind: 'solve', scenario: c.event }, 'agent-solve'),
    left = v.totals.strandedAll,
    line = v.totals.demand * 0.05,
    n = c.event.buses
  return left <= line
    ? `够：派 ${n} 辆，还剩约 ${about(left)} 人，在坐地铁的 5%（约 ${about(line)} 人）以内。`
    : `不够：派 ${n} 辆，还剩约 ${about(left)} 人，比坐地铁的 5%（约 ${about(line)} 人）多。说「配一套方案」，看早散几分钟、再加几辆能到。`
}

// ── 半夜问高德，它还给地铁 ──
const AMAP_NIGHT =
    /(?:高德|地图|导航)[^，。]{0,8}(?:半夜|凌晨|深夜|[一两]点|末班(?:车)?(?:过|以?后|没)|停运|收车|晚上)[^，。]{0,8}(?:地铁|坐|有车|方案|走)|(?:半夜|凌晨|深夜|停运|末班过)[^，。]{0,10}(?:高德|地图|导航)[^，。]{0,8}(?:地铁|坐|有车|方案)|(?:高德|地图|导航)[^，。]{0,4}(?:还|仍|照样)[^，。]{0,4}(?:有|给|能坐)[^，。]{0,3}地铁/,
  TRUST = /^(?:那|到底|我|该|应该)*(?:信谁|信哪|听谁|是真的|对不对|准不准|准吗|能信吗|靠谱吗|为什么|怎么回事|不一样)/
async function amapNightText(c: Ctx): Promise<string> {
  return `信末班时刻。公交规划在停运以后也可能给出坐地铁的方案：我们 12 月 24 日凌晨 1:29 问过，它给了，也没有停运提示。所以末班这件事，这里按逐班时刻表算，再${c.rest ? '拿高德各站的末班核对' : '和高德写的首末班对过，28 条线的首末站最多差 1 分钟'}。说出你住哪一站，我查最晚几点走出场馆。`
}

// ── 核对高德的末班 ──
/** 「核对一下高德的末班」：没说去哪 */
const VERIFY =
  /(?:帮我|请|再|去|能不能|可以)*(?:核对|复核|核实|验证|对)(?:一?下|一遍|一?对)?(?:高德|地图|上|给|里|说|写|的|和|跟|我们|你们|一?下)*(?=末班|首末班|时刻|$|[，。])/
/** 有 Key 就拿赶不上的人最多的三处现查；没有就说要接上，再给已经核对过的结论 */
export async function verifyText(c: Ctx): Promise<string> {
  const known =
    '已经核对过的：28 条地铁线、55 个方向，从起点站开出的末班和高德线路信息全部对得上，最多差 1 分钟。换成从场馆倒推就会差得多一些，多半是两边留的换乘时间不一样：鸟巢 10 个片区最多差 12 分钟，差得多的都是高德更早，这里照早的写。'
  if (!c.rest)
    return `要接上高德才能现查，现在没接：${c.hint ?? '在「依据」页填 Key'}。${known}想看某一处，就说「核对去天通苑的末班」。`
  const v = await c.run<View>({ kind: 'solve', scenario: bareOf(c.event) }, 'agent-solve'),
    P = c.model.packs.networks[c.event.service].stations,
    top = [...v.stranded.keys()]
      .filter((d) => v.stranded[d] >= 1)
      .sort((a, b) => v.stranded[b] - v.stranded[a])
      .slice(0, 3),
    out: string[] = []
  let why = ''
  for (const d of top) {
    try {
      out.push((await callTool(c, 'check_with_amap', { place: P[d].n })).text)
    } catch (e) {
      why = (e as Error).message
    }
  }
  if (!out.length) return `${why ? `这次没查成：${why}。` : ''}${known}`
  return `没说去哪，先查赶不上的人最多的几处。\n${out.join('\n')}\n${known}`
}

/** 真改了设定的回答，第一句写清改了什么。没改就是空。told 是这句话里先说的原定散场时刻 */
export function changedText(c: Ctx, was: Scenario, told?: number): string {
  const s = c.event,
    out: string[] = [],
    pct = (x: number) => `${Math.round(x * 100)}%`,
    num = (n: number) => n.toLocaleString('zh-CN'),
    from = (what: string, a: string, b: string) => {
      if (a !== b) out.push(`把${what}从 ${a} 改成 ${b}`)
    }
  const moved = was.venue !== s.venue
  if (moved) out.push(`换到${c.model.venue(s.venue).name}`)
  if (was.date !== s.date && s.date) out.push(`把日期改成 ${dateText(s.date)}`)
  else if (was.service !== s.service) out.push(`换成${s.service === 'weekend' ? '周末' : '工作日'}的时刻表`)
  if (!moved) {
    // 这一句里先说了原定几点散，又给早散的，从这次说的那个钟点算起
    from('散场', hm(told ?? (sooner(s) && planned(s) !== planned(was) ? planned(s) : was.end)), hm(s.end))
    from('人数', num(was.attendance), num(s.attendance))
  }
  from('坐地铁的比例', pct(was.metroShare), pct(s.metroShare))
  if (!moved) from('外地观众的比例', pct(was.visitorShare), pct(s.visitorShare))
  if (!moved && JSON.stringify(was.tickets) !== JSON.stringify(s.tickets))
    out.push(s.tickets ? '把观众住哪改成按给的各区占比' : '把观众住哪改成按常住人口估')
  from('步速', `每分钟 ${was.pace} 米`, `每分钟 ${s.pace} 米`)
  const shut = (x: Scenario) => (x.closed ?? []).map((n) => `${bareText(n)}站`).join('、')
  if (shut(was) !== shut(s)) out.push(shut(s) ? `按${shut(s)}封站算` : '按不封站算')
  if (was.buses !== s.buses)
    out.push(
      !was.buses
        ? `加上 ${s.buses} 辆接驳车`
        : !s.buses
          ? '撤掉接驳车'
          : `把接驳车从 ${was.buses} 辆改成 ${s.buses} 辆`,
    )
  // 早散在前面散场那一项里说过了
  const lev = (x: Scenario) => measures(c, { ...x, buses: 0 }).filter((k) => !k.startsWith('比原定的')),
    a = lev(was),
    b = lev(s),
    plus = b.filter((x) => !a.includes(x)),
    minus = a.filter((x) => !b.includes(x))
  if (plus.length && !minus.length && !was.buses && s.buses) out[out.length - 1] += `，还有${plus.join('，')}`
  else if (plus.length) out.push(`${minus.length ? '把延时和加开改成' : '加上'}${plus.join('，')}`)
  else if (minus.length) out.push(`去掉${minus.join('，')}`)
  return out.length ? `已${out.join('，')}。` : ''
}

// ── 没人引导，接驳车还能送走多少 ──
export const NO_GUIDE =
  /(?:没有?|不安排|不设|缺)(?:人|引导员|志愿者|工作人员)?(?:来|去|在)?[^，。]{0,2}引导|没有?(?:引导员|志愿者|人喊|人带)/
/** 「早散 10 分钟，派 20 辆车，能多送多少」：和照原定时刻散、什么都不做比，两样一起多送多少 */
export async function bothText(c: Ctx, end: number): Promise<string> {
  const run = async (s: Scenario) =>
      (await c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve')).totals.strandedAll,
    base = await run({ ...bareOf(c.event), end }),
    left = await run(c.event)
  return left < base
    ? `和照 ${hm(end)} 散、什么都不做比，早散和派车一起，赶不上的人从约 ${about(base)} 降到约 ${about(left)}，一共多送约 ${lessOf(base, left)} 人到家。`
    : ''
}

/** 「为什么选这套」：配方案的先后，和眼下这套各样对策的来由 */
export async function planWhy(c: Ctx): Promise<string> {
  const s = c.event,
    m = measures(c, s)
  if (!m.length) return '现在还没有选方案。说「推荐一套方案」就会配好，并写明还有哪几套可以换。'
  const v = await c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve'),
    base = await c.run<View>({ kind: 'solve', scenario: bareOf(s) }, 'agent-solve')
  return `配方案先用不花钱的，再用自己能定的，最后才求人：先请主办方早散，不够再派接驳车，还不够才请地铁延时。现在这套是${m.join('，')}，赶不上的人从约 ${about(base.totals.strandedAll)} 变成约 ${about(v.totals.strandedAll)}。目标是不超过坐地铁的人的 5%，约 ${about(v.totals.demand * 0.05)} 人。哪一样谈不下来，就直接说，例如「不能早散」「没钱派车」，会重配一套。`
}

/** 有引导和没引导各算一遍。只回答，不改设定 */
export async function aloneText(c: Ctx, buses?: number): Promise<string> {
  const n = buses ?? (c.event.buses || fleet(c)),
    s: Scenario = { ...c.event, buses: n },
    v = await c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve')
  if (!v.shuttle?.runs.length)
    return `${setting(c)}，派 ${n} 辆接驳车也没有哪个方向凑得满，有没有人引导都一样。这一场的设定没有动。`
  const riders = v.shuttle.stops.reduce((a, x) => a + x.riders, 0),
    alone = await c.run<number | null>({ kind: 'unguided', scenario: s }, 'agent-unguided'),
    left = v.totals.strandedAll
  if (alone == null) throw new Error('这次推演被新的任务打断了，再问一次。')
  return `${n} 辆接驳车，有人引导能送走约 ${about(riders)} 人；没人引导，只能送走约 ${about(alone)} 人，赶不上的从约 ${about(left)} 变成约 ${about(left + riders - alone)}。没人引导是按最坏的算：赶不上的人都先去了地铁站，等发现没车再走回上客点。所以要在散场口就喊到人、举牌子。这一场的设定没有动。`
}

// ── 问到高德现查的 ──
const FLEET = /接驳|大巴|班车|摆渡|车队|发车表/,
  ROADS = /路况|堵|来得及|赶得上|赶不赶得上|赶得及|接得上|接不接得上|复核|核一下|准点/,
  /** 整场剩下的人，不是某一个地方 */
  THEM =
    /(?:剩下|剩的|其余|其他|余下|赶不上|没赶上|坐不上|滞留)[^，。住]{0,6}(?:人|观众|他们)|(?:^|[，。])(?:他们|大家|观众)/,
  HOMEWARD = /(?:怎么|咋|如何|怎样)(?:办|回|走|离开)|夜班(?:公交|车)|夜间公交|打车|公交/,
  MCP_DIFF =
    /MCP[^，。]{0,14}(?:不同|不一样|区别|差别|差在|比|多了?什么|强在)|(?:不同|区别|差别|为什么|干嘛)[^，。]{0,12}MCP/i
/** 早散落到谁头上：提前开演和删返场，各要谁点头，早 10 分钟管多大用 */
async function earlyText(c: Ctx): Promise<string> {
  const now = await c.run<View>({ kind: 'solve', scenario: c.event }, 'agent-solve'),
    end = c.event.end - 10,
    then = await c.run<View>({ kind: 'solve', scenario: { ...c.event, end } }, 'agent-solve')
  return `两种做法。提前开演：要改票面时间、检票开门和安检到岗，票卖出去以后就难改了，要尽早定。删返场：开演后也来得及，要艺人方事先点头，还要写明谁来叫停。两种都由主办方定，不用求地铁。早 10 分钟、${hm(end)} 散，赶不上的从约 ${about(now.totals.strandedAll)} 人变成约 ${about(then.totals.strandedAll)} 人。`
}
/** 接驳车会不会从散场的人堆里穿过去，怎么绕 */
async function aroundText(c: Ctx): Promise<string> {
  const s = c.event.buses > 0 ? c.event : { ...firstPlan(c), rev: c.event.rev },
    lead = c.event.buses > 0 ? '' : `现在还没派车，先按${planSay(c)}查。`
  if (!c.rest || !c.detour)
    return `人往地铁站走的路和车走的路会撞在一起：做法是请高德步行规划量出人走的几条路，圈成避让区域，再请高德驾车规划绕开。这一步要接上高德才能查，${c.hint ?? '在「依据」页填 Key'}。没接时，封哪几条路按交管的安排。`
  const xs = await c.detour(s, c).catch(() => null)
  if (!xs) return `${lead}高德这次没有查成，过一会儿再问一次。`
  const S = c.model.packs.networks[s.service].stations,
    name = (x: number) => placeText(S[x].n)
  if (!xs.length) return `${lead}照高德的路线，这几条接驳线都不从散场人流里穿过去，不用绕。`
  return `${xs.map((x) => name(x.stop)).join('、')}这 ${xs.length} 条线，照平时的路要从散场人流里穿过去。${lead}请高德避开人走的路再算：${xs
    .map(
      (x) =>
        `去${name(x.stop)} ${Math.round(x.was.minutes)} 分钟${x.now ? `，绕开 ${Math.round(x.now.minutes)} 分钟` : '，没有绕开的路'}`,
    )
    .join(
      '；',
    )}。${xs.some((x) => x.via) ? '司机的导航链接里已经加上核过的绕行点，说「给司机发导航」就能拿到。' : '一个途经点绕不开的，发车前跟司机口头说清。'}封哪几条路，以交管的安排为准。`
}
const firstPlan = (c: Ctx): Scenario => ({
  ...bareOf(c.event),
  ...endEarly(bareOf(c.event), EARLY),
  buses: fleet(c),
})
const planSay = (c: Ctx) => `早 10 分钟散、派 ${fleet(c)} 辆车`
/** 接驳车按此刻的路况赶不赶得上：高德现查，和首屏那句同一次复核 */
async function roadsText(c: Ctx): Promise<string> {
  const none = !(c.event.buses > 0)
  if (none && c.rest && c.refine) {
    const said = await c.refine(firstPlan(c), c, true)
    if (said)
      return `${said}现在还没派车，这是照${planSay(c)}查的；要用它，说「早 10 分钟散，派 ${fleet(c)} 辆接驳车」。`
  }
  if (none || !c.rest || !c.refine) {
    const plan = none ? { ...c.event, buses: fleet(c) } : c.event,
      solve = (x: Scenario) => c.run<View>({ kind: 'solve', scenario: x }, 'agent-solve'),
      r = runsheet(c.model, await solve(bareOf(plan)), await solve(plan)),
      each = r.stops.map((x) => {
        const until = x.faces.flatMap((y) => y.change.flatMap((z) => (z.until ? [z.until] : [])))
        return `${x.stop}约 ${Math.round(x.drive)} 分钟${until.length ? `，${hm(Math.max(...until))} 以后发的车接不上地铁` : ''}`
      })
    if (none)
      return `现在还没派车。要是派 ${fleet(c)} 辆，按估的单程：${each.join('；')}。这不是此刻的路况。想按路况核，先说「派 ${fleet(c)} 辆接驳车」，再问一次${c.rest ? '' : `；${c.hint ?? '还要在「依据」页填 Key'}`}。`
    return `按估的单程，${each.join('；')}。这是照直线距离和路口估的，不是此刻的路况：要请高德核，${c.hint ?? '在「依据」页填 Key'}。定稿前核一次。`
  }
  return (await c.refine(c.event, c, true)) ?? '高德这次没有查成，发车表先照估的单程时间走，等一会儿再问一次。'
}
/** 每个方向最晚几点发的车还换得上地铁 */
async function lastRideText(c: Ctx): Promise<string> {
  const n = c.event.buses > 0 ? c.event.buses : fleet(c),
    plan = { ...c.event, buses: n },
    solve = (x: Scenario) => c.run<View>({ kind: 'solve', scenario: x }, 'agent-solve'),
    r = runsheet(c.model, await solve(bareOf(plan)), await solve(plan)),
    cut = r.stops.flatMap((x) => {
      const t = x.faces.flatMap((y) => y.change.flatMap((z) => (z.until ? [z.until] : [])))
      return t.length ? [`开往${x.stop}的过了 ${hm(Math.max(...t))}`] : []
    }),
    head = `${c.event.buses > 0 ? '' : `还没派车，先按派 ${n} 辆看。`}`
  return cut.length
    ? `${head}${cut.join('，')}，再发就换不上地铁了。那以后的车只坐家在下车站附近的人，下车就近回家；另外几个方向到最后一班都换得上。单程时间是按距离估的，不是实时路况。`
    : `${head}${r.stops.map((x) => x.stop).join('、')}这几个方向，到最后一班都换得上，或者下车就到家。单程时间是按距离估的，不是实时路况。`
}
/** 拿去跟领导说的一句：不做安排剩多少，自己能定的做了剩多少，花多少钱，误差多大 */
const BOIL =
  /一句话|(?:总结|概括|归纳)(?:一下|下)?(?:[吧呢]|$)|^(?:所以|那么?|最后|你的)*(?:结论|总结|要点|重点)(?:是|呢|是什么|是啥)*$|(?:跟|给|向|和)(?:领导|老板|上级|上面|甲方|主办方|他们)[^，。]{0,4}(?:说|讲|汇报|交代|报告)|(?:怎么|如何|咋)(?:汇报|跟领导|交代)/
async function boilText(c: Ctx): Promise<string> {
  const s = bareOf(c.event),
    m = readyOf(s)?.moves ?? (await c.run<Moves>({ kind: 'moves', scenario: s, n: SOON }, 'agent-moves'))
  if (m.base < FEW) return `${setting(c, s)}，赶不上回家地铁的估计不到 ${FEW} 人，照常散场就行。`
  const early = m.mine.includes('early') ? m.rows.find((x) => x.id === 'early') : undefined,
    bus = m.mine.includes('bus') ? m.rows.find((x) => x.id === 'bus') : undefined,
    own = [...(early ? [`早 ${s.end - early.set.end!} 分钟散`] : []), ...(bus ? [`派 ${bus.set.buses} 辆接驳车`] : [])],
    fee = bus ? (bus.set.buses ?? 0) * busFee(s) : 0
  return `${setting(c, s)}，不做安排约 ${about(m.base)} 人赶不上末班地铁${
    own.length
      ? `；${own.join('，再')}，剩约 ${about(m.own)} 人${fee ? `，包车约 ${Number((fee / 1e4).toFixed(1))} 万元` : ''}`
      : '，自己能定的几样都少不了多少人，要去找地铁谈'
  }。\n人数是推演出来的，误差见「误差有多大」；要带去开会，说「出一份协调会单」。`
}
/** 照高德的末班重新折算，会多几个人 */
async function heedText(c: Ctx): Promise<string> {
  const v = await c.run<View>({ kind: 'solve', scenario: c.event }, 'agent-solve'),
    left = v.totals.strandedAll,
    x = c.heeded?.(v)
  if (!x)
    return `标题的约 ${about(left)} 人是照我们的时刻表算的。高德的末班还没查：${c.rest ? '先说「核对末班」，查完再问这一句' : (c.hint ?? '在「依据」页填 Key')}。`
  return x.early
    ? `高德查了 ${x.places} 个片区，${x.early} 个给的末班比我们早。照更早的走，${x.more < 10 ? '人数几乎不变' : `再多约 ${about(x.more)} 人`}，约 ${about(left + x.more)} 人赶不上。没查的片区仍照我们的时刻表。`
    : `高德查了 ${x.places} 个片区，没有一个比我们早，还是约 ${about(left)} 人。`
}
/** 整场剩下的人半夜怎么回：人最多的五个片区，一个个请高德查 */
async function homeText(c: Ctx): Promise<string> {
  const v = await c.run<View>({ kind: 'solve', scenario: c.event }, 'agent-solve'),
    left = v.totals.strandedAll,
    S = c.model.packs.networks[c.event.service].stations,
    top = [...v.stranded.keys()]
      .filter((d) => v.stranded[d] >= 1)
      .sort((a, b) => v.stranded[b] - v.stranded[a])
      .slice(0, 5),
    name = (d: number) => placeText(S[d].n)
  if (left < 20 || !top.length) return '这一场几乎人人都赶得上末班地铁，不用另想办法。'
  const who = `还有约 ${about(left)} 人赶不上，人最多的是${top.map((d) => `${name(d)}约 ${about(v.stranded[d])} 人`).join('、')}`
  if (!c.rest)
    return `${who}。夜班公交和打车费要请高德现查，现在没接上：${c.hint ?? '在「依据」页填 Key'}。也可以自己打开高德地图 App，公交路线的出发时间改成 23:30 再查。先做两件事：大屏写明最晚几点走，网约车上车点多备车。`
  const at = Math.max(c.event.end + 60, 23 * 60 + 30),
    { date } = dateFor(c.event, c.today?.() ?? new Date()),
    from = c.model.venue(c.event.venue),
    rows: Ride[] = []
  for (const d of top) {
    c.log?.('高德 Web 服务', 'direction/transit/integrated', { to: S[d].n, date, time: hm(at), nightflag: 1 })
    const r = await c.rest
        .transit([from.lng, from.lat], [S[d].x!, S[d].y!], { date, at, night: true })
        .catch(() => null),
      p = r && nightPlan(r.plans, at)
    rows.push({
      name: name(d),
      lines: p ? p.legs.map((l) => shortLine(l.line)).join('转') : null,
      taxi: r?.taxiYuan ?? 0,
      ...(!r && { error: '没查成' }),
    })
  }
  const say = rideHead(rows, clockAt(at))
  if (!say) return `${who}。高德这次没有查成，等一会儿再问一次。`
  const fare = (x: Ride) => (x.taxi > 0 ? `，打车约 ${about(x.taxi)} 元` : '')
  return `${say}。\n${rows
    .map((x) => `${x.name}：${x.error ?? (x.lines ? `坐${x.lines}` : '没有走得成的公交')}${fare(x)}`)
    .join('\n')}\n${who}。只查了这 ${rows.length} 个片区；夜班车坐不坐得下，要先问公交集团。`
}
const MCP_SAY =
  '高德官方 MCP 管查：找地点、算路线、看路况。它的公交工具没有出发时刻可填，也不返回末班：12 月 24 日凌晨 1:29 地铁停运以后问它，照样给地铁方案，没有停运提示。我们的 MCP 管判断：按逐班时刻表和排队，算最晚几点走、整场多少人赶不上、车往哪派，再写成协调会单。两套装在一起用，地点和路况问高德，末班和安排问我们。'

// ── 下雨 ──
/** 下雨时每分钟走多少米。标准里场馆集中退场的数，拿来当雨天的假设 */
const WET_PACE = 46
const RAIN = /(?:下|有)(?:大|暴|小|中|阵)*[雨雪]|[雨雪]天|雨夜|雨里|阴雨|雨大/
/** 地铁不答应加密：别拿加密的数去答。先说原来那套剩多少，再按一列不加重配 */
const NO_DENSE =
  /(?:地铁|他们|对方)?[^，。]{0,4}(?:不(?:肯|同意|答应|给|批|愿意|能|让|会)?|没(?:有|法|同意|答应|批)?|拒绝)[^，。]{0,3}加密|加密[^，。]{0,6}(?:不(?:批|同意|答应|给|行|成)|没(?:批|同意|答应|谈成|下来)|(?:谈|办)不(?:成|下来))|一列(?:都|也)?不加[^，。]{0,3}(?:怎么办|咋办|如何)/
async function noDenseText(c: Ctx, asked: Partial<Scenario> = {}): Promise<string> {
  const solve = async (x: Scenario) => (await c.run<View>({ kind: 'solve', scenario: x }, 'agent-solve')).totals,
    off = { ...bareOf(c.event), rushMin: 0 },
    none = await solve(off),
    twin = { ...off, ...endEarly(off, EARLY), buses: fleet(c) },
    kept = await solve(twin),
    // 和「怎么办」那一页同一个数：车还照原来的去处开
    was = readyOf(bareOf(c.event))?.moves?.bare ?? kept.strandedAll,
    target = Math.round(none.demand * 0.05),
    // 自己说了几点散、派几辆的，先答这一套剩多少人
    given =
      asked.buses != null
        ? {
            ...off,
            ...(asked.end != null && asked.end < off.end && endEarly(off, off.end - asked.end)),
            buses: asked.buses,
          }
        : null,
    lead = given
      ? `地铁一列不加，${hm(given.end)} 散、派 ${given.buses} 辆，剩约 ${about((await solve(given)).strandedAll)} 人。`
      : ''
  // 先看早散到几点、最多派常用的那些车就够：和「怎么办」里「早几分钟散，再派车」是同一种找法
  for (let n = EARLY; n <= 60 && planned(off) - n >= SOONEST; n += EARLY)
    for (const buses of [0, BUSES]) {
      const x = { ...off, ...endEarly(off, n), buses },
        left = (await solve(x)).strandedAll
      if (left > target) continue
      return `${lead}${lead ? '早点散的' : '改用'}备用方案：早 ${n} 分钟、${hm(x.end)} 散${buses ? `，派 ${buses} 辆接驳车` : ''}，剩约 ${about(left)} 人，压到了坐地铁的 5%（约 ${about(target)} 人）以内${buses ? `，包车约 ${money(buses * busFee(c.event))}` : ''}，不靠地铁。早 ${n} 分钟要主办方先点头。这是按地铁一列不加算的：不做安排约 ${about(none.strandedAll)} 人赶不上；只早 ${EARLY} 分钟、派 ${fleet(c)} 辆，剩约 ${about(was)} 人。平时的末班车照开。这一场的设定没有动。`
    }
  // 只配不求地铁的那一套，别的几档不用等
  const t = await c.run<Advice | null>(
    { kind: 'recommend', scenario: off, target, limits: { metro: false, specials: false, early: EARLY } },
    'agent-recommend',
  )
  if (!t) throw new Error('这次推演被新的任务打断了，再问一次。')
  const x = t.scenario,
    left = t.final,
    own = x.buses > 0 || x.orig
  return `${lead}${
    own
      ? `改用备用方案：${[x.orig ? `早 ${x.orig - x.end} 分钟、${hm(x.end)} 散` : '', x.buses ? `派 ${x.buses} 辆接驳车` : ''].filter(Boolean).join('，')}，剩约 ${about(left)} 人${left > target ? `，还没压到坐地铁的 5%（${about(target)} 人）` : ''}${x.buses ? `，包车约 ${money(x.buses * busFee(c.event))}` : ''}，不靠地铁。`
      : `早散 ${EARLY} 分钟、再派 ${fleet(c)} 辆车，还剩约 ${about(was)} 人；要再少，只能更早散场。`
  }这是按地铁一列不加算的：不做安排约 ${about(none.strandedAll)} 人赶不上；只早 ${EARLY} 分钟、派 ${fleet(c)} 辆，剩约 ${about(was)} 人。平时的末班车照开。这一场的设定没有动。`
}
/** 同一场，两个人数各算一遍，第一句说哪个更糟、差多少 */
async function crowdText(c: Ctx, [a, b]: [number, number], wet: boolean): Promise<string> {
  const low = Math.min(a, b),
    high = Math.max(a, b),
    room = c.model.venue(c.event.venue),
    at = async (attendance: number) =>
      (
        await c.run<View>(
          {
            kind: 'solve',
            scenario: { ...c.event, attendance, ...(wet && { pace: Math.min(c.event.pace, WET_PACE) }) },
          },
          'agent-solve',
        )
      ).totals,
    [x, y] = [await at(low), await at(high)],
    n = (k: number) => k.toLocaleString('zh-CN'),
    part = (t: View['totals']) => `占坐地铁的 ${Math.round((t.strandedAll / Math.max(1, t.demand)) * 100)}%`
  return `${n(high)} 人更糟：约 ${about(y.strandedAll)} 人赶不上，${part(y)}；${n(low)} 人约 ${about(x.strandedAll)} 人，${part(x)}。都按${room.name} ${hm(c.event.end)} 散${wet ? `、下雨每分钟走 ${WET_PACE} 米` : ''}算。这一场的设定没有动。`
}
/** 晴天和雨天各算一遍；问到派车，车也照雨天配。只回答，不改设定 */
/** 雨天这一问里还带着的条件：早散（负）或晚散几分钟、派几辆车 */
export interface RainWith {
  shift?: number
  buses?: number
}
export async function rainText(c: Ctx, plan = false, more: RainWith = {}): Promise<string> {
  const s = plan ? bareOf(c.event) : c.event,
    left = async (x: Scenario) => (await c.run<View>({ kind: 'solve', scenario: x }, 'agent-solve')).totals.strandedAll
  if (s.pace <= WET_PACE)
    return `现在已经按每分钟 ${s.pace} 米算了，和雨天的假设一样慢：约 ${about(await left(s))} 人赶不上。这一场的设定没有动。`
  const wet = { ...s, pace: WET_PACE },
    dry = await left(s),
    slow = await left(wet)
  const tail = `每分钟走 ${WET_PACE} 米是假设，平时按 ${s.pace} 米。雨天打车更难、坐地铁的人更多，都没有算。`
  // 「下雨的话早散 20 分钟能少多少人」：两个条件一起推演，先答问的那一句
  if (more.shift || more.buses) {
    const end = s.end + (more.shift ?? 0),
      both = await left({
        ...wet,
        end,
        ...(more.buses != null && { buses: more.buses }),
      }),
      d = slow - both,
      did = [
        ...(more.shift ? [`${more.shift < 0 ? '早' : '晚'} ${Math.abs(more.shift)} 分钟散（${hm(end)}）`] : []),
        ...(more.buses ? [`派 ${more.buses} 辆接驳车`] : []),
      ].join('，再')
    return `下雨天${did}，约 ${about(both)} 人赶不上，${
      Math.abs(d) < 10
        ? `和下雨照 ${hm(s.end)} 散差不多`
        : `比下雨照 ${hm(s.end)} 散的约 ${about(slow)} 人${d > 0 ? '少' : '多'}约 ${lessOf(Math.max(slow, both), Math.min(slow, both))} 人`
    }。不下雨、照 ${hm(s.end)} 散，约 ${about(dry)} 人。${tail}这一场的设定没有动。`
  }
  if (!plan)
    return `不下雨约 ${about(dry)} 人赶不上，下雨走得慢约 ${about(slow)} 人。${tail}要按雨天看整场，就说「把这一场改成下雨」；要按雨天配车，就说「下雨天要派多少车」。这一场的设定没有动。`
  // 换一份设定去配，不留在这一场里
  const bare = bareOf(wet),
    v = await c.run<View>({ kind: 'solve', scenario: bare }, 'agent-solve'),
    t = await c.run<Tiers | null>(
      { kind: 'tiers', scenario: bare, target: Math.round(v.totals.demand * 0.05) },
      'agent-recommend',
    )
  if (!t) throw new Error('这次推演被新的任务打断了，再问一次。')
  const own = t.tiers.find((x) => !x.trains && x.buses > 0),
    few = await left({ ...bare, buses: fleet(c) }),
    head = own
      ? `要派 ${own.buses} 辆接驳车：${own.what}，剩约 ${about(own.left)} 人${own.left > t.target && about(own.left) !== about(t.target) ? `，还没压到 ${about(t.target)} 人的目标` : ''}，包车约 ${money(own.yuan)}。时刻不动、只派 ${fleet(c)} 辆，剩约 ${about(few)} 人。`
      : slow <= t.target
        ? `可以不派车：赶不上的人不到坐地铁的 5%。想稳一点，派 ${fleet(c)} 辆，剩约 ${about(few)} 人。`
        : `光靠早散和派车压不到坐地铁的 5%；派 ${fleet(c)} 辆，剩约 ${about(few)} 人。`
  return `下雨天${head}不下雨约 ${about(dry)} 人赶不上，下雨走得慢约 ${about(slow)} 人。${tail}要照雨天配，就说「改成下雨，配一套方案」。这一场的设定没有动。`
}

// ── 车价 ──
const YUAN = '(?:元|块钱?|块)',
  EACH = '(?:每|一|1|单)(?:辆|台|部)(?:接驳车?|大巴车?|车)?',
  // 和 local.ts 互相引用，用到时才拼
  PRICE = () =>
    new RegExp(
      `${EACH}(?:要|按|是|算|大概|大约|约|得|卖|报价|租金|包车费?|价格|价|花)*${N}(?!\\d|[万千百]?(?:多|个|名|位)?(?:人|座|分|小时|趟|班|公里|辆))${YUAN}?|${N}${YUAN}?(?:钱)?(?:一|每|\\/|1)(?:辆|台|部|车)|(?:接驳车?|大巴车?|班车|车价|包车)[^，。\\d]{0,4}${N}${YUAN}`,
    ),
  COST = /多少钱|总共|一共|总价|合计|花多少|要多少(?!辆|车|人)|贵不贵|费用|几万/
/** 「3 万」「3,000 元」 */
const money = (n: number) => (n >= 10000 ? `${Number((n / 10000).toFixed(2))} 万元` : `${n.toLocaleString('zh-CN')} 元`)
const priceText = (each: number, said?: number, purse?: number) => (c: Ctx) => {
  const n = said ?? c.event.buses
  if (purse != null) {
    const k = Math.floor(purse / each)
    return `每辆按 ${money(each)}，${money(purse)}能包 ${k} 辆。${k ? `要按这个数配，就说「最多 ${Math.min(k, 300)} 辆车，配一套方案」。` : ''}这一场的设定没有动。`
  }
  if (!n)
    return `每辆按 ${money(each)}，现在的方案里还没有接驳车。派 ${fleet(c)} 辆就是 ${money(each * fleet(c))}。这一场的设定没有动。`
  return `每辆按 ${money(each)}，${said ? '' : '现在派 '}${n} 辆，一共 ${money(each * n)}。${each === BUS_YUAN ? '' : `我们平时按每辆约 ${money(BUS_YUAN)}的参考价算。`}这一场的设定没有动。`
}

// ── 总预算 ──
let pocketed: RegExp | undefined
const PURSE = () =>
    (pocketed ??= new RegExp(
      `(?:预算|经费)[^，。\\d一二两三四五六七八九十]{0,8}${N}${YUAN}?|(?:只有|只够|只能花|只能出|最多花|最多出|最多拿|总共|一共|手里有?|不超过)[^，。\\d一二两三四五六七八九十]{0,4}${N}${YUAN}|${N}${YUAN}(?:的?(?:预算|经费)|以内|以下|之内|(?:[^，。]{0,3}(?:能|可以|够|怎么)))`,
    )),
  /** 说的是单价、问的是辆数和别的账，不归这里 */
  NOT_PURSE = new RegExp(
    `${EACH}|(?:\\/|一|每)(?:辆|台|部)|单价|几辆|多少辆|几台|值不值|值得|打车|人均|每人|个人|门票|票价|号线|控制|压到|降到`,
  )
/** 钱是死的：最多能包几辆，配上早散各剩多少人。只比较，不改设定 */
export async function purseText(c: Ctx, total: number): Promise<string> {
  const s = bareOf(c.event),
    fee = busFee(c.event),
    all = Math.floor(total / fee),
    left = async (x: Partial<Scenario>) =>
      (await c.run<View>({ kind: 'solve', scenario: { ...s, ...x } }, 'agent-solve')).totals.strandedAll,
    base = await left({}),
    head = `包车按每辆一晚约 ${money(fee)}，${money(total)}`
  if (base < FEW) return `${setting(c, s)}，约 ${about(base)} 人赶不上，不用包车，帮他们约车就行。这一场的设定没有动。`
  if (!all)
    return `${head}不够包一辆。不花钱的办法是早点散：早 ${EARLY} 分钟，约 ${about(base)} 人降到约 ${about(await left(endEarly(s, EARLY)))} 人。这一场的设定没有动。`
  let n = Math.min(all, 300),
    bus = await left({ buses: n }),
    spare = ''
  // 车多了送的都是零头：退到一半差不了多少，就不劝他花完
  for (let half = Math.ceil(n / 20) * 10; n > 20 && half < n; half = Math.ceil(n / 20) * 10) {
    const x = await left({ buses: half })
    if (x - bus > (n - half) * 10) break
    n = half
    bus = x
    spare = `不用花完：派到 ${n} 辆（${money(n * fee)}）就差不多了，再多派，每 10 辆多送不到 100 人。`
  }
  const both = await left({ ...endEarly(s, EARLY), buses: n }),
    more = await left({ ...endEarly(s, 2 * EARLY), buses: n }),
    goal = Math.round(s.attendance * s.metroShare * 0.05),
    fit = both <= goal ? EARLY : more <= goal ? 2 * EARLY : 0
  // 先说做什么、还剩多少人，钱怎么折成车放第二句
  const best = fit === 2 * EARLY ? more : both,
    pick = fit === 2 * EARLY ? 2 * EARLY : EARLY
  return [
    `早 ${pick} 分钟散，再派 ${n} 辆车，约 ${about(base)} 人降到约 ${about(best)} 人${fit ? `，不用请地铁延末班` : ''}。`,
    `${head}最多包 ${all} 辆。${spare}`,
    `${pick === EARLY ? '' : `只早 ${EARLY} 分钟、也派 ${n} 辆，剩约 ${about(both)} 人；`}时刻不动，只派 ${n} 辆，剩约 ${about(bus)} 人${pick === EARLY ? `；早 ${2 * EARLY} 分钟散再派，剩约 ${about(more)} 人` : ''}。`,
    fit ? '' : `都还没压到坐地铁的 5%（约 ${about(goal)} 人），剩下的要靠再早散，或者请地铁延时。`,
    `要照着排，就说「早 ${pick} 分钟散，派 ${n} 辆车」。这一场的设定没有动。`,
  ].join('')
}
/** 包车一共花这么多，值不值：多送走一个人合多少钱 */
const worthText = async (c: Ctx, total: number, said?: number): Promise<string> => {
  const n = said ?? (c.event.buses || fleet(c)),
    now = { ...c.event, buses: n },
    [a, b] = [
      await c.run<View>({ kind: 'solve', scenario: { ...c.event, buses: 0 } }, 'agent-solve'),
      await c.run<View>({ kind: 'solve', scenario: now }, 'agent-solve'),
    ],
    more = a.totals.strandedAll - b.totals.strandedAll,
    x = Math.round(total / Math.max(1, more))
  if (more < 20) return `不值：派 ${n} 辆，这一场几乎不会多送走人，约 ${about(b.totals.strandedAll)} 人还是赶不上。`
  return `${x > 100 ? '不一定值' : '多半值'}：${money(total)}包 ${n} 辆，多送走约 ${about(more)} 人，每人约 ${x} 元。${
    x > 100
      ? '超过每人 100 元，先问问发打车补贴要多少，再决定。这条 100 元的线是我们定的。'
      : '要和打车比，在协调会单底下请高德查一次从场馆回去的打车费。'
  }赶不上的从约 ${about(a.totals.strandedAll)} 人降到约 ${about(b.totals.strandedAll)} 人。没算引导员工钱。这一场的设定没有动。`
}
// ── 认话 ──
/** 句子里剩下的场馆、人数、时刻、派几辆车，照样改 */
export const rest = (c: Ctx, ks: string[]): Call[] => {
  const q = ks.filter((k) => k && !AND_THEN.test(k)).join('，')
  return (
    (q &&
      understand(c, q)
        ?.filter((x) => /^(?:simulate_event|apply_measures)$/.test(x.name))
        .map((x) => ({ ...x, quiet: true }))) ||
    []
  )
}
/** 问话那一小句前面带着的场馆、人数、时刻：「五棵松 1.5 万人 22:30 散场 8 号线和 5 号线延时哪个好」 */
const front = (k: string, re: RegExp): string => {
  const m = re.exec(k)
  return m ? k.slice(0, m.index).replace(/(?:那么?|要是|如果|万一|假如)+$/, '') : k
}
export const say = (text: (c: Ctx) => string | Promise<string>): Call => ({ name: 'say', args: { text } })
/** 这几句单独认。都不是的返回 null，走平常那条路 */
/** 画像只有办过的场次才有，「11 月 7 日那场」说的是过去最近的那一天 */
const lastDay = (m: number, d: number, y?: number): string => {
  const now = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10),
    md = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    year = +now.slice(0, 4)
  return `${y ?? (md <= now.slice(5) ? year : year - 1)}-${md}`
}
/** 「哪个场馆适合办到十点半」：五个核对过的场馆，各按平常一场的人数，都到这个时刻散，比坐地铁的人里几成赶不上 */
const hallsText = (end: number) => async (c: Ctx) => {
  const rows: { name: string; n: number; left: number; share: number }[] = []
  for (const v of c.model.packs.venues.filter((x) => !x.auto)) {
    const s: Scenario = {
        ...bareOf(c.event),
        ...typical(v),
        venue: v.id,
        notice: undefined,
        service: c.event.service,
        end,
      },
      x = await c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve')
    rows.push({
      name: v.name,
      n: s.attendance,
      left: x.totals.strandedAll,
      share: x.totals.strandedAll / Math.max(1, x.totals.demand),
    })
  }
  rows.sort((a, b) => a.share - b.share)
  const cent = (x: number) => (x < 0.01 ? '不到 1%' : `${Math.round(x * 100)}%`),
    [best] = rows,
    worst = rows[rows.length - 1],
    fine = rows.filter((x) => x.share <= 0.05)
  return `${hm(end)} 散，${best.name}最合适：坐地铁的人里约 ${cent(best.share)} 赶不上${fine.length ? '' : '，可也超过了 5%，五个场馆都偏晚'}；${worst.name}最不合适，约 ${cent(worst.share)}。\n${rows
    .map((x) => `${x.name} ${x.n.toLocaleString('zh-CN')} 人，约 ${about(x.left)} 人赶不上（${cent(x.share)}）`)
    .join(
      '；',
    )}。\n各按平常一场的人数算，只看地铁，没管档期和场地。现在这一场的设定没有动。要看哪一个，说「换到${best.name}，${hm(end)} 散场」。`
}
/** 还没派车就问「派车往哪开」：先按 20 辆试算一遍，不改设定 */
export const wouldGo = async (c: Ctx): Promise<string> => {
  const s = { ...c.event, buses: fleet(c) },
    x = await c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve'),
    was = await c.run<View>({ kind: 'solve', scenario: c.event }, 'agent-solve'),
    S = c.model.packs.networks[s.service].stations
  if (!x.shuttle?.stops.length) return '这一场哪个方向都凑不满一辆车，不用派接驳车。'
  return `派 ${fleet(c)} 辆的话，开往${x.shuttle.stops.map((y) => `${placeText(S[y.stop].n)}（${y.runs} 班，约 ${about(y.riders)} 人）`).join('、')}，赶不上的从约 ${about(was.totals.strandedAll)} 人降到约 ${about(x.totals.strandedAll)} 人。这是试算，还没有派；要照它排，说「派 ${fleet(c)} 辆接驳车」。`
}
/** 问到几点散行不行、哪个场馆合适的，只比给他看，不改设定。k 是把钟点换成 # 的那一句 */
export function tillAsk(c: Ctx, k: string, till: number): Call[] | null {
  if (till < 1200 || till > 1470) return null
  const ask = k.replace(/[？?。]/g, '')
  if (
    /^[^，]{0,4}(?:哪个|哪家|哪一?个|哪些)(?:场馆|馆|场地|体育馆|地方)[^，]{0,8}(?:办|开|演|唱|拖|散|结束|到)[^，]*#[^，]*$/.test(
      ask,
    )
  )
    return [say(hallsText(till))]
  if (
    till !== c.event.end &&
    /^(?:那|如果|要是|万一)?(?:散场|结束)?(?:改|拖|推迟|延|办|开|演|唱|搞)?(?:到|在|成)?#(?:才|再)?(?:散场?|结束|收场|完)?(?:行不行|行吗|可以吗|可不可以|成不成|成吗|来得及吗|要紧吗|有没有问题)$/.test(
      ask,
    )
  )
    return [
      { name: 'delay_curve', args: { from: hm(Math.min(till, c.event.end)), to: hm(Math.max(till, c.event.end)) } },
    ]
  return null
}
export function sayings(c: Ctx, q: string): Call[] | null {
  const ks = q.split(/[，。]/).filter(Boolean),
    has = (re: RegExp) => re.test(q),
    buses = () => {
      const m = new RegExp(`${N}(?:辆|台)(?!网约|出租)`).exec(q.replace(/[一1](?=辆|台)/g, '#'))
      return m ? (cnNumber(m[1]) ?? undefined) : undefined
    },
    span = (k: string) => {
      const m = new RegExp(SPAN).exec(k)
      return m ? (spanOf(m[0]) ?? undefined) : undefined
    }

  if (has(MCP_DIFF)) return [say(() => MCP_SAY)]
  if (has(BOIL) && !has(/\d|住|广播|短信/)) return [say(boilText)]
  // 「按高德的末班算是多少人」
  if (
    has(/(?:按|照|用|换成?)[^，。]{0,3}高德[^，。]{0,8}(?:末班|时刻)?[^，。]{0,6}(?:多少人|几个人|剩多少|差多少人)/) &&
    !has(FLEET)
  )
    return [say(heedText)]
  // 「接驳车会不会从人流里穿过去，怎么绕开」
  if (
    has(
      /(?:人流|人堆|人群|散场的人)[^，。]{0,8}(?:穿|绕|避|撞|冲突|交叉)|(?:穿过|绕开|避开|绕过|撞上)[^，。]{0,8}(?:人流|人堆|人群|散场的人)/,
    )
  )
    return [say(aroundText)]
  // 「按现在的路况往哪派最好」「接驳车几点以后接不上地铁」
  if (has(ROADS) && has(/往哪|派到?哪|派去哪|怎么派|去哪几/)) return [say(roadsText)]
  if (has(FLEET) && has(/几点(?:以后|之后|后)?[^，。]{0,8}(?:接不上|换不上|赶不上|没地铁|接得上|换得上|换乘)/))
    return [
      ...rest(
        c,
        ks.filter((k) => !/几点/.test(k)),
      ),
      say(lastRideText),
    ]
  // 「接驳车按现在的路况来得及吗」
  if (
    has(FLEET) &&
    has(ROADS) &&
    has(/高德|现在|此刻|当前|目前|今晚|复核|核一下|路况/) &&
    !has(/\d+ ?分钟|慢|晚到|万一|如果|要是/)
  )
    return [
      ...(buses() != null && buses() !== c.event.buses
        ? [{ name: 'apply_measures', args: { shuttle_buses: buses() }, quiet: true } as Call]
        : []),
      say(roadsText),
    ]
  // 「从鸟巢到安贞门现在堵不堵」
  const road =
    /(?:从[^，。]{2,12}?)?(?:到|去|往)([^，。]{2,12}?)(?:的路上?)?(?:现在|此刻|今晚|目前)?(?:路上)?(?:堵不堵|堵吗|堵车吗|堵车不|路况)/.exec(
      q,
    )
  if (road && !has(FLEET))
    return [{ name: 'drive_time', args: { place: road[1].replace(/(?:现在|此刻|今晚|目前)$/, '') } }]
  // 「剩下的人半夜怎么回」
  if (has(THEM) && has(HOMEWARD) && !has(/我|住|几点|最晚|\d/)) return [say(homeText)]
  if (
    /^(?:那|请问|末班(?:车)?(?:都)?过了?(?:以?后)?|半夜|晚上|散场后|地铁停了|，)*(?:还|到底)?有(?:没有)?夜班(?:公交|车)(?:可以坐|坐)?[吗么呢]?$/.test(
      q.replace(/[。？?]/g, ''),
    )
  )
    return [say(homeText)]
  // 「提前开演行不行」「早散怎么做到」：没说提前多少，先讲清两种做法各要谁点头
  if (
    has(
      /提前开演|提早开演|早点开演|删(?:减)?返场|砍返场|(?:早散|提前散场?|早点散)[^，。]{0,3}(?:怎么|如何|咋)(?:做|办|实现|弄)|(?:怎么|如何|咋)(?:才)?(?:能|做到)?(?:早散|提前散|早点散)/,
    ) &&
    !has(/\d|[一二两三四五六七八九十半]+ ?(?:分钟|小时|刻|首)/)
  )
    return [say(earlyText)]
  // 「地铁不同意加密怎么办」
  if (has(NO_DENSE) && has(/怎么办|咋办|怎么弄|如何|备用|还剩|多少|方案|呢$/)) {
    const n = /(\d+)辆/.exec(q),
      at = /(\d{1,2})[:：](\d{2})/.exec(q)
    return [say((x) => noDenseText(x, { ...(n && { buses: +n[1] }), ...(at && { end: +at[1] * 60 + +at[2] }) }))]
  }
  // 「接驳车不要去安贞门」「安贞门不能停大巴」
  const off =
    /(?:接驳车?|大巴|班车|摆渡车|^车)[^，。]{0,2}(?:不要|别|不能|不)(?:再)?(?:去|往|开到|开往|停在|停|到)([^，。]{2,8}?)(?:站|了|吧|那边)*$|^([^，。]{2,8}?)站?(?:那边|门口)?(?:不能|不让|不许|没法)停(?:大巴|接驳车?|车)/
  for (const k of ks) {
    const m = off.exec(k),
      n = m && (m[1] ?? m[2])
    if (n && c.model.packs.networks[c.event.service].stations.some((x) => bareText(x.n) === n))
      return [{ name: 'apply_measures', args: { avoid_stops: [...new Set([...(c.event.skip ?? []), n])] } }]
  }
  // 「奥林匹克公园 45%，奥体中心 24%……对得上吗」：两个以上站口带着百分数，就是拿占比来核站口。
  // 只核对；说了「就按这个算」「定标」才改后面的推演
  const seen = c.model.gates(c.event).flatMap((g) => {
    const at = q.indexOf(bareText(g.station)),
      m =
        at < 0
          ? null
          : /^(?:站口?|口)?[^\d，。；、%]{0,4}(\d+(?:\.\d+)?)%/.exec(q.slice(at + bareText(g.station).length))
    return m ? [`${g.station} ${m[1]}%`] : []
  })
  // 只报了一个站的：一个站定不了快慢，把另外几个站要过来
  if (seen.length === 1 && !has(/住|几点|末班|怎么走/)) {
    const [one] = seen,
      others = c.model
        .gates(c.event)
        .map((g) => g.station)
        .filter((n) => !one.startsWith(n))
    return [
      say(
        () =>
          `只有${one.replace(' ', '站的 ')}，定不了站口的快慢：占比要几个站放在一起比。再给我${others.map((n) => `${placeText(n)}站`).join('、')}的占比，设备数也行，照「站名 百分数」一个个写。`,
      ),
    ]
  }
  if (seen.length > 1) {
    const day = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]/.exec(q),
      size = /(\d+(?:\.\d+)?)万人/.exec(q),
      end = /(\d{1,2}):(\d\d)(?=散|结束)/.exec(q)
    const date = day && lastDay(+day[2], +day[3], day[1] ? +day[1] : undefined)
    return [
      {
        name: 'calibrate_gates',
        args: {
          gate_shares: seen.join('，'),
          // 我们自己查过画像的那一场，几点散、多少人是知道的
          ...(date === '2026-11-07' && c.event.venue === 'birdnest' && { attendance: 65000, end: '21:40' }),
          ...(date && { date }),
          ...(size && { attendance: Math.round(+size[1] * 1e4) }),
          ...(end && { end: `${end[1]}:${end[2]}` }),
          ...(has(/按(?:这个|它|这份)|照(?:这个|它|这份)|定标|就这么/) && { apply: true }),
        },
      },
    ]
  }
  // 「包车预算只有 3 万元，怎么安排」：是总价，不是一辆的价
  // 又说了不能早散的，交给 limits 按剩下的办法配
  const pocket = has(NOT_PURSE) || STAY_LATE.test(q) ? null : ks.findIndex((k) => PURSE().test(k))
  if (pocket != null && pocket >= 0) {
    const m = PURSE().exec(ks[pocket])!,
      yuan = cnNumber(m[1] ?? m[2] ?? m[3])
    if (yuan != null && yuan >= 100)
      return [
        ...rest(
          c,
          // 「奥林匹克公园站封站怎么办」：问法去掉，封站留下，钱要按封了站以后算
          ks
            .filter((_, i) => i !== pocket)
            .map((k) => k.replace(/(?:要|该|又|那)?(?:怎么|咋)(?:办|弄|安排|排|整|配)?.*$/, ''))
            .filter((k) => k && !/地铁(?!站)|延/.test(k)),
        ),
        ...(/(?:下|有)(?:大|暴|小|中|阵)*雨|雨天/.test(q) && !/不下雨|没下?雨/.test(q)
          ? [{ name: 'simulate_event', args: { walk_speed: WET_PACE }, quiet: true } as Call]
          : []),
        say((x) => purseText(x, yuan)),
      ]
  }
  // 「换到工体能少多少人」：只换场馆，别的都不动
  const swap =
    ks.length <= 2 &&
    /^(?:要是|如果|那|这一?场|同一?场|同样的?|把)*(?:换|挪|搬|改)(?:到|在|去|成)([^，。\d]{2,10}?)(?:办|演|开)?(?:的话|呢)?[，]?(?:能|会|可以|要|得|是不是|会不会)*(?:少|多|好|差)(?:一?[点些]|多少|几)[^，]*$/.exec(
      q,
    )
  if (swap && hallOf(c.model.packs, swap[1])) return [say((x) => swapText(x, swap[1]))]
  // 「接驳车值不值」「多送一个人要多少钱」：按现在的单价算
  if (
    has(/接驳|大巴|班车|包车|派车/) &&
    has(/值不值|值得?吗|划算|划不划|贵不贵|(?:每|一)个?人(?:合|要|摊)?多少钱/) &&
    !PRICE().test(q)
  )
    return [say((x) => worthText(x, (buses() ?? (x.event.buses || fleet(c))) * busFee(x.event), buses()))]
  // 车价：数字是钱，不是人数
  const price = PRICE().exec(q)
  if (price) {
    const got = cnNumber(price[1] ?? price[2] ?? price[3]),
      // 「接驳车花 3.6 万元值不值」：没说每辆，又是上万的数，说的是总价
      whole = got != null && got >= 10000 && !/(?:每|一|1|\/|单)(?:辆|台|部|车)|单价/.test(q) && !has(/预算|经费/)
    if (whole) return [say((x) => worthText(x, got, buses()))]
    const each = got,
      purse = new RegExp(`(?:预算|经费)[^，。\\d]{0,6}${N}|${N}${YUAN}?的?(?:预算|经费)`).exec(q.replace(price[0], '#'))
    if (each != null && each >= 100 && (has(COST) || purse || !has(/人|散场/)))
      return [say(priceText(each, buses(), purse ? (cnNumber(purse[1] ?? purse[2]) ?? undefined) : undefined))]
  }

  // 没人引导，接驳车还能送走多少
  if (has(NO_GUIDE) && !has(/接驳|大巴|班车|摆渡|[辆台]|派车|住|我/)) return [say(guideText)]
  if (has(NO_GUIDE) && has(/接驳|大巴|班车|摆渡|[辆台]|派车/)) {
    const n = buses()
    return [say((x) => aloneText(x, n))]
  }

  // 接驳车路上慢了
  const slow = ks.findIndex((k) => lateRide(k, span(k) != null))
  if (slow >= 0) {
    const k = ks[slow],
      x = /([\d一两二三]+)倍/.exec(k),
      n = x ? cnNumber(x[1]) : null,
      way = {
        more: x ? undefined : span(k),
        times: n == null ? undefined : /多|慢/.test(k) ? n + 1 : n,
        buses: buses(),
      }
    // 「派 20 辆，堵车晚 10 分钟」：派几辆是真要派的，照改
    const set = rest(c, [
      ...ks.slice(0, slow),
      front(k, /接驳|大巴|摆渡|班车|车队|[\d一二两三四五六七八九十]+[辆台]|路上|半路|堵车/),
    ])
    return [
      ...set,
      say((y) => lateRideText(y, set.some((z) => z.args.shuttle_buses != null) ? { ...way, buses: undefined } : way)),
    ]
  }

  // 下雨。问那天下不下的，去查天气
  // 「下雨 6 万人和 3 万人哪个更糟」：几个人数各算一遍，第一句给结论
  const crowds = [
    ...new Set(
      [...q.matchAll(/(\d[\d,]*(?:\.\d+)?) ?(万|千)?(?=人|个人|和|跟|还是|与)/g)].map((x) => {
        const n = Number(x[1].replace(/,/g, '')) * (x[2] === '万' ? 1e4 : x[2] === '千' ? 1e3 : 1)
        return Math.round(n)
      }),
    ),
  ].filter((n) => n >= 1000)
  if (crowds.length === 2 && has(/哪个|哪种|更糟|更惨|更严重|差多少|差几|相差|对比|比较|比一比|区别|还是/))
    return [say((x) => crowdText(x, crowds as [number, number], has(RAIN)))]
  if (has(RAIN) && !has(/天气|预报|会不会|会下|下不下|[雨雪](?:了|啊)?[吗么]|带伞|步速|多少度/)) {
    const cars = has(/派|多少车|几辆|多少辆|接驳|大巴|配|怎么办|咋办|有什么办法/),
      set = rest(
        c,
        // 「下雨加上 8 万人」：雨后面还跟着一个条件，断开来认
        ks
          .flatMap((k) =>
            k
              .replace(
                /([雨雪]天?)(?:的话|了|时)?(?:又|再|还|而且|并且|外|另)*(?:加上?|有|来了?|是)(?=[^，。]{0,3}\d)/g,
                '$1，',
              )
              .split('，'),
          )
          .map((k) => front(k, new RegExp(`${RAIN.source}|多少|几辆|配|呢|怎`))),
      )
    // 一句里还问了外地的：先说清那一半没算
    const far = awayOf(q.replace(/比/g, '，').replace(/跟|和|与/g, '，那'))
    const early = new RegExp(`(提前|早|晚|拖|推迟)[^，。]{0,3}?(${SPAN})`).exec(q),
      n = early && spanOf(early[2]),
      bus = /(\d+)(?:辆|台|部)/.exec(q),
      more: RainWith = {
        ...(n && { shift: /提前|早/.test(early![1]) ? -n : n }),
        ...(bus && !has(/最多|不超过|至多/) && { buses: Number(bus[1]) }),
      }
    // 点名要改成雨天的，真改：和场次栏里拨「下雨」一样
    if (
      has(/(?:改|换|设|调|按|算)(?:成|为|到)?(?:下雨天?|雨天)(?:来|算|配|了|吧)*(?=[，。]|$)/) &&
      !has(/多少|几辆|会不会|吗|呢/)
    )
      return [
        { name: 'simulate_event', args: { walk_speed: WET_PACE } } as Call,
        ...(has(/配|方案/) ? [{ name: 'recommend', args: {} } as Call] : []),
      ]
    // 早散几分钟、派几辆由下面那句一起算，不先改进这一场，不然会算两遍
    const own = [...(more.shift && !/\d[点:：]\d*/.test(q) ? ['end'] : []), ...(more.buses ? ['shuttle_buses'] : [])],
      kept = set.flatMap((x) => {
        const args = Object.fromEntries(Object.entries(x.args).filter(([k]) => !own.includes(k)))
        return Object.keys(x.args).length && !Object.keys(args).length ? [] : [{ ...x, args }]
      })
    // 「下雨了广播怎么念」：先说多几个人，再给念的那几句
    const read = has(/广播|播报|喊话|怎么念|念什么|喊什么/)
    return [
      ...kept,
      ...(far ? [say(() => `没有算${far}：现在只有北京的时刻表，比不了。下面只算眼前这一场。`)] : []),
      say((x) => rainText(x, cars && !more.shift && !more.buses, more)),
      ...(read ? [{ name: 'announcement', args: {} } as Call] : []),
    ]
  }

  const lines = [...new Set([...q.matchAll(new RegExp(LINE, 'g'))].map((x) => x[0]))]

  // 「早散 10 分钟还是派 20 辆，只能选一样」：只比较
  const sooner = has(/提前[^，。]{0,8}(?:散|结束|收)|早[^，。]{0,7}(?:散|结束)|早散/),
    ride = has(/派[^，。]{0,4}[车辆]|接驳|大巴/),
    long = has(/延时|延地铁|地铁延|延长|号线[^，。]{0,4}延/)
  // 没说几分钟、几辆、哪条线的「派车和延时哪个更管用」，照平常几招各做一样
  if (
    [sooner, ride, long].filter(Boolean).length > 1 &&
    (sooner || lines.length || has(/\d/)) &&
    !has(ASK_LONG) &&
    !has(/我|住/) &&
    has(/还是|或者?|二选一|只能?选|[选挑]哪|哪个|哪样|哪种/)
  ) {
    const m = new RegExp(`(?:提前|早)[^，。]{0,3}?(${SPAN})`).exec(q),
      ext = new RegExp(`延[^，。]{0,3}?(${SPAN})`).exec(q),
      n = buses() ?? (c.event.buses || fleet(c)),
      way = {
        ...(sooner && { sooner: (m && spanOf(m[1])) || 15 }),
        ...(ride && { buses: n }),
        ...(long && { minutes: (ext && spanOf(ext[1])) || 30, ...(lines.length && { lines }) }),
      }
    return [
      ...rest(
        c,
        ks.map((k) => front(k, /提前|早|派|接驳|大巴|延|只|还是|选|哪|\d+号线/)),
      ),
      say((x) => compareText(x, way)),
    ]
  }

  // 「比较一下 8 号线和 5 号线延时」：只排给他看
  if (
    lines.length > 1 &&
    has(/延/) &&
    has(/比较|对比|比一?比|相比|哪个|哪条|还是|谁/) &&
    !has(/别延|不延|不能延|方案/)
  ) {
    const m = span(q)
    return [
      ...rest(
        c,
        ks.map((k) => front(k, new RegExp(`比较|对比|比一?比|哪|延|还是|${LINE}`))),
      ),
      { name: 'rank_lines', args: { lines, ...(m && { minutes: m }) } },
    ]
  }
  // 「哪条线延时最不划算」：从最没用的说起
  if (
    !lines.length &&
    has(/哪[^，。]{0,8}最(?:不(?:划算|管用|值|该|有用|有效)|没用|没必要|没效果|白费|亏)/) &&
    has(/线|延/)
  )
    return [
      ...rest(
        c,
        ks.map((k) => front(k, /哪|延|最/)),
      ),
      { name: 'rank_lines', args: { least: true } },
    ]

  // 「要不要派车或者请地铁延时」：两样都在问，照平常配几档
  if (!lines.length && ride && long && !/\d|住|我/.test(new RegExp(`${WORTH_IT}.*`).exec(q)?.[0] ?? '1'))
    return [
      ...rest(
        c,
        ks.map((k) => front(k, new RegExp(WORTH_IT))),
      ),
      { name: 'recommend', args: {} },
    ]
  // 「要不要请地铁延时」：先答结论。说了目标、预算，或者连派车一起问的，照平常配方案
  const at = ks.findIndex((k) => ASK_LONG.test(k))
  if (
    at >= 0 &&
    !lines.length &&
    has(/地铁|末班|延|线/) &&
    !has(
      /哪|几条|多少钱|费用|成本|预算|目标|达标|控制在|压到|以内|住|不派|只延|只靠|[要该用]不[要该用][^，。]{0,4}(?:派|接驳|大巴)/,
    )
  ) {
    const k = ks[at],
      m = ASK_LONG.exec(k)!,
      tail = k.slice(m.index + m[0].length)
    if (
      !/^[^，。]{0,3}(?:散场|演出|返场|结束|开场|唱|大巴|接驳|摆渡|公交|班车)/.test(tail) &&
      !/返场|安可|演出|加演/.test(m[0])
    )
      return [
        ...rest(c, [
          ...ks.slice(0, at),
          k.slice(0, m.index).replace(/(?:那么?|请|让|找|跟|和)*(?:地铁|末班车?)(?:公司|方面|那边)?$/, ''),
          /散|万人|观众/.test(tail) ? tail : '',
          ...ks.slice(at + 1),
        ]),
        say(metroText),
      ]
  }

  // 「派 30 辆车够不够」：先答够还是不够
  if (has(ENOUGH) && buses() != null && ride && !has(/只|光|司机|志愿|人手|地铁|延|运力|[要得]几辆/)) {
    const set = rest(
      c,
      ks.map((k) => k.replace(ENOUGH, '')),
    ).map((x) => ({ ...x, quiet: false }))
    if (set.length === 1 && set[0].args.shuttle_buses != null) return [...set, { ...say(enoughText), first: true }]
  }

  // 「高德说半夜还能坐地铁，信谁」
  const odd = ks.filter((k) => AMAP_NIGHT.test(k) || TRUST.test(k))
  if (has(AMAP_NIGHT) && has(/信谁|信哪|听谁|真的|对吗|对不对|准|为什么|为啥|怎么|不一样|错|能坐|可信|靠谱|[吗么]/))
    return [
      ...rest(
        c,
        ks.filter((k) => !odd.includes(k)),
      ),
      say(amapNightText),
    ]

  // 「核对一下高德的末班」：没说去哪；说了的，换成听得懂的那句
  if (
    (has(/核对|复核|核实|验证|对一?下|对一?对|对一遍|差(?:多少|几)|准不准|准吗|准不|对得上|一致/) ||
      (has(/高德/) && has(/比一?比|比一?下|一样|对比/))) &&
    has(/高德|末班|时刻/) &&
    !has(/号线|协调|名单/)
  ) {
    const left = q
      .replace(/[，。]/g, '')
      .replace(VERIFY, '')
      .replace(
        /核对|复核|核实|验证|对比|对一?下|对一?对|比一?比|比一?下|对一遍|差(?:多少|几)(?:分钟?)?|对得上|一致|准[吗不]|高德|首末班车?|末班车?|时刻表?|数据|结果|准不准|对不对|是不是|一样|地铁|地图|那天|今晚|晚上|一下|一遍|帮我|请|这一?场|场馆|所有|全部|各条?线?|我们|你们|他们|时间/g,
        '',
      )
      .replace(/[的吗呢吧啊了和跟与里上去到往]/g, '')
    if (left.length <= 1) return [say(verifyText)]
  }
  return null
}
