/** 问答：有大模型就让它自己挑工具（推演引擎 + 高德 MCP），没有就用本地指令理解 */
import { clock as hm } from '../engine/network.ts'
import {
  ArgError,
  callTool,
  EVENT,
  compareText,
  factText,
  headed,
  measures,
  newMemo,
  setting,
  spaced,
  stillText,
  TOOLS,
  type Ctx,
  type ToolResult,
} from './tools.ts'
import { Unknown } from './places.ts'
import { isUndo, understand } from './local.ts'
import { changedText, rainText } from './sayings.ts'
import { about } from '../app/text/text.ts'
import { CASES } from '../app/analysis/cases.ts'
import type { Venue } from '../app/state/scenario.ts'
import type { View } from '../app/state/view.ts'
import type { Scenario } from '../app/state/scenario.ts'
import { AUTO_NOTE } from '../app/state/spot.ts'
import { goodBase, type LlmConfig } from '../amap/config.ts'
import { mask, timed } from '../amap/rest.ts'

export interface Step {
  who: string
  what: string
  args: unknown
}
export interface Answer {
  text: string
  steps: Step[]
  by: 'local' | 'llm'
  /** 接了大模型却没用上：原因。这一句已经改由内置的指令理解回答 */ fell?: string
  station?: number
  /** 地名没认出来时，几个能直接点的问法，点了就照原样再问一次 */
  picks?: string[]
}
export interface Turn {
  role: 'user' | 'assistant'
  text: string
}

/** 大模型一次最多等这么久；专用链接带来的那几个都很快，等久了就是不通 */
const PATIENCE = 60000,
  BRISK = 25000
/** 暂时不去问的模型，和到什么时候为止：额度用完、Key 不对的，这一页开着就不再试；没连上的过两分钟再试 */
const resting = new Map<string, { till: number; why: string }>()
export const wakeModels = () => resting.clear()
/** 没听懂时给几句能直接用的 */
export const TRY = [
  '首钢园 1 万人 22:00 散场',
  '返场多唱两首歌',
  '我住通州梨园，最晚几点走',
  '派 20 辆接驳车',
  '哪条线最该延时',
  '出一份协调会单',
]
const LOST = `这个我算不了。我能算最晚几点走、派几辆车、晚散多多少人，可以这样说：${TRY.map((x) => `「${x}」`).join('')}。`

async function runTool(c: Ctx, name: string, args: unknown): Promise<ToolResult> {
  c.log?.('推演引擎', name, args)
  return callTool(c, name, args)
}
const titleOf = (n: string) => TOOLS.find((t) => t.name === n)?.title ?? n
/** 程序自己出的错是英文的一长串，不给用户看 */
const say = (e: unknown) => {
  const t = e instanceof Error ? e.message : String(e)
  return /^Cannot (?:read|set|convert)|is not (?:a function|iterable|defined)|undefined|null/.test(t)
    ? '这一次没算成，再问一次'
    : t
}
/** 问答里说给人听：参数错了，不把程序里的参数名丢给用户 */
const plainly = (e: unknown) => (e instanceof ArgError && e.plain) || say(e)

export async function answer(
  c: Ctx,
  text: string,
  history: Turn[],
  llm?: LlmConfig,
  onStep?: (s: Step[]) => void,
): Promise<Answer> {
  const steps: Step[] = []
  const ctx: Ctx = {
    ...c,
    log: (who, what, args) => {
      steps.push({ who, what, args })
      onStep?.([...steps])
    },
  }
  const memo = (ctx.memo = c.memo ??= newMemo()),
    before = c.event,
    undo = isUndo(text)
  try {
    if (undo) return await stepBack(ctx, steps)
    if (!llm?.baseUrl || !llm.key || !llm.model) return await byRules(ctx, text, steps)
    const seen = ctx.seen
    try {
      return await withModel(ctx, text, history, llm, steps)
    } catch (e) {
      // 大模型没接上：它做到一半的改动不算，整句交给内置的指令理解重答
      ctx.event = { ...before, rev: ctx.event.rev }
      ctx.seen = seen
      steps.length = 0
      onStep?.([])
      return { ...(await byRules(ctx, text, steps)), fell: say(e) }
    }
  } finally {
    // 工具会改 ctx.event，要写回外面那份；中途出错，前面改好的也算数
    c.event = ctx.event
    c.seen = ctx.seen
    if (!undo && !alike(ctx.event, before)) memo.past.push(before)
    memo.left = ctx.event
  }
}
/** 行车时间更新只改 rev，不算改了设定 */
const alike = (a: Scenario, b: Scenario) => JSON.stringify({ ...a, rev: 0 }) === JSON.stringify({ ...b, rev: 0 })

