/** 专用链接：网址的 # 后面带着「Web 端(JS API)」Key 和安全密钥，打开就能看到真实的高德，不用自己申请。
 *  # 后面的内容浏览器不会发给网站，网页文件和仓库里也没有 Key。读到就从地址栏抹掉，只留在这个标签页里，关掉就没了。
 *  这把 Key 在高德控制台限定了只许本站用；不受域名限制的 Web 服务 Key 不许放进链接。
 *  链接里还可以带一把大模型 Key（阿里云百炼，开着「免费额度用完即停」），问答就由大模型听懂问题、挑工具 */
import type { AmapConfig, LlmConfig } from './config.ts'

const STORE = 'afterevent.pass'
const HEX = /^[0-9a-f]{32}$/
/** 32 个字节写成 43 个字符，末尾再加一个 k：聊天软件常把网址末尾的符号吃掉，少了 k 就知道没复制全 */
const TOKEN = /^([\w-]{43})(?:m([\w-]+))?k$/
type Pair = Required<Pick<AmapConfig, 'jsKey' | 'jsCode'>>
export type Pass = Pair & { llm?: LlmConfig }
/** 百炼的 Key；后面可以跟业务空间的编号，那种 Key 要走业务空间自己的域名 */
const BAILIAN = /^(sk-[\w.-]{16,200})\|([\w-]{0,64})\|$/
/** 百炼上每个模型各有一份免费额度，前一个用完了接着用下一个。只放有免费额度的，收费的一旦欠费，整个账号都会停 */
const MODELS = ['qwen4-max', 'deepseek-v4.1-flash', 'qwen3.8-flash', 'qwen3.8-27b']
const bailian = (key: string, space: string): LlmConfig => ({
  baseUrl: `https://${space ? `${space}.cn-beijing.maas` : 'dashscope'}.aliyuncs.com/compatible-mode/v1`,
  key,
  model: MODELS[0],
  more: MODELS.slice(1),
})
const toText = (raw: string) => btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const toRaw = (text: string) => atob(text.replace(/-/g, '+').replace(/_/g, '/'))

export function packPass({ jsKey, jsCode }: Pair, llmKey = '', space = ''): string {
  if (!HEX.test(jsKey) || !HEX.test(jsCode)) throw new Error('Key 和安全密钥都应该是 32 位的 0 到 9、a 到 f')
  const bytes = (jsKey + jsCode).match(/../g)!.map((x) => parseInt(x, 16))
  const chat = `${llmKey}|${space}|`
  if (llmKey && !BAILIAN.test(chat)) throw new Error('百炼的 Key 应该以 sk- 开头')
  return `${toText(String.fromCharCode(...bytes))}${llmKey && `m${toText(chat)}`}k`
}
export function openPass(token: string): Pass | null {
  const [, own, chat] = TOKEN.exec(token) ?? []
  if (!own) return null
  try {
    const hex = [...toRaw(own)].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
      pair = { jsKey: hex.slice(0, 32), jsCode: hex.slice(32) }
    if (!chat) return pair
    const [, key, space] = BAILIAN.exec(toRaw(chat)) ?? []
    return key ? { ...pair, llm: bailian(key, space) } : null
  } catch {
    return null
  }
}

let held: Pass | null = null
/** 从地址栏取走 Key。返回：带来了、没复制全、没有 */
export function takePass(): 'ok' | 'broken' | 'none' {
  const parts = location.hash.slice(1).split('&'),
    i = parts.findIndex((p) => p.startsWith('live='))
  if (i < 0) return 'none'
  const pair = openPass(parts[i].slice(5)),
    rest = parts.filter((_, k) => k !== i).join('&')
  history.replaceState(history.state, '', location.pathname + location.search + (rest && `#${rest}`))
  if (!pair) return 'broken'
  held = pair
  // 刷新以后还能用；浏览器不让存也不要紧，这一页照样能用
  try {
    sessionStorage.setItem(STORE, parts[i].slice(5))
  } catch {
    /* 同上 */
  }
  return 'ok'
}
/** 这个标签页里有没有链接带来的 Key */
export function heldPass(): Pass | null {
  if (held) return held
  try {
    return (held = openPass(sessionStorage.getItem(STORE) ?? ''))
  } catch {
    return null
  }
}
/** 使用者自己填了大模型：链接里的那把不再用，高德的照旧 */
export function dropChat() {
  const p = heldPass()
  if (!p?.llm) return
  held = { jsKey: p.jsKey, jsCode: p.jsCode }
  try {
    sessionStorage.setItem(STORE, packPass(held))
  } catch {
    /* 同上 */
  }
}
export function dropPass() {
  held = null
  try {
    sessionStorage.removeItem(STORE)
  } catch {
    /* 同上 */
  }
}
