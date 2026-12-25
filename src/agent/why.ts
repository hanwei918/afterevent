/** 问「为什么」的：某个站为什么排队久、为什么不只派车、为什么是 20 辆、为什么要早散。
 *  数字都现推演，只回答，不改设定 */
import { bareOf, busFee, planned, type Scenario } from '../app/state/scenario.ts'
import { fleet, EARLY } from '../app/analysis/moves.ts'
import { tunedOf } from '../app/analysis/dense.ts'
import { gateRate } from '../app/state/knobs.ts'
import { about, bareText, gap, lessOf, placeText } from '../app/text/text.ts'
import { TUNED } from '../app/analysis/proof.ts'
import type { View } from '../app/state/view.ts'
import { clock as hm } from '../engine/network.ts'
import { say } from './sayings.ts'
import { setting, st, type Ctx } from './tools.ts'
import { SPAN, spanOf, type Call } from './local.ts'

const SEEN = TUNED.rows
const STAY = '这一场的设定没有动。'
/** 「怎么派 20 辆车」是问做法，不算问原因 */
export const REASON = /为什么|为啥|为何|干嘛|干吗|凭什么|怎么会|怎么知道|依据是|怎么不|咋不|咋会|什么原因|啥原因|原因是/
const solve = (c: Ctx, s: Scenario) => c.run<View>({ kind: 'solve', scenario: s }, 'agent-solve')
const leftOf = async (c: Ctx, s: Scenario) => (await solve(c, s)).totals.strandedAll
const yuan = (s: Scenario, n: number) => `约 ${Number(((n * busFee(s)) / 1e4).toFixed(1))} 万元`

/** 站口为什么排得久：来的比放的快。没说哪个站，说排得最长的那一个 */
async function queueText(c: Ctx, q: string): Promise<string> {
  const s = c.event,
    v = await solve(c, s),
    P = c.model.packs.networks[s.service].stations,
    gates = v.gates.map((g) => ({ ...g, name: bareText(P[g.station].n) })),
    said = gates.find((g) => q.includes(g.name)),
    // 问的是千舆定过速度的站，眼前这一场却不从那里进站
    off = !said && SEEN.find((x) => q.includes(x.station)),
    g = said ?? gates.reduce((a, b) => (b.peak > a.peak ? b : a)),
    rate = c.model.access(s).find((a) => a.station === g.station)!.gatePerMin,
    name = placeText(g.name),
    tuned = tunedOf(c.model, s).some((x) => bareText(x) === g.name)
  if (off)
    return `${st(off.station)}在鸟巢附近，眼前这一场在${c.model.venue(s.venue).name}，没人从那里进站。要问那边为什么进得慢，先说「换到鸟巢」。${STAY}`
  if (g.peak < 50) return `${st(name)}口几乎不排队：这一场约 ${about(g.people)} 人从这里进站，来多少放多少。${STAY}`
  const wait = Math.round(g.peak / rate),
    other = gates.reduce((a, b) => (b.peak > a.peak ? b : a))
  return [
    `因为来的比放的快。${setting(c)}，约 ${about(g.people)} 人从${st(name)}进站，多半在散场后半个多小时里走到；站口每分钟只放得进约 ${tuned ? Math.round(rate) : gateRate(rate)} 人。`,
    `${hm(g.peakAt)} 排得最长，站外约 ${about(g.peak)} 人，这时才来的要等约 ${wait} 分钟。`,
    said && other.station !== g.station && other.peak > g.peak && !tuned
      ? `排得更长的是${st(placeText(other.name))}，${hm(other.peakAt)} 约 ${about(other.peak)} 人。`
      : '',
    tuned
      ? `放得慢不是猜的：高德千舆那晚数到四个站口的占比，${SEEN.map((x) => `${x.station} ${x.seen}%`).join('、')}。照一般车站的速度算对不上，把${name}放慢以后，推演是 ${SEEN.map((x) => `${x.ours}%`).join('、')}。拿它定过速度，就不能再当证明。`
      : '放多快没有公开的数，是假设。',
    `想看站口放开会怎样，问「${st(name)}放到每分钟 ${gateRate(rate) * 2} 人会怎样」。${STAY}`,
  ].join('')
}

/** 为什么不只派车、为什么是这么多辆：只派车剩多少，和早散再派车比 */
async function carsText(c: Ctx, n: number): Promise<string> {
  const s = bareOf(c.event),
    base = await leftOf(c, s),
    [only, more, both] = [
      await leftOf(c, { ...s, buses: n }),
      await leftOf(c, { ...s, buses: n + 10 }),
      await leftOf(c, { ...s, buses: fleet(c), end: s.end - EARLY }),
    ]
  if (base < 100) return `不做安排也只有约 ${about(base)} 人赶不上，散在很多方向，帮他们约车就行，不用派接驳车。${STAY}`
  return [
    `照原定 ${hm(planned(s))} 散、只派 ${n} 辆，赶不上的从约 ${about(base)} 人降到约 ${about(only)} 人，包车${yuan(s, n)}。`,
    n === fleet(c) && more < only - 9
      ? `再加 10 辆，只再少约 ${lessOf(only, more)} 人；人越剩越散，后面的车坐不满。`
      : '',
    both < only - 9
      ? `早 ${EARLY} 分钟散、派 ${fleet(c)} 辆，能降到约 ${about(both)} 人，包车${yuan(s, fleet(c))}${n > fleet(c) ? '，车更少，人也更少' : ''}。散得早，更多人自己就坐得上末班，剩下的才用车送。`
      : `早 ${EARLY} 分钟散再派 ${fleet(c)} 辆，剩约 ${about(both)} 人。`,
    `${fleet(c)} 辆是比方案时先取的整数；要按目标配车，说「配一套方案」。要试一试，说「派 ${n} 辆接驳车」。${STAY}`,
  ].join('')
}