/** 撤销：退回上一次改设定之前 */
async function stepBack(c: Ctx, steps: Step[]): Promise<Answer> {
  // 上一次回答以后又自己动过设定的，先退掉那一步
  const m = c.memo!,
    own = !!m.left && !alike(m.left, c.event),
    was = own ? m.left : m.past.pop()
  if (!was)
    return {
      text: '没有可以撤销的：这次问答里还没改过设定。要清掉对策，说「清空对策」；要全部重来，说「回到最开始」。',
      steps,
      by: 'local',
    }
  c.event = { ...was, rev: c.event.rev }
  return { text: `已退回上一步。${(await runTool(c, 'simulate_event', {})).text}`, steps, by: 'local' }
}

/** 没认出来的地名换成像的那个，照刚才那一问再问一次 */
const AGAIN: Record<string, (x: string) => string> = {
  drive_time: (x) => `开车去${x}要多久`,
  after_last_train: (x) => `末班过了，去${x}怎么回`,
  check_with_amap: (x) => `核对去${x}的末班`,
  announcement: (x) => `给${x}写一条广播`,
}
/** 场馆没认出来：把原话里的那个名字换掉，人数和时刻都留着 */
const swapIn = (text: string, was: string, now: string) => {
  const re = new RegExp([...was].map((x) => x.replace(/\W/g, '\\$&')).join('\\s*'))
  return was && re.test(text) ? text.replace(re, now) : `换到${now}`
}
async function byRules(c: Ctx, text: string, steps: Step[]): Promise<Answer> {
  const calls = understand(c, text),
    before = setting(c),
    was = c.event
  if (!calls) return { text: LOST, steps, by: 'local' }
  const m = c.memo,
    tools = calls.filter((x) => x.name !== 'say'),
    spot = [...calls].reverse().find((x) => x.args.place)
  if (m && spot) m.place = spot.args.place
  if (m && tools.length) {
    m.calls = tools
    for (const l of tools
      .flatMap((x) => [
        x.args.line,
        ...Object.entries(x.args.extend ?? {})
          .filter(([, n]) => (n as number) > 0)
          .map(([k]) => k),
      ])
      .filter(Boolean))
      m.lines = [...m.lines.filter((y) => y !== l), l]
  }
  const out: string[] = [],
    picks: string[] = [],
    real = tools.length
  let station: number | undefined,
    note = '',
    good = 0,
    unsure = false,
    bad: unknown
  for (const x of calls) {
    try {
      if (x.name === 'say') {
        const live = typeof x.args.text === 'function',
          t = live ? await x.args.text(c) : x.args.text,
          v = c.model.venue(c.event.venue)
        if (t) x.first ? out.unshift(spaced(t)) : out.push(spaced(t))
        // 现算出来的也是推演结果，自动估的场馆一样要写明
        if (live && t && v.auto && !note) note = `${v.name}的${AUTO_NOTE}。`
        continue
      }
      const r = await runTool(c, x.name, x.args)
      good++
      // 几个工具都带「自动估的」那一句时，只在最后说一次，留最详细的
      if ((r.note ?? '').length > note.length) note = r.note!
      if (!x.quiet) out.push(r.note ? r.text.replace(`\n${r.note}`, '') : r.text)
      station = r.station ?? station
    } catch (e) {
      // 地名没认出来不算出错：说清楚，再给几个像的。场馆没认出来，后面几问也没法答
      if (e instanceof Unknown) {
        unsure = true
        out.push(e.message)
        picks.push(
          ...e.picks.map(
            e.hall
              ? (n) => swapIn(text, String(x.args.venue ?? ''), n)
              : (AGAIN[x.name] ?? ((n) => (x.args.songs ? `我住${n}，还能听几首返场` : `去${n}最晚几点走`))),
          ),
        )
        if (e.hall) break
        continue
      }
      bad ??= e
      // 一句话里问了几件事，哪件没成就说哪件，别的照常答
      out.push(real > 1 && x.name !== 'say' ? `「${titleOf(x.name)}」没做成：${plainly(e)}` : plainly(e))
    }
  }
  if (!good && (bad || unsure)) {
    if (setting(c) !== before) out.push(`散场设定已经改好：${setting(c)}。`)
    else if (!unsure && !calls.some((x) => x.name === 'say')) throw new Error(plainly(bad))
  }
  // 问「要多少辆车」的，只试算给他看；说了派，才真的派
  const only =
    calls.length === 1 &&
    calls[0].name === 'recommend' &&
    Object.keys(calls[0].args).every((k) => /^(allow|max)_/.test(k))
  if (
    only &&
    good &&
    /(?:多少|几)[^，。]{0,2}(?:辆|台)/.test(text) &&
    !/怎么办|方案|安排/.test(text) &&
    c.event.buses > 0
  ) {
    const n = c.event.buses,
      left = /降到约 [\d,]+ 人/.exec(out.join(''))?.[0]
    c.event = { ...was, rev: c.event.rev }
    out.unshift(
      `约 ${n} 辆${left ? `，赶不上的${left}` : ''}。这是试算，现在的安排没有动。要照它排，说「派 ${n} 辆接驳车」。`,
    )
  }
  // 真改了设定的，第一句写清改了什么；后面就不能再说「设定没有动」
  const lead = spaced(changedText(c, was, calls.find((x) => x.from != null)?.from)),
    told = lead ? out.map((x) => x.replace(/(?:这里只是比较，)?这一场的设定没有动/g, '这里只是试算，对策没有动')) : out
  // 问够不够、问怎么办的，第一行先给结论，改了什么排在后面
  const say = told.join('\n\n'),
    cut = lead && calls.some((x) => x.first || (x.name === 'recommend' && !x.quiet)) ? say.indexOf('\n') : -1
  // 散场时刻是前面哪一句改掉的：答数的时候说一声，免得拿它和首屏原来的数比
  const at = (t: number) => `${hm(t)} 散`,
    from = c.memo?.past.find((x) => x.venue === was.venue)?.end,
    late =
      !lead &&
      good > 0 &&
      c.event.end === was.end &&
      from != null &&
      from !== was.end &&
      !say.slice(0, 50).includes(at(was.end))
        ? `现在按 ${at(was.end)}算，原定 ${hm(from)}；要改回，说「${at(from)}场」。`
        : '',
    said = late ? say.replace(/。/, `。${late}`) : say
  return {
    text: `${cut > 0 ? `${say.slice(0, cut)}\n${lead}${say.slice(cut).replace(/^\n+/, '\n')}` : lead + said}${note && `\n${note}`}`,
    steps,
    by: 'local',
    station,
    ...(picks.length && { picks: [...new Set(picks)].slice(0, 4) }),
  }
}

