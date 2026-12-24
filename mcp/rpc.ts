/** MCP 的 JSON-RPC 部分，和收发方式无关：给一行文字，得到要回的话；不用回时是 null */
import { callTool, TOOLS, type Ctx } from '../src/agent/tools.ts'

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const ABOUT =
  '推演演出、球赛散场后，哪些片区的观众赶不上末班地铁，晚散十分钟影响多大，接驳车该开往哪里。先用 simulate_event 设定场馆、日期、散场时刻和人数，之后的工具沿用同一场活动。人数是仿真估算，时刻来自公开的逐班时刻表。小区地址、行车时间和天气可以配合高德 MCP Server。'
type Reply = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } }

export function server(c: Ctx): (line: string) => Promise<Reply | Reply[] | null> {
  // 工具共用同一场活动，按先后顺序执行
  let tail: Promise<unknown> = Promise.resolve()
  const queue = <T>(job: () => Promise<T>): Promise<T> => {
    const p = tail.then(job)
    tail = p.catch(() => {})
    return p
  }

  async function one(m: any): Promise<Reply | null> {
    const no = (id: Reply['id'], code: number, message: string): Reply => ({
      jsonrpc: '2.0',
      id,
      error: { code, message },
    })
    if (!m || typeof m !== 'object' || Array.isArray(m)) return no(null, -32600, '每条消息要是一个 JSON-RPC 对象')
    const { id, method, params } = m,
      ok = (result: unknown): Reply => ({ jsonrpc: '2.0', id, result })
    // 没有 method、带着 result 或 error 的，是客户端给我们的应答，不用回
    if (typeof method !== 'string')
      return 'result' in m || 'error' in m
        ? null
        : no(typeof id === 'string' || typeof id === 'number' ? id : null, -32600, '缺少 method')
    if (id === undefined || id === null) return null
    switch (method) {
      case 'initialize':
        return ok({
          protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'afterevent', title: "胡不归，散场末班车推演", version: '1.0.0' },
          instructions: ABOUT,
        })
      case 'ping':
        return ok({})
      case 'tools/list':
        return ok({
          tools: TOOLS.map((t) => ({
            name: t.name,
            title: t.title,
            description: t.description,
            inputSchema: { ...t.schema, additionalProperties: false },
          })),
        })
      case 'tools/call': {
        if (!TOOLS.some((t) => t.name === params?.name)) {
          const why = await callTool(c, String(params?.name ?? ''), {}).catch((e) => (e as Error).message)
          return no(id, -32602, String(why))
        }
        return queue(async () => {
          try {
            const r = await callTool(c, params.name, params.arguments),
              d = r.data
            return ok({
              content: [{ type: 'text', text: r.text }],
              ...(d && typeof d === 'object' ? { structuredContent: Array.isArray(d) ? { items: d } : d } : {}),
            })
          } catch (e) {
            // 参数写错和高德没答上来，都让助手看见原因，好改了再试
            return ok({ content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true })
          }
        })
      }
      default:
        return no(id, -32601, `不支持 ${method}`)
    }
  }

  return async (line) => {
    let m: unknown
    try {
      m = JSON.parse(line)
    } catch {
      return { jsonrpc: '2.0', id: null, error: { code: -32700, message: '不是合法的 JSON' } }
    }
    if (!Array.isArray(m)) return one(m)
    if (!m.length) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: '一批消息里至少要有一条' } }
    const out = (await Promise.all(m.map(one))).filter((x): x is Reply => !!x)
    return out.length ? out : null
  }
}
