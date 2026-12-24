#!/usr/bin/env node
/** MCP Server 自检：启动服务，核对工具清单，推演一场，再退出。不需要 Key，不联网 */
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const TOOLS = 17
const file = fileURLToPath(new URL('../skill/after-event/scripts/afterevent-mcp.mjs', import.meta.url))
const child = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'inherit'] })
const waiting = new Map()
let last = 0

function fail(why) {
  console.error(`未通过：${why}`)
  child.kill()
  process.exit(1)
}
const timer = setTimeout(() => fail('60 秒内没有应答'), 60_000)
child.on('error', (e) => fail(e.message))
child.on('exit', (code) => fail(`服务提前退出，退出码 ${code}`))
createInterface({ input: child.stdout }).on('line', (line) => {
  const m = JSON.parse(line)
  waiting.get(m.id)?.(m)
})
const call = (method, params = {}) =>
  new Promise((done) => {
    const id = ++last
    waiting.set(id, (m) => (m.error ? fail(`${method}：${m.error.message}`) : done(m.result)))
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })

const hello = await call('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'check', version: '1.0.0' },
})
console.log(`服务    ${hello.serverInfo.name} ${hello.serverInfo.version}，协议 ${hello.protocolVersion}`)

const { tools } = await call('tools/list')
console.log(`工具    ${tools.length} 个：${tools.map((t) => t.name).join('、')}`)
if (tools.length !== TOOLS) fail(`工具应有 ${TOOLS} 个`)

const run = await call('tools/call', {
  name: 'simulate_event',
  arguments: { venue: '鸟巢', attendance: 60000, end: '22:00' },
})
const text = run.content[0].text
console.log(`推演    ${text.split('\n')[0]}`)
if (run.isError || !/约 [\d,]+ 人赶不上/.test(text)) fail('推演没有给出人数')

console.log('通过')
clearTimeout(timer)
child.removeAllListeners('exit')
child.kill()