const SYSTEM = `你是「胡不归」的调度助手，帮场馆和主办方安排演出、球赛散场。
- 涉及末班、人数、对策的数字，一律照工具给的写，不要自己估，也不要自己加减。工具给的人数是仿真估算，说的时候用「约」。
- 场馆推演用 simulate_event、last_exit、rank_lines、apply_measures、recommend 等工具；停车场、行车时间、天气、夜班公交先用 find_pickup、drive_time、weather、after_last_train，不够再用 maps_ 开头的高德工具。
- 高德 MCP 里的公交工具不带末班，末班问题用 last_exit 和 check_with_amap 回答。别对用户说「高德不给末班」：我们的末班就是拿高德公交路径规划、公交线路查询核对的。
- 用户说小区或地址时，直接交给 last_exit，它会自己找最近的地铁站。问还能听几首返场，last_exit 里写 songs。
- 场馆、日期、散场时刻、人数、封站这些设定变了，先用 simulate_event 改，别的工具都沿用；用户说了日期就写进 date，节假日还要写 day。
- 不能提前散、没钱包车、预算多少，直接写进 recommend 的 allow_early、allow_buses、max_buses（每辆车按 1,800 元）。工具一次配好的方案直接用，不要重复试算；回答说的必须是最后生效的那一套，别拿试算过的几套混着说。
- 北京哪儿都能当场馆：venue 写地名、「某某站附近」或高德坐标。工具说车站和路程是自动估的，要照样告诉用户。逐站核对过的那几个场馆，不要说成自动估的。工具认不出、或者在外地的，直说算不了，不要拿别的场馆代替。
- 问怎么办、要方案的，用 recommend 配好直接给，不要反问选哪种。用户没说最多剩多少人，就不要填 max_stranded 和 max_share。比较提前散场、派车、延时哪个管用，用 compare_ways，不要一样样改设定去试。
- 只问接驳车开到哪、几点发，而现在一辆也没派的，先说还没派，再问要不要配，不要自己配好。有多少人赶不上照实说，不要劝人「不着急」「很从容」。
- 公布过的跨年延时和加车只有五棵松、国家图书馆两站，已经算在里面；别的场馆附近没有公布，照实说。时刻表按工作日还是周末，照工具写的说，不要说「节假日时刻表」。
- 问 Key、问你是谁、闲聊，直接答一句，不调工具。没说要去哪里，就不要查夜班公交，也不要给导航链接。
- 没说哪一天，date 和 day 都不要填，不要拿今天的日期代替。没说场馆、人数、散场时刻的，也不用重写一遍。
- 问某个时刻还有多少人没走、在排队，用 people_at，那不是散场时刻。内场、看台先后放行，分批、错峰离场，用 staggered_exit，那不是整场推迟。下雨、下雪用 rain。
- 问同一场办在哪里能散得更晚，用 latest_end，比几处就把地名写进 places。工具说了坐不下、按坐满算的，要照样说。
- 返场一首歌按 5 分钟算，回答里要说明。问最多能加演多久、最晚几点必须散，用 recommend，allow_metro 和 allow_buses 都写 false。
- 工具结果里的〔链接1〕〔链接2〕是高德链接的编号，网页会换成真链接。要给用户看哪条，就写哪个编号，每个单独占一行，前面写清楚是看什么的；不要自己写网址，每条只给一次。
- 问「怎么算的」「凭什么说」「为什么是这么多人」，讲方法，不要把人数再念一遍：坐地铁的人逐分钟走路、排队、进站，去赶逐班时刻表上的末班，数出上不了车的人；多少人出来就没车、多少人被排队耽误；没有当晚的进站数可以核对，换 48 组假设重算过；每项假设在「依据」页。
- 说「原来多少人」，只能用原定时刻不做安排的那个数，别用中间某一步的数。
- 不要自己下「都赶得上」「来得及」的结论：有末班不等于上得去，很多人是被排队耽误的。
- 散场时刻是前面几句改过的，回答时先说现在按几点散算。
- 工具报错时，把原因照实告诉用户，不要编一个数字补上。
- 回答用中文，用户说英文就用英文；不要写工具名；先说结论，两三句话说完；给出能照着做的时刻、线路和车辆数。说「赶不上」，不说「回不去」。不要用表格和标题。`

