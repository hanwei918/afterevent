/** 常追问的几句「会怎样」「为什么」：某条线提前收车、没人听引导、站口多放人、车为什么开到那儿、为什么不求地铁、
 *  对方不同意提前散。都只回答，不改设定 */
import { bareOf, hasMoves, planned, sooner, type Scenario } from '../app/state/scenario.ts'
import { fleet, EARLY, FEW, SOON, type Moves } from '../app/analysis/moves.ts'
import { readyOf } from '../app/state/ready.ts'
import { onwardText, runsheet } from '../app/sheet/runsheet.ts'
import { lastAt, SLACK, type Cuts, type Shorter } from '../app/analysis/shorter.ts'
import { about, bareText, gap, lessOf, lineText, placeText } from '../app/text/text.ts'
import type { View } from '../app/state/view.ts'
import { clock as hm } from '../engine/network.ts'
import { aloneText, lateRideText, metroText, NO_GUIDE, rest, say } from './sayings.ts'
import { compareText, gateText, guideText, leftText, lineName, openText, setting, st, type Ctx } from './tools.ts'
import { LINE, SPAN, spanOf, type Call } from './local.ts'

const STAY = '这一场的设定没有动。'
const solve = (c: Ctx, s: Scenario) => c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve')
const leftOf = async (c: Ctx, s: Scenario) => (await solve(c, s)).totals.strandedAll

// ── 提前收车 ──
/** lines 是空的就是每条线。没说提前多久的先按半小时；说了几点收的，照场馆门口的末班往回算 */
export async function closeText(c: Ctx, lines: string[], way: { minutes?: number; until?: number }): Promise<string> {
  const s = c.event,
    P = c.model.packs.networks[s.service],
    n = way.minutes ?? 30,
    cuts: Cuts = {}
  if (way.until != null) {
    for (const l of lines) {
      const line = c.model.lineId(s.service, l),
        near = c.model.gates(s).find((a) => P.lines[line].seq.includes(c.model.stationId(s.service, a.station)))
      if (!near)
        return `${lineText(l)}不经过场馆，几点收车要按换乘的那一站说。可以问「${lineText(l)}提前半小时收车会怎样」。`
      const at = c.model.stationId(s.service, near.station)
      cuts[l] = P.lines[line].dirs.map((_, dir) =>
        Math.max(0, (lastAt(c.model, s, line, dir, at) ?? 0) - way.until! + SLACK),
      )
      if (!(cuts[l] as number[]).some((x) => x > SLACK))
        return `${lineText(l)}在${st(placeText(near.station))}的末班本来就不晚于 ${hm(way.until)}，和现在一样。${STAY}`
    }
  } else for (const l of lines.length ? lines : ['*']) cuts[l] = n
  const r = await c.run<Shorter | null>({ kind: 'shorter', scenario: s, cuts }, 'agent-shorter')
  if (!r) throw new Error('这次推演被新的任务打断了，再问一次。')
  const who = lines.length ? lines.map(lineText).join('、') : '每条地铁线',
    // 一条线在场馆边上停几个站的，只说最近的那一站
    seen = new Set<string>(),
    last = r.last.filter((x) => {
      const k = `${x.line}/${x.dir}`
      return x.was > x.now && !seen.has(k) && !!seen.add(k)
    }),
    more = gap(r.base, r.left)
  return [
    way.until != null
      ? `按${who} ${hm(way.until)} 收车试算：`
      : `${way.minutes == null ? '没说提前多久，先按半小时算。' : ''}${who}提前 ${n} 分钟收车：`,
    more >= 10
      ? `约 ${about(r.left)} 人赶不上，比现在的约 ${about(r.base)} 人多约 ${lessOf(r.left, r.base)} 人。`
      : `${leftText(r.left)}，和现在差不多。`,
    lines.length && last.length
      ? `${last
          .slice(0, 4)
          .map(
            (x) =>
              `${st(placeText(x.station))}${lineText(x.line)}${c.model.wayText(s.service, x.line, x.dir)}的末班从 ${hm(x.was)} 提到 ${hm(x.now)}`,
          )
          .join('，')}。`
      : '',
    more >= 100 && r.areas.length
      ? `多出来的人主要回${r.areas
          .slice(0, 3)
          .map(([d]) => placeText(P.stations[d].n))
          .join('、')}。`
      : '',
    `算法是照时刻表把各站最后那几班车去掉，${lines.length ? '别的线不变' : '散场后的加密也只加在还开的车中间'}。${STAY}`,
  ].join('')
}

