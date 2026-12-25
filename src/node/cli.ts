/** 命令行：afterevent "鸟巢 6 万人 22:00 散场，住天通苑最晚几点走" */
import { answer } from '../agent/agent.ts'
import { ArgError, callTool, nearTool, TOOLS } from '../agent/tools.ts'
import { makeContext } from './context.ts'

/** 换 48 组假设检验要多等半分钟，写了才做 */
const CHECK = '--check',
  [first, ...rest] = process.argv.slice(2).filter((x) => x !== CHECK)
const c = makeContext()
c.thorough = process.argv.includes(CHECK)
const HINT = '（按默认假设算的。加 --check 再换 48 组假设检验，约多等半分钟）'
const HELP = `胡不归：散场末班车推演

用法
  afterevent "一句话"                 例如 afterevent "鸟巢 6 万人 22:00 散场，住天通苑最晚几点走"
  afterevent "一句；再一句"             连着问，后一句沿用前一句的设定
  afterevent <工具名> '<JSON 参数>'   直接调用某个工具，返回 JSON
  afterevent "一句话" --check         配方案、比线路时换 48 组假设检验，约多等半分钟
  afterevent tools                    列出全部工具和参数，JSON

工具
${TOOLS.map((t) => `  ${t.name.padEnd(18)}${t.title}`).join('\n')}

环境变量
  AMAP_WEB_KEY   高德「Web 服务」Key。用来认小区地址、查行车时间和停车场、核对末班、查夜班公交。不填也能用站名推演
                 例如 AMAP_WEB_KEY=你的Key afterevent "住望京花园，最晚几点走"`
/** 用法写错退出码是 2，推演没做成是 1 */
const fail = (text: string, code: number) => {
  console.error(text)
  process.exitCode = code
}

async function main() {
  if (!first || first === '-h' || first === '--help' || first === 'help') return console.log(HELP)
  if (first === 'tools')
    return console.log(
      JSON.stringify(
        TOOLS.map(({ name, title, description, schema }) => ({ name, title, description, schema })),
        null,
        2,
      ),
    )
  // 全是小写字母和下划线、中间没有空格的，是想直接调工具
  if (/^[a-z][a-z_-]{3,}$/i.test(first)) {
    if (!TOOLS.some((t) => t.name === first)) {
      const n = nearTool(first)
      return fail(
        `没有「${first}」这个工具${n ? `，是不是 ${n}？` : '。'}用 tools 看全部工具；要问一句话，用中文写。`,
        2,
      )
    }
    let args: unknown
    try {
      args = JSON.parse(rest[0] ?? '{}')
    } catch {
      return fail(
        `第二个参数不是合法的 JSON：${(rest[0] ?? '').slice(0, 80)}\n写成 '{"venue": "鸟巢", "end": "22:30"}' 这样，外面用单引号，里面用双引号。`,
        2,
      )
    }
    const r = await callTool(c, first, args)
    return console.log(JSON.stringify(r, null, 2))
  }
  for (const q of [first, ...rest]
    .join(' ')
    .split(/[;；]/)
    .filter((x) => x.trim())) {
    // 连着问几句时，一句没成，后面的照问
    try {
      const r = await answer(c, q, [], undefined, (s) => {
        const x = s[s.length - 1]!
        console.error(`· ${x.who} ${x.what} ${JSON.stringify(x.args)}`)
      })
      console.log(r.text)
      if (!c.thorough && r.steps.some((x) => x.what === 'recommend' || x.what === 'rank_lines')) console.error(HINT)
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e), 1)
    }
  }
}
main().catch((e) => fail(e instanceof Error ? e.message : String(e), e instanceof ArgError ? 2 : 1))