/** 改场次的参数每个工具都认，全写上一次要多发一万多字。给大模型只在 simulate_event 里写一遍，别的工具沿用 */
const SPECS = TOOLS.map(({ name, description, schema }) => ({
  type: 'function',
  function: {
    name,
    description,
    parameters:
      name === 'simulate_event'
        ? schema
        : {
            ...schema,
            properties: Object.fromEntries(Object.entries(schema.properties).filter(([k]) => !(k in EVENT))),
          },
  },
}))
/** 只给大模型用的三样：它分不清「22:15 还有多少人」和「22:15 散场」，单独给个入口。都只回答，不改设定 */
const ASIDE: Record<string, { spec: object; run: (c: Ctx, a: any) => Promise<string> }> = {
  people_at: {
    spec: {
      description: '散场以后到某个时刻，多少人走出了场馆、多少人还没出来、多少人在车站排队。不改散场时刻',
      parameters: {
        type: 'object',
        properties: { time: { type: 'string', description: '要看的时刻，例如 22:15' } },
        required: ['time'],
      },
    },
    run: async (c, a) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(a.time ?? '').trim())
      if (!m) throw new Error('time 写成 22:15 这样')
      const t = +m[1] * 60 + +m[2] + (+m[1] < 12 ? 1440 : 0)
      return `${t < c.event.end ? `${hm(t)} 还没散场，这一场 ${hm(c.event.end)} 散。` : await stillText(c, t - c.event.end)}各站排队：${await factText(c, 'queue')}`
    },
  },
  staggered_exit: {
    spec: {
      description: '内场或某层看台晚几分钟放行、分批离场、错峰离场：把场馆走空的时间拉长，看赶不上的人变多还是变少',
      parameters: {
        type: 'object',
        properties: { minutes: { type: 'number', description: '走空的时间多拉长几分钟', minimum: 1, maximum: 90 } },
        required: ['minutes'],
      },
    },
    run: (c, a) => factText(c, 'clear', undefined, Math.min(90, Math.max(1, Number(a.minutes) || 10))),
  },
  compare_ways: {
    spec: {
      description: '提前散场、派接驳车、地铁延时，几样单独用各剩多少人，哪样更管用。至少写两样。不改设定',
      parameters: {
        type: 'object',
        properties: {
          sooner: { type: 'number', description: '提前几分钟散，没说写 15', minimum: 1, maximum: 60 },
          buses: { type: 'number', description: '派几辆接驳车，没说写 20', minimum: 1, maximum: 300 },
          minutes: { type: 'number', description: '地铁延时几分钟，没说写 30', minimum: 1, maximum: 120 },
        },
      },
    },
    run: (c, a) => {
      const n = (x: unknown) => (Number(x) > 0 ? Number(x) : undefined),
        way = { sooner: n(a.sooner), buses: n(a.buses), minutes: n(a.minutes) }
      if (Object.values(way).filter(Boolean).length < 2) throw new Error('sooner、buses、minutes 至少写两样')
      return compareText(c, way)
    },
  },
  rain: {
    spec: {
      description: '下雨、下雪时走得慢，晴天和雨天各有多少人赶不上。问会不会下雨才用 weather',
      parameters: { type: 'object', properties: {} },
    },
    run: (c) => rainText(c),
  },
}
const ASIDES = Object.entries(ASIDE).map(([name, x]) => ({ type: 'function', function: { name, ...x.spec } }))