// ── 不提前散 ──
/** 「如果对方不同意提前散」：照原定时刻还能怎么办，差多少拿去谈 */
export async function stayText(c: Ctx): Promise<string> {
  const s = bareOf(c.event),
    m = readyOf(s)?.moves ?? (await c.run<Moves>({ kind: 'moves', scenario: s, n: SOON }, 'agent-moves')),
    head = `不提前散，就照原定 ${hm(s.end)} 散：不做安排约 ${about(m.base)} 人赶不上。`
  if (m.base < FEW) return `${head}人不多，散在很多方向，帮他们约车就行，不提前散也没关系。${STAY}`
  const early = m.rows.find((x) => x.id === 'early'),
    bus = m.rows.find((x) => x.id === 'bus'),
    line = m.rows.find((x) => x.id === 'line') && m.line,
    way = line && c.model.extendName({ ...s, ...line.set }, line.name),
    both = line && (await leftOf(c, { ...s, buses: bus ? fleet(c) : 0, ...line.set })),
    worst = bus ? bus.left : m.base,
    best = bus ? m.own : (early?.left ?? m.base)
  return [
    head,
    bus ? `自己还能定的是派车：派 ${fleet(c)} 辆接驳车，剩约 ${about(bus.left)} 人。` : '',
    early && worst - best >= 50
      ? `能早 ${EARLY} 分钟散${bus ? '再派车' : ''}，是剩约 ${about(best)} 人，差约 ${lessOf(worst, best)} 人，拿这个差数去谈。`
      : '',
    line && both != null
      ? `还谈不下来，就去求地铁：${way}延时 ${line.minutes} 分钟${bus ? `，加上这 ${fleet(c)} 辆车` : ''}，剩约 ${about(both)} 人，要多开 ${line.trains} 列车。`
      : '',
    `要照原定时刻配齐，就说「不能提前散，配一套方案」。${STAY}`,
  ].join('')
}

// ── 车为什么开到那儿 ──
/** place 是问到的那一站；没说哪一站的，说送得最多的一处 */
export async function whyStopText(c: Ctx, place: string): Promise<string> {
  const own = c.event.buses > 0,
    s: Scenario = own ? c.event : { ...c.event, buses: fleet(c) },
    v = await solve(c, s),
    P = c.model.packs.networks[s.service].stations
  if (!v.shuttle?.stops.length)
    return `${setting(c)}，派 ${s.buses} 辆接驳车也没有哪个方向凑得满，没有开往哪里。${STAY}`
  const stops = v.shuttle.stops,
    named = place && stops.find((x) => bareText(P[x.stop].n) === place),
    x = named || stops[0],
    name = placeText(bareText(P[x.stop].n)),
    r = runsheet(c.model, await solve(c, bareOf(s)), v),
    wave = r.waves.filter((w) => bareText(w.stop) === bareText(P[x.stop].n)).sort((a, b) => b.riders - a.riders)[0],
    off = place && !named ? skipSay(c, s, place) : ''
  return [
    own ? '' : `现在的方案里还没有接驳车，先按派 ${s.buses} 辆试算。`,
    '接驳车不送到家门口，只送到末班车还没走的站，下车接着坐地铁，一辆车才来得及多跑几趟。',
    `去处是把全城的站逐个试过，挑送得走人最多的${stops.length > 1 ? `这 ${stops.length} 处` : '一处'}。`,
    off || '',
    `开往${name}：单程约 ${Math.round(x.driveMin)} 分钟，${x.runs} 班送约 ${about(x.riders)} 人。`,
    wave?.next.length
      ? `下车以后，${onwardText(wave)
          .slice(0, 2)
          .map((k) => k.replace(/。.*$/, ''))
          .join('；')}。`
      : '',
    `单程时间${c.rest ? '按距离估，另外用高德的时间复核' : '按距离估'}。${STAY}`,
  ].join('')
}
/** 问的那一站不在去处里 */
function skipSay(c: Ctx, s: Scenario, place: string): string {
  const near = c.model.gates(s).some((a) => bareText(a.station) === place)
  return near
    ? `${st(placeText(place))}就在场馆边上，走路能到，不用派车。`
    : `没有开往${placeText(place)}：照现在的假设，车开到那里送得走的人没有别处多。`
}

