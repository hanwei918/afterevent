/** 找系统要一个空着的端口。测试里不写死端口，几个人同时在一台机器上跑也不会撞 */
import { createServer } from 'node:net'
export const freePort = () => new Promise<number>((ok, no) => {
  const s = createServer()
  s.once('error', no)
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)) })
})