/** 配方案会给几档，只有一档生效。哪一档生效了写在最前面，别的标明是备选，免得拿没生效的当答案 */
export function chosen(text: string, now: string): string {
  const did = /；(早 .+?|.+?)，能降到/.exec(text.split('\n')[0])?.[1]
  return `【已经生效的只有这一套，回答以它为准】${now}\n${text
    .split('\n')
    .map((l) =>
      /^[^，。：]{2,20}(?:，[^，。：]{2,12})?：.*，剩约 [\d,]+ 人/.test(l) && !(did && l.includes(`${did}，剩约`))
        ? `【备选，没有生效】${l}`
        : l,
    )
    .join('\n')}`
}

/** 内置问答对这一句的现成答法。它的数和事实都核过，给大模型当底稿；要改设定、要查东西的不算 */
async function draftOf(c: Ctx, text: string): Promise<string> {
  try {
    const calls = understand({ ...c, event: { ...c.event } }, text)
    if (!calls?.length || calls.some((x) => x.name !== 'say')) return ''
    const own: Ctx = { ...c, event: { ...c.event }, log: undefined },
      out: string[] = []
    for (const x of calls)
      out.push(typeof x.args.text === 'function' ? await x.args.text(own) : String(x.args.text ?? ''))
    const t = out.filter(Boolean).join('\n')
    return /没认出|没找到|算不了|不知道|听得懂中文/.test(t) ? '' : t
  } catch {
    return ''
  }
}
/** 有的模型会把调工具的格式当成话写出来 */
const LEAK = /<\/?(?:invoke|tool_call|function_call|parameter)|<｜|"tool_calls"\s*:/i
/** 用户说没说过剩多少人才算行 */
const AIMED =
  /(以内|以下|不超过|不多于|少于|低于|最多|至多|控制在|降到|压到|减到|只剩|剩下)[^，。]{0,8}[\d一二两三四五六七八九十百千万%]|[\d%成万千百人][^，。]{0,3}(以内|以下)/

/** 用户说过日子、说过是周几没有 */
const DATED =
    /\d+\s*月|\d+\s*日|\d+\s*号(?!线)|今[天晚]|明[天晚]|后天|昨|周[一二三四五六日末天]|星期|礼拜|跨年|元旦|假|节|除夕|圣诞|today|tonight|tomorrow|eve\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tues|wednes|thurs|fri|satur|sun)[a-z]*\b/i,
  WHICH = /周[一二三四五六日末天]|星期|礼拜|工作日|平日|平时|上班|假|节|weekend|weekday/i,
  /** 只要单子、只问车的，没让它配方案 */
  ONLY_LOOK = /会单|单子|几点发|发车|开到?(?:哪|什么)|往哪/,
  PLANS = /配|推荐|方案|怎么|咋|安排|办法|建议|预算|派|要多少|几辆|多少辆|\d\s*辆|延|plan|suggest/i
/** 大模型填的参数，用户没说过的去掉；说了哪一场、没说几点和人数的，照公布的那场填 */
export function trimmed(name: string, a: any, said: string, halls: Venue[]): any {
  const x = { ...a }
  if (!DATED.test(said)) delete x.date
  if (!WHICH.test(said)) delete x.day
  if (!/外地|本地|外省|酒店|宾馆|游客|旅客|visitor|local|hotel|tourist/i.test(said)) delete x.visitor_share
  if (!/地铁.*(?:成|%|％|比例|占|一半)|(?:成|%|％|比例|占|一半).*地铁|(?:metro|subway|share|percent)/i.test(said))
    delete x.metro_share
  // 用户没给目标，它会自己编一个松的，把没达标说成达标
  if (name === 'recommend' && !AIMED.test(said)) {
    delete x.max_stranded
    delete x.max_share
  }
  const at = x.venue && halls.find((v) => [v.id, v.name, v.full, ...(v.alias ?? [])].includes(x.venue)),
    k = at && CASES.find((y) => y.date === x.date && y.set.venue === at.id)
  if (k && x.end == null && x.attendance == null) {
    x.end = hm(k.set.end!)
    x.attendance = k.set.attendance
  }
  return x
}

