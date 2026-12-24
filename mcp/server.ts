/** 「胡不归」MCP Server（stdio）。和高德官方 MCP Server 一起装进同一个 AI 助手，补上它没有的「末班」和「人流」 */
import { createInterface } from 'node:readline'
import { makeContext } from '../src/node/context.ts'
import { server } from './rpc.ts'

const reply = server(makeContext())
// 标准输出只放协议消息
process.stdout.on('error', () => process.exit(0))
createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim())
    void reply(line).then((m) => {
      if (m) process.stdout.write(`${JSON.stringify(m)}\n`)
    })
})
