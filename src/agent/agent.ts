/** 问答：有大模型就让它自己挑工具（推演引擎 + 高德 MCP），没有就用本地指令理解 */
import { clock as hm } from '../engine/network.ts'
import {
  ArgError,
  callTool,
  EVENT,
  headed,
  measures,
  newMemo,
  setting,
  spaced,
  TOOLS,
  type Ctx,
  type ToolResult,
} from './tools.ts'
import { Unknown } from './places.ts'
import { isUndo, understand } from './local.ts'
import { changedText } from './sayings.ts'
import { about } from '../app/text/text.ts'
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
const say = (e: unknown) => (e instanceof Error ? e.message : String(e))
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
- 高德的公交工具不给末班，末班问题不要用它回答。
- 用户说小区或地址时，直接交给 last_exit，它会自己找最近的地铁站。问还能听几首返场，last_exit 里写 songs。
- 场馆、日期、散场时刻、人数、封站这些设定变了，先用 simulate_event 改，别的工具都沿用；用户说了日期就写进 date，节假日还要写 day。
- 不能提前散、没钱包车、预算多少，直接写进 recommend 的 allow_early、allow_buses、max_buses（每辆车按 1,800 元）。工具一次配好的方案直接用，不要重复试算；回答说的必须是最后生效的那一套，别拿试算过的几套混着说。
- 北京哪儿都能当场馆：venue 写地名、「某某站附近」或高德坐标。工具说车站和路程是自动估的，要照样告诉用户。工具认不出、或者在外地的，直说算不了，不要拿别的场馆代替。
- 问同一场办在哪里能散得更晚，用 latest_end，比几处就把地名写进 places。它只看地铁，没管场地坐不坐得下，要照样说。
- 返场一首歌按 5 分钟算，回答里要说明。问最多能加演多久、最晚几点必须散，用 recommend，allow_metro 和 allow_buses 都写 false。
- 工具给的 uri.amap.com 链接原样给用户，每个单独占一行，前面写清楚是看什么的。
- 问「怎么算的」「凭什么说」「为什么是这么多人」，讲方法，不要把人数再念一遍：坐地铁的人逐分钟走路、排队、进站，去赶逐班时刻表上的末班，数出上不了车的人；多少人出来就没车、多少人被排队耽误；没有当晚的进站数可以核对，换 48 组假设重算过；每项假设在「依据」页。
- 散场时刻是前面几句改过的，回答时先说现在按几点散算。
- 工具报错时，把原因照实告诉用户，不要编一个数字补上。
- 回答用中文，先说结论，两三句话说完；给出能照着做的时刻、线路和车辆数。说「赶不上」，不说「回不去」。不要用表格和标题。`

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
  const tools = [...SPECS, ...extra]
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
        )}。车站和路程自动估的：${(c.model.packs.places ?? []).map((v) => v.name).join('、')}，以及北京别的地方。\n当前设定：${setting(c)}。对策：${JSON.stringify({ extend: s.extend, ...headed(c), special_trains: s.specials, shuttle_buses: s.buses })}`,
    },
    ...history.slice(-6).map((h) => ({ role: h.role, content: h.text.slice(0, 500) })),
    { role: 'user', content: text },
  ]
  const wrong = (why: string) => new Error(mask(why, [llm.key]))
  let station: number | undefined,
    /** 被退回重写的那一稿和退回的话在第几条，比对数字时不算 */
    draft = Infinity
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
    if (!m.tool_calls?.length) {
      // 答案当纯文字显示：加粗、标题这些记号去掉
      const out = String(m.content ?? '')
          .replace(/\*\*|__|^#+\s+/gm, '')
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
            ? `${out}\n\n${await standing(c)}`
            : out || '大模型没有给出回答，换个说法再问一次。') +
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
        if (c.mcp && extra.some((x) => x.function.name === t.function.name)) {
          c.log?.('高德 MCP', t.function.name, args)
          content = JSON.stringify(await c.mcp.call(t.function.name, args)).slice(0, 6000)
        } else {
          const r = await runTool(c, t.function.name, args)
          station = r.station ?? station
          // 有的模型配好以后还要再设一遍，把「多开 3 列」当成空车又加一次
          content =
            brief(r.text) +
            (t.function.name === 'recommend' && r.data
              ? '\n（这套已经生效，不要再调 apply_measures。「多开几列」是延时要多跑的车，已经算在内。）'
              : '')
        }
      } catch (e) {
        content = JSON.stringify({ error: say(e) })
      }
      messages.push({ role: 'tool', tool_call_id: t.id, content })
    }
  }
  return { text: '这个问题绕了太多步，换个更具体的问法试试。', steps, by: 'llm', station }
}
