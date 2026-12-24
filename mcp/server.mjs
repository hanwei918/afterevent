#!/usr/bin/env node
/** 胡不归 MCP Server（stdio），18 个工具，不用装依赖
 *
 *    node mcp/server.mjs               供 AI 助手启动，配置见 mcp-config.json
 *    node mcp/server.mjs --self-test   自检：握手、列出工具、推演一场，通过退出码为 0
 *
 *  协议实现在 src/node/rpc.ts，工具在 src/agent/tools.ts，npm run skill 打包成下面引用的单文件 */
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const BUNDLE = new URL('../skill/after-event/scripts/afterevent-mcp.mjs', import.meta.url)

if (process.argv.includes('--self-test')) process.exit((await selfTest()) ? 0 : 1)
else await import(BUNDLE.href)

async function selfTest() {
  const child = spawn(process.execPath, [fileURLToPath(BUNDLE)], { stdio: ['pipe', 'pipe', 'inherit'] }),
    waiting = new Map()
  createInterface({ input: child.stdout }).on('line', (line) => {
    const m = JSON.parse(line)
    waiting.get(m.id)?.(m)
  })
  let id = 0
  const call = (method, params = {}) =>
    new Promise((done, fail) => {
      const n = ++id,
        timer = setTimeout(() => fail(new Error(`${method} 超过 60 秒没有应答`)), 60_000)
      waiting.set(n, (m) => {
        clearTimeout(timer)
        if (m.error || m.result?.isError) fail(new Error(m.error?.message ?? m.result.content[0].text))
        else done(m.result)
      })
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`)
    })
  try {
    const hello = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'self-test', version: '1.0.0' } })
    console.log(`握手    ${hello.serverInfo.name} ${hello.serverInfo.version}，协议 ${hello.protocolVersion}`)
    const { tools } = await call('tools/list')
    console.log(`工具    ${tools.length} 个：${tools.map((t) => t.name).join('、')}`)
    const show = await call('tools/call', { name: 'simulate_event', arguments: { venue: '鸟巢', attendance: 60000, end: '22:00' } })
    console.log(`推演    ${show.content[0].text.split('\n')[0]}`)
    if (tools.length !== 18) throw new Error(`应有 18 个工具，只列出 ${tools.length} 个`)
    if (!/约 [\d,]+ 人赶不上/.test(show.content[0].text)) throw new Error('推演没有给出赶不上末班的人数')
    console.log('自检通过')
    return true
  } catch (e) {
    console.error(`自检没通过：${e.message}`)
    return false
  } finally {
    child.kill()
  }
}
