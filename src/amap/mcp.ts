/** 一个够用的 MCP 客户端（Streamable HTTP）。命令行里直连高德官方 MCP Server；网页跨域会被拒，要经 server.mjs 转发 */
import { AmapDown, explain, mask, timed, WAIT } from './rest.ts'

export interface McpTool {
  name: string
  description?: string
  inputSchema?: any
}

/** 事件流 → 每一条 data。换行可能是 LF，也可能是 CRLF；一条里有几行 data 时按规范用换行接起来 */
export const events = (raw: string): string[] =>
  raw
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((e) =>
      e
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).replace(/^ /, ''))
        .join('\n'),
    )
    .filter((d) => d.trim())

const parse = (text: string, status: number): any => {
  try {
    return JSON.parse(text)
  } catch {
    throw new AmapDown(`高德 MCP 暂时不通（${status}）`)
  }
}

class Expired extends AmapDown {}

export class McpClient {
  private url: string
  private id = 0
  private session: string | null = null
  private version: string | null = null
  private ready: Promise<void> | null = null
  private wait: number
  private secrets: string[]
  tools: McpTool[] = []
  private seen?: (tool: string, ok: boolean) => void
  constructor(url: string, opt: { wait?: number; seen?: (tool: string, ok: boolean) => void } = {}) {
    this.url = url
    this.wait = opt.wait ?? WAIT
    this.seen = opt.seen
    const key = /[?&]key=([^&]+)/.exec(url)?.[1]
    this.secrets = key ? [key, decodeURIComponent(key)] : []
  }

  private async post(body: unknown, wait: number): Promise<any> {
    const res = await timed(
      (signal) =>
        fetch(this.url, {
          method: 'POST',
          signal,
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...(this.session ? { 'mcp-session-id': this.session } : {}),
            ...(this.version ? { 'mcp-protocol-version': this.version } : {}),
          },
          body: JSON.stringify(body),
        }).then(async (r) => ({
          status: r.status,
          ok: r.ok,
          session: r.headers.get('mcp-session-id'),
          type: r.headers.get('content-type') ?? '',
          raw: await r.text(),
        })),
      wait,
      undefined,
      '高德 MCP',
    ).catch((e) => {
      throw e instanceof AmapDown ? e : new AmapDown('连不上高德 MCP，检查一下网络')
    })
    // 会话过期：上游用 404 告诉我们，要重新握手
    if (res.status === 404 && this.session) throw new Expired('高德 MCP 的会话过期了')
    this.session = res.session ?? this.session
    if (!res.raw.trim()) {
      if (!res.ok) throw new AmapDown(`高德 MCP 暂时不通（${res.status}）`)
      return null
    }
    const list =
      res.type.includes('event-stream') || /^(event|data|id|:)/.test(res.raw)
        ? events(res.raw).map((d) => parse(d, res.status))
        : [parse(res.raw, res.status)].flat()
    // 一次可能回好几条，要的是带结果或报错的那条
    const j =
      list.reverse().find((x) => x && typeof x === 'object' && ('result' in x || 'error' in x || 'infocode' in x)) ??
      null
    if (!j && !res.ok) throw new AmapDown(`高德 MCP 暂时不通（${res.status}）`)
    return j
  }
  private async rpc(method: string, params: unknown, wait = this.wait): Promise<any> {
    try {
      const j = await this.post({ jsonrpc: '2.0', id: ++this.id, method, params }, wait)
      if (!j) throw new AmapDown('高德 MCP 没有回应')
      // 高德拒绝请求时不按 MCP 的格式回，而是给 infocode
      if (j.infocode && String(j.status) !== '1' && !('result' in j))
        throw new Error(explain(String(j.infocode), String(j.info ?? '')))
      if (j.error) throw new Error(j.error.message ?? '高德 MCP 出错')
      return j.result
    } catch (e) {
      const clean = mask((e as Error).message, this.secrets)
      throw e instanceof Expired ? e : e instanceof AmapDown ? new AmapDown(clean) : new Error(clean)
    }
  }
  connect(): Promise<void> {
    return (this.ready ??= (async () => {
      this.session = null
      this.version = null
      const r = await this.rpc('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'afterevent', version: '1.0.0' },
      })
      this.version = typeof r?.protocolVersion === 'string' ? r.protocolVersion : null
      await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, this.wait)
      this.tools = (await this.rpc('tools/list', {})).tools ?? []
    })().catch((e) => {
      this.ready = null
      throw e
    }))
  }
  /** 调一个工具；内容是 JSON 就解析好再返回 */
  async call(name: string, args: Record<string, unknown>): Promise<any> {
    await this.connect()
    // 做专属地图比查一次数据慢，多等一会儿
    const go = () => this.rpc('tools/call', { name, arguments: args }, Math.max(this.wait, 20000))
    const r = await go()
      .catch(async (e) => {
        if (!(e instanceof Expired)) throw e
        this.ready = null
        await this.connect()
        return go()
      })
      .catch((e) => {
        this.seen?.(name, false)
        throw e
      })
    this.seen?.(name, !r?.isError)
    const t = (r?.content ?? []).map((c: any) => c.text ?? '').join('\n')
    if (r?.isError) throw new Error(mask(t, this.secrets) || `${name} 出错`)
    try {
      return JSON.parse(t)
    } catch {
      return t
    }
  }
}
export const amapMcp = (key: string) => new McpClient(`https://mcp.amap.com/mcp?key=${encodeURIComponent(key)}`)