/** 链接不经大模型的手：长网址它会抄错。给它看编号，答完再换回来 */
export function linkBook() {
  const all: string[] = []
  return {
    hide: (t: string) =>
      t.replace(/https?:\/\/[a-z.]*amap\.com\/[^\s"\\<>，。；）]+/g, (u) => {
        const i = all.indexOf(u)
        return `〔链接${i < 0 ? all.push(u) : i + 1}〕`
      }),
    show: (t: string) =>
      t
        .replace(/[ \t]*[〔\[【（(]?链接\s*(\d+)[〕\]】）)]?[ \t]*/g, (x, n) => (all[n - 1] ? `\n${all[n - 1]}\n` : x))
        .replace(/\n{3,}/g, '\n\n')
        .trim(),
  }
}
/** 工具说的话最多给大模型看这么长，整张协调会单在页面上有 */
const HEARD = 1800
const brief = (t: string) => (t.length > HEARD ? `${t.slice(0, HEARD)}……（后面的在页面的协调会单里）` : t)

/** 返回里写的错误原因；不是给人看的长串就不要 */
function reason(body: string): string | null {
  try {
    const x = JSON.parse(body),
      m = typeof x?.error === 'string' ? x.error : (x?.error?.message ?? x?.message)
    return typeof m === 'string' && m.trim() ? `大模型接口说：${m.trim().slice(0, 200)}` : null
  } catch {
    return null
  }
}