// ── 为什么不多派几辆 ──
/** 再加 10 辆、20 辆各剩多少。人越剩越散，一趟车越来越难坐满 */
export async function moreCarsText(c: Ctx): Promise<string> {
  const s = c.event,
    left: number[] = []
  for (const n of [0, 10, 20]) left.push(await leftOf(c, { ...s, buses: s.buses + n }))
  const [now, a, b] = left,
    lead = s.buses ? `现在派 ${s.buses} 辆，${leftText(now)}。` : `现在没派车，${leftText(now)}。`
  if (now < 50) return `${lead}用不着再加车。${STAY}`
  const less = (x: number, y: number) => (gap(y, x) < 10 ? '几乎没再少' : `少约 ${lessOf(x, y)} 人`)
  return [
    lead,
    `加到 ${s.buses + 10} 辆，${less(now, a)}；加到 ${s.buses + 20} 辆，再${less(a, b).replace(/^几乎没再少/, '加也几乎不少')}。`,
    s.buses && a - b < now - a ? '赶不上的人散在各个方向，越往后越难凑满一车。' : '',
    now - a >= 100 ? `要加就说「派 ${s.buses + 10} 辆接驳车」。` : '10 辆车送不到 100 人，划不来。',
    STAY,
  ].join('')
}

// ── 认话 ──
// LINE、SPAN 在 local.ts 里，和这里互相引用，用到时才拼
const METRO = () => `(?:${LINE}|地铁(?:公司|那边|方面)?|末班车?|末班)`,
  /** 「8 号线提前半小时收车」「末班要早收 20 分钟」 */
  CLOSE = () =>
    new RegExp(
      `${METRO()}[^，。]{0,12}?(?:提前|提早|早)(?:了|个|一?点|一?些)?(?:${SPAN})?[^，。]{0,3}?(?:收车|收班|停运|停开|收了?|停|下班)|(?:末班车?|${LINE})[^，。]{0,4}(?:提前|提早)(?:了)?(?:${SPAN})(?![^，。]*(?:散|走|出|到|离|结束))`,
    ),
  /** 「8 号线 22:30 就收车」 */
  CLOSE_AT = () =>
    new RegExp(`(?:${LINE})[^，。\\d]{0,6}(\\d{1,2}):(\\d{2})(?:就|便|才|准时)*(?:要|得)?(?:收车|收班|停运|停开|没车)`),
  /** 问的是平时几点收，或者说的是加密、安检、返场 */
  NOT_CLOSE = /加密|多久|几点|最早|哪条|什么时候|安检|闸机|演出|返场|开场|别|不要|晚收/,
  UNHEARD =
    /(?:没人|没有人|没什么人|很少人|不少人|大家|观众|他们|都|也|要是|如果|万一)*(?:没人|没有人|没什么人|很少人|都?不|没)(?:愿意|肯|会|有)?(?:听|看|理|管|信)(?:到|见|得到|不到|清|懂|进|从|话)?[^，。]{0,3}(?:广播|大屏|短信|指挥|引导|喊话|通知)|(?:广播|大屏|短信|引导|喊话)[^，。]{0,4}(?:没人|没有人|没什么人|都?不|没)(?:愿意|肯|会|有人)?(?:听|看|理|管|信)|听不[见到清][^，。]{0,3}(?:广播|引导|喊话)/,
  LET_MORE =
    /(?:站口|进站口?|地铁口|车站|闸机口?)[^，。]{0,5}多放(?:点|些|一点|一些|几个)*(?:人|观众|乘客)?|多放(?:点|些|一点|一些)*(?:人|观众|乘客)[^，。]{0,3}进站/,
  CAR = '(?:接驳车?|大巴车?|摆渡车?|班车|车)',
  WHY = '(?:为什么|为啥|为何|干嘛|干吗|凭什么|怎么)',
  WHY_STOP = new RegExp(
    `${WHY}[^，。]{0,6}${CAR}[^，。]{0,5}(?:开|去|停|跑|送)(?:往|到|去|在)?|${CAR}[^，。]{0,3}${WHY}[^，。]{0,6}(?:开|去|停|跑|送)(?:往|到|去|在)?|${WHY}不(?:直接)?(?:把[^，。]{0,4})?送(?:到|回)(?:家|小区)`,
  ),
  WHY_NOT_METRO = new RegExp(
    `${WHY}[^，。]{0,3}不(?:去|直接|先)?(?:求|请|找|叫|让|麻烦|协调)(?:一?下)?(?:地铁|京港|铁路)|(?:地铁|末班)[^，。]{0,3}${WHY}不(?:去|用)?(?:求|请|找|协调|延)`,
  ),
  /** 「如果对方不同意提前散」「提前散场谈不拢」。连着说要配方案的，照平常配 */
  REFUSE =
    /(?:不同意|没同意|不答应|没答应|不肯|不愿意?|不接受|不松口|拒绝|不配合|反对)[^，。]{0,5}(?:提前|早)[^，。]{0,3}(?:散|结束|收)|(?:提前|早)[^，。]{0,4}(?:散场?|结束)[^，。]{0,6}(?:不同意|没同意|不答应|没答应|不肯|不愿意?|不接受|谈不拢|谈不成|没谈成|谈不下来|被拒|不松口|拒绝|不行怎么)/,
  /** 「取消提前散场」「还是照原定时刻散」 */
  KEEP =
    /(?:取消|撤掉?|去掉|不要|别|不用|不|放弃)再?(?:提前|早)(?:\d+分钟?)?(?:散场?|结束)|(?:提前|早)散场?(?:不要|算了|取消)|(?:还是|改回|恢复|照|按|回到)(?:照|按|回|到)?(?:原定|原来|原计划)的?[^，。]{0,4}(?:散|时刻|时间|结束)/,
  MORE_CARS = new RegExp(
    `${WHY}不(?:再)?(?:多派|多加|多安排|多来|派更多|再派|再加)[^，。]{0,5}(?:车|辆|大巴)|${WHY}(?:只|才)(?:派|用|要|安排)(?:了)?(?:这么)?[\\d一两二几点]+(?:辆|台|点)`,
  ),
  /** 已经派了车，只说一句「要是堵车呢」 */
  JAM =
    /^(?:那么?|要是|如果|万一|当晚|路上|半路|车|都|遇上|碰上|赶上|也|被)*堵(?:车|住|在路上|死)*(?:了|呢|怎么办|咋办|会怎样|怎么样|会怎么样|来不及)*$/,
  /** 问延一段能少几人，没说哪条线 */
  HOW_MANY =
    /(?:少|多送|多走|减少?|救|送走?)[^，。]{0,3}(?:多少|几)|有没有用|管不管用|(?:有|管)用[吗么]|值不值|值得[吗么]/

