/** 高德相关的钥匙。只存在使用者自己的浏览器或环境变量里，不写进代码 */
import { dropChat, dropPass, heldPass } from './pass.ts'

export interface AmapConfig {
  /** 「Web 服务」Key：行车时间、公交复核、地址解析、高德 MCP */
  webKey?: string
  /** 「Web 端(JS API)」Key 和安全密钥：高德底图 */
  jsKey?: string
  jsCode?: string
  /** 用代理转发安全密钥时填这个，例如 https://你的域名/_AMapService */
  serviceHost?: string
  /** 用自带的 server.mjs 打开时填好：Web 服务和 MCP 都由它转发，网页里没有 Key */
  api?: string
}
/** 能不能向高德查路线、末班和行车时间 */
export const canQuery = (c: AmapConfig): boolean => !!(c.webKey || c.api || c.jsKey)
/** 能不能用高德 MCP：它不许网页跨域直连，要经 server.mjs 转发 */
export const canMcp = (c: AmapConfig): boolean => !!c.api
export interface LlmConfig {
  /** 兼容 OpenAI 格式的对话接口，例如通义千问 https://dashscope.aliyuncs.com/compatible-mode/v1 */
  baseUrl?: string
  key?: string
  model?: string
  /** 前一个模型的额度用完或太忙时，依次换这几个。只有专用链接会带 */
  more?: string[]
}
export interface AppConfig extends AmapConfig {
  llm?: LlmConfig
}
/** 三项齐了大模型才会用上 */
export const canLlm = (c: AppConfig): boolean => !!(c.llm?.baseUrl && c.llm.key && c.llm.model)
/** 大模型地址要写全。漏了 https:// 会被浏览器当成本站的路径，Key 就发到网页所在的网站去了；./llm 是 server.mjs 给的转发地址 */
export const goodBase = (url: string) => /^https?:\/\/[^/]/i.test(url) || url === './llm'

/** 大模型只填了一部分时，缺哪几项 */
export function llmMissing(c: AppConfig): string[] {
  const l = c.llm ?? {},
    all: [keyof LlmConfig, string][] = [
      ['baseUrl', '接口地址'],
      ['key', 'Key'],
      ['model', '模型名'],
    ],
    miss = all.filter(([k]) => !l[k]).map(([, n]) => n)
  return miss.length === all.length ? [] : miss
}

const STORE = 'afterevent.config'
declare const window: any
const clean = (o: any): any => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== '' && v != null))
const tidy = (c: AppConfig): AppConfig => {
  const l = clean(c.llm)
  return clean({ ...c, llm: Object.keys(l).length ? l : undefined })
}

/** 在自己电脑上打开的：双击文件，或者 localhost */
const mine = (): boolean => {
  if (typeof location === 'undefined' || !location.protocol) return true
  return location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
}
/** 「Web 服务」Key 没有域名白名单，写在公开网页里谁都能拿去用。所以 config.js 里的这一项，只在自己电脑上打开时才认 */
const pageConfig = (): AppConfig => {
  const c = tidy((typeof window !== 'undefined' && window.AFTEREVENT_CONFIG) || {})
  if (c.webKey && !mine()) delete c.webKey
  return c
}
/** 不用使用者填的：写在 config.js 里的、server.mjs 下发的，还有专用链接带来的 */
export const givenConfig = (): AppConfig => mergeConfig(pageConfig(), heldPass() ?? {})
/** 使用者在网页里亲手填的 */
export function savedConfig(): AppConfig {
  try {
    const c: AppConfig = JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {}
    // 早先的版本把服务端下发的地址也存了进来，不认
    delete c.api
    delete c.serviceHost
    if (c.llm?.key === 'server') delete c.llm
    return tidy(c)
  } catch {
    return {} /* 隐私模式下读不到，就当没有 */
  }
}
/** 手填的盖过下发的 */
export function mergeConfig(given: AppConfig, saved: AppConfig): AppConfig {
  const base = { ...given }
  // JS Key 和安全密钥是一对：换了 Key，就不能再走服务端替另一把 Key 加密钥的转发
  if (saved.jsKey && saved.jsKey !== given.jsKey) {
    delete base.jsCode
    delete base.serviceHost
  }
  // 大模型同理：换了接口地址，就不沿用另一家的 Key
  const llm =
    saved.llm?.baseUrl && saved.llm.baseUrl !== given.llm?.baseUrl ? saved.llm : { ...given.llm, ...saved.llm }
  return tidy({ ...base, ...saved, llm })
}
/** 点了专用链接，就用链接里的；之后又亲手填了别的 Key，再听手填的 */
export const loadConfig = (): AppConfig => mergeConfig(mergeConfig(pageConfig(), savedConfig()), heldPass() ?? {})
/** 只存亲手填的、和下发的不同的几项。返回真正存住了没有：有的浏览器不让存 */
export function saveConfig(c: AppConfig): boolean {
  if (c.jsKey && c.jsKey !== heldPass()?.jsKey) dropPass()
  if (c.llm?.key && c.llm.key !== heldPass()?.llm?.key) dropChat()
  const g = givenConfig(),
    diff = (a: any, b: any) => Object.fromEntries(Object.entries(clean(a)).filter(([k, v]) => v !== b?.[k]))
  const own = tidy({ ...diff({ webKey: c.webKey, jsKey: c.jsKey, jsCode: c.jsCode }, g), llm: diff(c.llm, g.llm) })
  try {
    if (!Object.keys(own).length) {
      localStorage.removeItem(STORE)
      return true
    }
    const text = JSON.stringify(own)
    localStorage.setItem(STORE, text)
    return localStorage.getItem(STORE) === text
  } catch {
    return false
  }
}
export function clearConfig() {
  try {
    localStorage.removeItem(STORE)
  } catch {
    /* 同上 */
  }
}
