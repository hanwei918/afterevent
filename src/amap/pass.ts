/** 专用链接：网址的 # 后面带着「Web 端(JS API)」Key 和安全密钥，打开就能看到真实的高德，不用自己申请。
 *  # 后面的内容浏览器不会发给网站，网页文件和仓库里也没有 Key。读到就从地址栏抹掉，只留在这个标签页里，关掉就没了。
 *  这把 Key 在高德控制台限定了只许本站用；不受域名限制的 Web 服务 Key 不许放进链接 */
import type { AmapConfig } from './config.ts'

const STORE = 'afterevent.pass'
const HEX = /^[0-9a-f]{32}$/
/** 32 个字节写成 43 个字符，末尾再加一个 k：聊天软件常把网址末尾的符号吃掉，少了 k 就知道没复制全 */
const TOKEN = /^[\w-]{43}k$/
type Pair = Required<Pick<AmapConfig, 'jsKey' | 'jsCode'>>

export function packPass({ jsKey, jsCode }: Pair): string {
  if (!HEX.test(jsKey) || !HEX.test(jsCode)) throw new Error('Key 和安全密钥都应该是 32 位的 0 到 9、a 到 f')
  const bytes = (jsKey + jsCode).match(/../g)!.map((x) => parseInt(x, 16))
  return (
    btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '') + 'k'
  )
}
export function openPass(token: string): Pair | null {
  if (!TOKEN.test(token)) return null
  const raw = atob(token.slice(0, -1).replace(/-/g, '+').replace(/_/g, '/')),
    hex = [...raw].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
  return { jsKey: hex.slice(0, 32), jsCode: hex.slice(32) }
}

let held: Pair | null = null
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
    sessionStorage.setItem(STORE, packPass(pair))
  } catch {
    /* 同上 */
  }
  return 'ok'
}
/** 这个标签页里有没有链接带来的 Key */
export function heldPass(): Pair | null {
  if (held) return held
  try {
    return (held = openPass(sessionStorage.getItem(STORE) ?? ''))
  } catch {
    return null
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
