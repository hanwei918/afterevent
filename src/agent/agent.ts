/** 问答：有大模型就让它自己挑工具（推演引擎 + 高德 MCP），没有就用本地指令理解 */
import { ArgError, callTool, headed, newMemo, setting, spaced, TOOLS, type Ctx, type ToolResult } from './tools.ts'
import { Unknown } from './places.ts'
import { isUndo, understand } from './local.ts'
import { changedText } from './sayings.ts'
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
  station?: number
  /** 地名没认出来时，几个能直接点的问法，点了就照原样再问一次 */
  picks?: string[]
}
export interface Turn {
  role: 'user' | 'assistant'
  text: string
}

/** 大模型一次最多等这么久 */
const PATIENCE = 60000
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
    return llm?.baseUrl && llm.key && llm.model
      ? await withModel(ctx, text, history, llm, steps)
      : await byRules(ctx, text, steps)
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
  const lead = spaced(changedText(c, was)),
    told = lead ? out.map((x) => x.replace(/(?:这里只是比较，)?这一场的设定没有动/g, '这里只是试算，对策没有动')) : out
  // 问够不够、问怎么办的，第一行先给结论，改了什么排在后面
  const say = told.join('\n\n'),
    cut = lead && calls.some((x) => x.first || (x.name === 'recommend' && !x.quiet)) ? say.indexOf('\n') : -1
  return {
    text: `${cut > 0 ? `${say.slice(0, cut)}\n${lead}${say.slice(cut).replace(/^\n+/, '\n')}` : lead + say}${note && `\n${note}`}`,
    steps,
    by: 'local',
    station,
    ...(picks.length && { picks: [...new Set(picks)].slice(0, 4) }),
  }
}

const SYSTEM = `你是「胡不归」的调度助手，帮场馆和主办方安排演出、球赛散场。
- 涉及末班、人数、对策的数字，一律来自工具，不要自己估。工具给的人数是仿真估算，说的时候用「约」。
- 场馆推演用 simulate_event、last_exit、rank_lines、apply_measures、recommend 等工具；停车场、行车时间、天气、夜班公交先用 find_pickup、drive_time、weather、after_last_train，不够再用 maps_ 开头的高德工具。
- 高德的公交工具不给末班，末班问题不要用它回答。
- 用户说小区或地址时，直接交给 last_exit，它会自己找最近的地铁站。问还能听几首返场，last_exit 里写 songs。
- 用户说了日期就写进 date；节假日还要写 day。
- 北京哪儿都能当场馆：venue 写地名、「某某站附近」或高德坐标。工具说车站和路程是自动估的，要照样告诉用户。工具认不出、或者在外地的，直说算不了，不要拿别的场馆代替。
- 问同一场办在哪里能散得更晚，用 latest_end，比几处就把地名写进 places。它只看地铁，没管场地坐不坐得下，要照样说。
- 返场一首歌按 5 分钟算，回答里要说明。问最多能加演多久、最晚几点必须散，用 recommend，allow_metro 和 allow_buses 都写 false。
- 工具给的 uri.amap.com 链接原样给用户，每个单独占一行，前面写清楚是看什么的。
- 工具报错时，把原因照实告诉用户，不要编一个数字补上。
- 回答用中文，先说结论，两三句话说完；给出能照着做的时刻、线路和车辆数。说「赶不上」，不说「回不去」。不要用表格和标题。`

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
  const tools = [
    ...TOOLS.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.schema },
    })),
    ...extra,
  ]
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
    ...history.slice(-8).map((h) => ({ role: h.role, content: h.text })),
    { role: 'user', content: text },
  ]
  const wrong = (why: string) => new Error(mask(why, [llm.key]))
  let station: number | undefined
  for (let round = 0; round < 8; round++) {
    let m: any
    try {
      const res = await timed(
        (signal) =>
          fetch(`${llm.baseUrl!.replace(/\/$/, '')}/chat/completions`, {
            method: 'POST',
            signal,
            headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.key}` },
            body: JSON.stringify({ model: llm.model, messages, tools, temperature: 0.2 }),
          }).then(async (r) => ({ ok: r.ok, status: r.status, body: await r.text() })),
        PATIENCE,
        undefined,
        '大模型',
      )
      // 自家转发服务和多数接口会在返回里写明原因，先看那个
      if (!res.ok) throw wrong(reason(res.body) ?? `大模型接口返回 ${res.status}，检查地址、Key 和模型名`)
      try {
        m = JSON.parse(res.body).choices?.[0]?.message
      } catch {
        throw wrong('大模型接口返回的不是 JSON，检查地址写得对不对')
      }
    } catch (e) {
      throw wrong(say(e))
    }
    if (!m) throw wrong('大模型没有返回内容')
    messages.push(m)
    if (!m.tool_calls?.length)
      return {
        text: String(m.content ?? '').trim() || '大模型没有给出回答，换个说法再问一次。',
        steps,
        by: 'llm',
        station,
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
          content = JSON.stringify(await c.mcp.call(t.function.name, args)).slice(0, 12000)
        } else {
          const r = await runTool(c, t.function.name, args)
          station = r.station ?? station
          content = JSON.stringify({ text: r.text, data: r.data })
        }
      } catch (e) {
        content = JSON.stringify({ error: say(e) })
      }
      messages.push({ role: 'tool', tool_call_id: t.id, content })
    }
  }
  return { text: '这个问题绕了太多步，换个更具体的问法试试。', steps, by: 'llm', station }
}