/** 为什么要早散 */
async function earlyText(c: Ctx, n: number): Promise<string> {
  const s = bareOf(c.event),
    v = await solve(c, s),
    [a, b] = [v.totals.strandedAll, await leftOf(c, { ...s, end: s.end - n })]
  return [
    `末班车几点开是定死的，早 ${n} 分钟散，每个人都多出 ${n} 分钟去赶。`,
    `${hm(s.end)} 散约 ${about(a)} 人赶不上，${hm(s.end - n)} 散约 ${about(b)} 人${gap(b, a) >= 10 ? `，少约 ${lessOf(a, b)} 人` : ''}，不花包车钱。`,
    gap(b, a) >= 10 ? '代价是演出要按时收，返场不能拖。' : '这一场早散帮不上多少，可以不提。',
    `要照早散的看，说「早 ${n} 分钟散」。${STAY}`,
  ].join('')
}

export function reasons(q: string): Call[] | null {
  if (!REASON.test(q)) return null
  const has = (re: RegExp) => re.test(q),
    n = /(\d+)(?:辆|台)/.exec(q)
  if (
    has(
      /进得?[^，。]{0,3}慢|放行|放得慢|排队|排得|排那么|排这么|队伍|要排|挤|堵在站|进站[^，。]{0,3}慢|等[^，。]{0,3}久/,
    ) &&
    !has(/车|安检|几点|住|我/)
  )
    return [say((c) => queueText(c, q))]
  if (
    has(/辆|台|接驳|大巴|派车|车/) &&
    has(
      /只派|光派|全派|直接派|单派|不(?:能|直接|多|再|干脆|就)*(?:派|用车|加)|是[^，。]{0,3}\d+(?:辆|台)|(?:要|得|建议|推荐)?派[^，。]{0,3}\d+(?:辆|台)/,
    ) &&
    !has(/往|到|去|送|开|堵|高德|千舆|引导|末班车|地铁/)
  )
    return n || has(/只派车|光派车|全派车|只用车/)
      ? [say((c) => carsText(c, n ? Math.min(300, Number(n[1])) : fleet(c)))]
      : null
  if (
    has(/(?:要|得|非要|建议|推荐|必须)?(?:早|提前)[^，。]{0,8}(?:散|结束|收)/) &&
    !has(/不同意|不肯|不能|不愿|车|几点|地铁|末班/)
  ) {
    const m = new RegExp(`(?:早|提前)[^，。]{0,3}?(${SPAN})`).exec(q),
      k = m && spanOf(m[1])
    return [say((c) => earlyText(c, k || EARLY))]
  }
  return null
}

const SETS = ['simulate_event', 'apply_measures']
/** 问的是为什么，听出来却只有「照这个改」：不改，先说明白 */
export function onlyAsk(q: string, calls: Call[] | null): Call[] | null {
  if (!calls?.length || !REASON.test(q) || !calls.every((x) => SETS.includes(x.name) && Object.keys(x.args).length > 0))
    return calls
  return [
    say(
      () =>
        '这一句的原因我答不上来，没有改动这一场。可以问「为什么这么多人赶不上」「为什么奥林匹克公园站排队这么久」「为什么不只派车」；要试一试，直接说做法，例如「派 50 辆接驳车」。',
    ),
  ]
}

/** 句子里说了多少人，答的却是另一个数：第一句就说没用上，不让人拿错 */
export function unsaid(q: string, calls: Call[] | null): Call[] | null {
  if (!calls?.length || calls[0].name !== 'say' || calls.some((x) => x.args.attendance != null)) return calls
  const said = [...q.matchAll(/(\d+(?:\.\d+)?) ?(万|千)? ?(?=人|观众)/g)]
    .map((x) => ({ text: x[0].trim(), n: Math.round(Number(x[1]) * (x[2] === '万' ? 1e4 : x[2] === '千' ? 1e3 : 1)) }))
    .filter((x) => x.n >= 3000)
  if (!said.length || typeof calls[0].args.text !== 'function') return calls
  const [first, ...more] = calls,
    text = first.args.text as (c: Ctx) => string | Promise<string>
  return [
    say(async (c) => {
      const out = await text(c),
        lost = said.filter(
          (x) =>
            x.n !== c.event.attendance &&
            ![x.n.toLocaleString('zh-CN'), `${x.n / 1e4} 万`, `${x.n / 1e4}万`, x.text].some((y) => out.includes(y)),
        )
      return lost.length && /\d/.test(out)
        ? `「${lost[0].text}人」没用上，下面按 ${c.event.attendance.toLocaleString('zh-CN')} 人算。要换人数，就说「改成 ${lost[0].text}人」。${out}`
        : out
    }),
    ...more,
  ]
}