/** 这几句单独认。都不是的返回 null */
export function whatif(c: Ctx, q: string): Call[] | null {
  const ks = q.split(/[，。]/).filter(Boolean),
    has = (re: RegExp) => re.test(q),
    /** 除了问的那一小句，别的照样改设定 */
    others = (re: RegExp) =>
      rest(
        c,
        ks.filter((k) => !re.test(k)),
      )

  const at = CLOSE_AT().exec(q),
    close = CLOSE()
  if ((at || close.test(q)) && !has(NOT_CLOSE)) {
    const re = at ? CLOSE_AT() : close,
      k = ks.find((x) => re.test(x)) ?? q,
      lines = [...new Set([...k.matchAll(new RegExp(LINE, 'g'))].map((x) => lineName(c, x[0], true)))].filter(
        (x): x is string => !!x,
      ),
      span = new RegExp(SPAN).exec(k),
      way = at ? { until: Number(at[1]) * 60 + Number(at[2]) } : { minutes: (span && spanOf(span[0])) || undefined }
    return [...others(re), say((x) => closeText(x, lines, way))]
  }

  // 「只能选一样，早散 10 分钟还是派 20 辆车，如果没人引导呢」：两样各算，再说没人引导时差多少
  const early = /(?:提前|早)[^，。]{0,3}?(\d+)分钟?[^，。]{0,3}(?:散|结束)|(?:提前|早)(?:散场?|结束)(\d+)分/.exec(q),
    cars = /(\d+)(?:辆|台)/.exec(q)
  if (early && cars && has(NO_GUIDE) && has(/还是|或者?|二选一|只能?选|哪个|哪样|哪种/))
    return [say((x) => pickText(x, Number(early[1] ?? early[2]), Number(cars[1])))]

  if (has(UNHEARD) && !has(/我|住|几点|写|怎么写|一条/))
    return [say(guideText), ...(c.event.buses > 0 ? [say((x) => aloneText(x))] : [])]
  if (has(LET_MORE) && !has(/\d/)) {
    const k = ks.find((x) => LET_MORE.test(x)) ?? q
    return [
      say((x) =>
        /都|各|所有|每个/.test(k) && !x.model.gates(x.event).some((g) => k.includes(bareText(g.station)))
          ? gateText(x, 2)
          : openText(x, k, {}),
      ),
    ]
  }
  if (has(WHY_STOP) && !has(/几点|多久|多少|堵/) && !has(new RegExp(LINE))) {
    const m = WHY_STOP.exec(q)!,
      tail = q.slice(m.index + m[0].length).split(/[，。]/)[0],
      P = c.model.packs.networks[c.event.service].stations
    // 长的站名先认，免得「北京西站」认成「西站」
    const place = [...P]
      .map((x) => bareText(x.n))
      .sort((a, b) => b.length - a.length)
      .find((n) => tail.includes(n))
    if (place || /那|这|里|哪|家|小区|几个|几处|站/.test(tail) || !tail)
      return [say((x) => whyStopText(x, place ?? ''))]
  }
  // 「为什么不让地铁多开一会儿」想知道延哪条，照旧去比各条线
  if (has(WHY_NOT_METRO) && !has(new RegExp(LINE)) && !has(/多开|开晚|晚一?点/)) {
    const m = new RegExp(`延[^，。]{0,3}?(${SPAN})`).exec(q)
    return [say((x) => metroText(x, (m && spanOf(m[1])) || 0))]
  }
  if (has(REFUSE) && !has(/配|方案|多少辆|几辆|派|车/)) return [say(stayText)]
  if (has(KEEP) && !has(/[我俺咱]|多少|几|配|方案|派|哪|[吗么]$/)) {
    if (has(/会怎|怎么|咋|呢|如果|要是|的话/)) return [say(stayText)]
    const s = c.event
    return sooner(s)
      ? [{ name: 'apply_measures', args: { end: hm(planned(s)) } }, ...others(KEEP)]
      : [...others(KEEP), say((x) => `现在就是照 ${hm(x.event.end)} 散，没有提前。`)]
  }
  if (has(MORE_CARS)) return [say(moreCarsText)]
  if (c.event.buses > 0 && ks.length === 1 && has(JAM)) return [say((x) => lateRideText(x, {}))]
  // 定了安排以后问「再请地铁延半小时，还能少多少人」：照现在这套往下比各条线，不是要每条线都延
  if (
    hasMoves(c.event) &&
    has(/地铁|末班/) &&
    has(/延(?!误|迟|后)/) &&
    has(HOW_MANY) &&
    !has(new RegExp(LINE)) &&
    !has(/全部|所有|每条|各条|都|全线|一起|到\d/)
  ) {
    const span = new RegExp(SPAN).exec(q)
    return [{ name: 'rank_lines', args: { ...(span && spanOf(span[0]) && { minutes: spanOf(span[0]) }) } }]
  }
  return null
}

/** 早散和派车二选一，又没人引导 */
async function pickText(c: Ctx, sooner: number, buses: number): Promise<string> {
  const s = bareOf(c.event),
    a = await compareText(c, { sooner, buses }),
    v = await solve(c, { ...s, buses }),
    riders = v.shuttle?.stops.reduce((n, x) => n + x.riders, 0) ?? 0,
    alone = await c.run<number | null>({ kind: 'unguided', scenario: { ...s, buses } }, 'agent-unguided')
  if (alone == null) throw new Error('这次推演被新的任务打断了，再问一次。')
  const car = v.totals.strandedAll + riders - alone,
    soon = await leftOf(c, { ...s, end: s.end - sooner })
  return `${a.replace(STAY, '')}散场口没人把人喊到车上的话，${buses} 辆车从送走约 ${about(riders)} 人变成约 ${about(alone)} 人，剩约 ${about(car)} 人${soon < car ? '，更该选提前散场' : ''}。没人引导是按最坏的算：赶不上的人都先去了地铁站，等发现没车再走回上客点。${STAY}`
}