/** 问一次大模型。额度用完、太忙的，换下一个模型接着问 */
async function converse(llm: LlmConfig, messages: any[], tools: any[]): Promise<any> {
  const base = llm.baseUrl!.replace(/\/$/, ''),
    now = Date.now(),
    all = [llm.model!, ...(llm.more ?? [])],
    id = (m: string) => `${base} ${llm.key} ${m}`,
    up = all.filter((m) => !((resting.get(id(m))?.till ?? 0) > now))
  let why = resting.get(id(all[0]))?.why ?? '大模型没有返回内容'
  const rest = (m: string, ms: number) => resting.set(id(m), { till: now + ms, why })
  for (const model of up) {
    let res: { ok: boolean; status: number; body: string }
    try {
      res = await timed(
        (signal) =>
          fetch(`${base}/chat/completions`, {
            method: 'POST',
            signal,
            headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.key}` },
            body: JSON.stringify({
              model,
              messages,
              tools,
              temperature: 0.2,
              // 百炼的新模型默认先想再答，挑工具用不着，关掉快得多
              ...(/\.aliyuncs\.com\//.test(base) && { enable_thinking: false }),
            }),
          }).then(async (r) => ({ ok: r.ok, status: r.status, body: await r.text() })),
        llm.more ? BRISK : PATIENCE,
        undefined,
        '大模型',
      )
    } catch (e) {
      why = /fetch|network|load failed/i.test(say(e)) ? '连不上大模型接口' : say(e)
      if (llm.more) for (const m of all) rest(m, 120e3)
      break
    }
    if (res.ok) {
      let m: any
      try {
        m = JSON.parse(res.body).choices?.[0]?.message
      } catch {
        throw new Error('大模型接口返回的不是 JSON，检查地址写得对不对')
      }
      if (m) return m
      why = '大模型没有返回内容'
      continue
    }
    if (/FreeTierOnly/i.test(res.body)) {
      why = '大模型的免费额度用完了'
      rest(model, 864e5)
      continue
    }
    // 自家转发服务和多数接口会在返回里写明原因，先看那个
    why = reason(res.body) ?? `大模型接口返回 ${res.status}，检查地址、Key 和模型名`
    // 欠费停的是整个账号，换别的模型也一样
    if (/Arrearage|overdue/i.test(res.body)) {
      why = '大模型的账户停用了'
      for (const m of all) rest(m, 36e5)
      break
    }
    if (res.status === 401) {
      if (llm.more) {
        why = '大模型的 Key 已经停用'
        for (const m of all) rest(m, 864e5)
      }
      break
    }
    if (llm.more) rest(model, 60e3)
  }
  throw new Error(why)
}

/** 一个写成整数的数，原数可以差多少：约 4,000 差 200 以内，12,600 差 50 以内 */
const slack = (n: number) => {
  let unit = 1
  while (n % (unit * 10) === 0) unit *= 10
  return unit > 1 ? Math.min(unit / 2, n * 0.05) : 0.5
}
/** 答话里 100 以上的数和时刻，有哪些在工具结果、问题和设定里都找不到。把原数四舍五入写成「约 4,000」「1.2 万」的算对得上 */
export function strays(text: string, seen: string[]): string[] {
  const plain = (t: string) => t.replace(/https?:\/\/\S+/g, ' '),
    clocks = (t: string) =>
      plain(t)
        .match(/\d{1,2}[:：]\d{2}/g)
        ?.map((x) => x.replace('：', ':').padStart(5, '0')) ?? [],
    nums = (t: string) =>
      [
        ...plain(t)
          .replace(/\d{1,2}[:：]\d{2}/g, ' ')
          .matchAll(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万)?/g),
      ].map((m) => ({ s: m[0].trim(), n: Number(m[1].replace(/,/g, '')) * (m[2] ? 1e4 : 1) })),
    src = seen.join('\n'),
    at = new Set(clocks(src)),
    known = [...new Set(nums(src).map((x) => x.n))]
  return [
    ...new Set([
      ...nums(text)
        .filter(({ n }) => n >= 100 && !known.some((k) => Math.abs(k - n) <= slack(n)))
        .map((x) => x.s),
      ...clocks(text).filter((x) => !at.has(x)),
    ]),
  ]
}

/** 设定改过的，最后由程序写一行眼下用的是哪一套、剩多少人，不靠大模型转述 */
async function standing(c: Ctx): Promise<string> {
  const v = await c.run<View>({ kind: 'solve', scenario: c.event }, 'agent-solve'),
    m = measures(c, c.event)
  return `现在页面上是：${setting(c)}${m.length ? `，${m.join('，')}` : '，没有安排对策'}，约 ${about(v.totals.strandedAll)} 人赶不上。`
}

async function withModel(c: Ctx, text: string, history: Turn[], llm: LlmConfig, steps: Step[]): Promise<Answer> {
  if (!goodBase(llm.baseUrl ?? ''))
    throw new Error('大模型接口地址要以 https:// 开头，本机的用 http://。改好再问，这一次没有发出去。')
  let extra: any[] = []
  if (c.mcp)
    try {
      await c.mcp.connect()
      extra = c.mcp.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: `高德：${t.description ?? ''}`,
          parameters: t.inputSchema ?? { type: 'object', properties: {} },
        },
      }))
    } catch {
      /* 高德连不上时只用推演工具 */
    }
  const tools = [...SPECS, ...ASIDES, ...extra],
    links = linkBook()
  const s = c.event,
    today = new Date((c.today?.() ?? new Date()).getTime() + 8 * 3600e3).toISOString().slice(0, 10)
  const messages: any[] = [
    {
      role: 'system',
      content: `${SYSTEM}\n今天是 ${today}。逐站核对过的场馆：${c.model.packs.venues
        .filter((v) => !v.auto)
        .map((v) => v.name)
        .join(
          '、',
        )}。车站和路程自动估的：${(c.model.packs.places ?? []).map((v) => v.name).join('、')}，以及北京别的地方。\n当前设定：${setting(c)}，外地观众占 ${Math.round(s.visitorShare * 100)}%（他们回市区的酒店，本地观众住得远；外地的少了，赶不上的会多）。对策：${JSON.stringify({ extend: s.extend, ...headed(c), special_trains: s.specials, shuttle_buses: s.buses })}`,
    },
    ...history
      .slice(-6)
      .map((h) => ({ role: h.role, content: links.hide(h.text.split('\n\n现在页面上是：')[0]).slice(0, 500) })),
    { role: 'user', content: text },
  ]
  messages[0].content += `\n${await standing(c)}问这一场多少人赶不上，还是要调 simulate_event，把走出来就没车的、排队耽误的各多少人说清楚。`
  const ready = await draftOf(c, text)
  if (ready)
    messages.splice(1, 0, {
      role: 'system',
      content: `用户这一句，核对过的答法是：\n${links.hide(brief(ready))}\n事实和数以它为准，用自己的话说短一点，不用再调工具。它和用户问的不是一回事，就不要理它。`,
    })
  const said = [...history.filter((h) => h.role === 'user').map((h) => h.text), text].join('\n')
  const wrong = (why: string) => new Error(mask(why, [llm.key]))
  let station: number | undefined,
    /** 被退回重写的那一稿和退回的话在第几条，比对数字时不算 */
    draft = Infinity,
    leaked = 0
  for (let round = 0; round < 8; round++) {
    let m: any
    try {
      m = await converse(llm, messages, tools)
    } catch (e) {
      throw wrong(say(e))
    }
    const heard = messages
      .slice(0, draft)
      .concat(messages.slice(draft + 2))
      .map((x) => String(x.content ?? ''))
    messages.push(m)
    if (!m.tool_calls?.length && LEAK.test(String(m.content ?? ''))) {
      messages.pop()
      if (leaked++) throw new Error('大模型没有按格式调用工具')
      continue
    }
    if (!m.tool_calls?.length) {
      // 答案当纯文字显示：加粗、标题这些记号去掉
      const out = String(m.content ?? '')
          .replace(/\*\*|__|^#+\s+/gm, '')
          // 页面设定由下面那一句统一说
          .replace(/(^|\n)现在页面上是：.*$/gm, '')
          .replace(/鸟笼/g, '鸟巢')
          .trim(),
        odd = strays(out, heard)
      if (odd.length && draft === Infinity) {
        draft = messages.length - 1
        messages.push({
          role: 'user',
          content: `这几个数在工具结果里找不到：${odd.join('、')}。缺的先调工具查，查不到就不要写。改好以后，把给用户的完整回答重写一遍，不要提这次修改。`,
        })
        continue
      }
      return {
        text:
          (out && !alike(s, c.event)
            ? `${links.show(out)}\n\n${await standing(c)}`
            : links.show(out) || '大模型没有给出回答，换个说法再问一次。') +
          (odd.length
            ? `\n（${odd.join('、')}这${odd.length > 1 ? '几' : '一'}个数在推演结果里没有对上，请以地图和面板为准。）`
            : ''),
        steps,
        by: 'llm',
        station,
      }
    }
    for (const t of m.tool_calls) {
      let content: string
      try {
        let args: any
        try {
          args = JSON.parse(t.function.arguments || '{}')
        } catch {
          throw new Error('参数不是合法的 JSON，重新写一遍')
        }
        args = trimmed(t.function.name, args, said, c.model.packs.venues)
        // 同一场换个地方办，按眼下这场的人数比
        if (t.function.name === 'latest_end') {
          args.attendance ??= c.event.attendance
          if (args.places?.length === 1 && args.end == null) args.places.push(c.model.venue(c.event.venue).name)
        }
        // 「那鸟巢呢」：没说时刻的，散场时刻沿用前面说的
        if (
          t.function.name === 'simulate_event' &&
          args.venue &&
          !/[\d一二两三四五六七八九十半早晚]/.test(text) &&
          !args.date
        )
          delete args.end
        if (
          ready &&
          ['recommend', 'apply_measures'].includes(t.function.name) &&
          !/配一套|推荐|照[^，。]*[排办]/.test(text)
        )
          throw new Error('核对过的答法已经给了，这一句不用改页面上的设定，照它回答。')
        if (['recommend', 'apply_measures'].includes(t.function.name) && ONLY_LOOK.test(text) && !PLANS.test(text))
          throw new Error(
            '用户没让你配方案，不要改他的设定。照现在这套回答；一辆车也没派的，就说还没派，问他要不要配。',
          )
        if (c.mcp && extra.some((x) => x.function.name === t.function.name)) {
          c.log?.('高德 MCP', t.function.name, args)
          content = JSON.stringify(await c.mcp.call(t.function.name, args)).slice(0, 6000)
        } else if (t.function.name in ASIDE) {
          c.log?.('推演引擎', t.function.name, args)
          content = await ASIDE[t.function.name].run(c, args)
        } else {
          const r = await runTool(c, t.function.name, args)
          station = r.station ?? station
          // 有的模型配好以后还要再设一遍，把「多开 3 列」当成空车又加一次
          content =
            brief(t.function.name === 'recommend' && r.data ? chosen(r.text, await standing(c)) : r.text) +
            (t.function.name === 'recommend' && r.data
              ? '\n（这套已经生效，不要再调 apply_measures。「多开几列」是延时要多跑的车，已经算在内。）'
              : '') +
            (c.event.date ? `\n（那天用的是${c.event.service === 'weekend' ? '周末' : '工作日'}时刻表。）` : '')
        }
      } catch (e) {
        content = JSON.stringify({ error: say(e) })
      }
      messages.push({ role: 'tool', tool_call_id: t.id, content: links.hide(content) })
    }
  }
  // 做到一半的改动由外面退回去，整句交给内置问答
  throw new Error('大模型绕了太多步没答出来')
}
