/** 高德接没接通：Key 从哪来，请求走哪条路，这一页查过什么、成没成 */
import { effect, signal } from '@preact/signals'
import {
  AmapRest,
  fetchTransport,
  fixOf,
  noneOf,
  troubleOf,
  type AmapError,
  type Outcome,
  type Trouble,
  type Via,
} from '../../amap/rest.ts'
import {
  canMcp,
  canQuery,
  givenConfig,
  loadConfig,
  mergeConfig,
  saveConfig,
  type AppConfig,
} from '../../amap/config.ts'
import { takePass } from '../../amap/pass.ts'
import { McpClient } from '../../amap/mcp.ts'
import { jsTransport } from '../../amap/jsapi.ts'
import { beijing } from '../../amap/recheck.ts'

export const config = signal<AppConfig>(loadConfig())
/** 返回真正存住了没有；没存住也先在这一页用上 */
export function setConfig(c: AppConfig): boolean {
  const kept = saveConfig(c)
  config.value = kept ? loadConfig() : mergeConfig(givenConfig(), c)
  return kept
}
/** 专用链接没复制全 */
export const cutLink = signal(false)
/** 网址里带着专用的 Key，就收下来用，并从地址栏抹掉 */
export function acceptPass() {
  const got = takePass()
  if (got === 'none') return
  cutLink.value = got === 'broken'
  if (got === 'ok') config.value = loadConfig()
}
/** 同一把 Key 上次没加载成功：先当没有，再填回来，地图就会重新加载 */
export function retryMap() {
  const c = config.peek()
  config.value = { ...c, jsKey: undefined }
  config.value = c
}

// ───────── 接没接通 ─────────
export interface Link {
  /** off 没填 Key；trying 还没有结果 */ on: 'off' | 'trying' | 'ok' | 'bad'
  /** Key 的问题，额度用完，还是没连上 */ trouble?: Trouble
  /** 原因，不带句号 */ why?: string
  /** 怎么改，不带句号 */ fix?: string
}
export const link = signal<Link>({ on: 'off' })
/** Key 不对、额度用完：再问也一样，自动的都停下，等人改 */
export const stuck = (): boolean => ['key', 'quota'].includes(link.peek().trouble ?? '')
/** 人点了「再查一次」，或者网络恢复了：加一，没查成的都重来 */
export const poke = signal(0)
export function redo() {
  if (link.peek().on === 'bad') link.value = { on: 'trying' }
  poke.value++
}

/** 这一页向高德查过什么、各几次。只记次数，不留内容 */
export type Kind = 'drive' | 'walk' | 'transit' | 'around' | 'search' | 'geocode' | 'mcp' | 'still'
export interface Tally {
  /** 一共问了几次 */ n: number
  /** 查了，高德没给 */ none: number
  /** 没查成 */ bad: number
  /** 最近一次是几点 */ at: number
}
export const used = signal<Partial<Record<Kind, Tally>>>({})
/** 一次一行的流水：几点几分几秒，查的哪一项，用了多久，成没成。不记查的是什么、高德回了什么 */
export interface Ask {
  id: number
  at: string
  kind: Kind
  ms: number
  what: Outcome
}
const LOG_MAX = 200
export const asks = signal<Ask[]>([])
let nth = 0
const jot = (kind: Kind, what: Outcome, ms: number) => {
  const at = new Date(Date.now() + 8 * 3600e3).toISOString().slice(11, 19)
  asks.value = [{ id: ++nth, at, kind, ms, what }, ...asks.peek()].slice(0, LOG_MAX)
}
const KIND: [RegExp, Kind][] = [
  [/driving/, 'drive'],
  [/walking/, 'walk'],
  [/transit/, 'transit'],
  [/around/, 'around'],
  [/place\/text/, 'search'],
  [/geocode/, 'geocode'],
  [/staticmap/, 'still'],
]
const count = (kind: Kind, what: Outcome) => {
  const x = used.peek()[kind] ?? { n: 0, none: 0, bad: 0, at: 0 }
  used.value = {
    ...used.peek(),
    [kind]: {
      n: x.n + 1,
      none: x.none + (what === 'none' ? 1 : 0),
      bad: x.bad + (what === 'bad' ? 1 : 0),
      at: clockNow(),
    },
  }
}
/** 四种状态：没查，查成，查了没给，没查成 */
export const stateOf = (x: Tally | undefined): 'idle' | Outcome =>
  !x ? 'idle' : x.n > x.none + x.bad ? 'ok' : x.none ? 'none' : 'bad'
/** 北京时间此刻，自零点起的分钟 */
export const clockNow = (): number => beijing()

let rest: AmapRest | null = null,
  restKey = ''
export const viaOf = (c: AppConfig): Via => (c.webKey ? 'web' : c.api ? 'proxy' : 'js')
/** 查路线用哪条路：自己填的 Web 服务 Key 直连，其次经自己搭的转发，再其次借 JS API */
export function amapRest(): AmapRest | null {
  const c = config.peek(),
    id = JSON.stringify([c.webKey, c.api, c.jsKey, c.jsCode, c.serviceHost]),
    via = viaOf(c)
  if (!canQuery(c)) return null
  if (!rest || restKey !== id) {
    const one: AmapRest = new AmapRest(
      c.webKey ? c.webKey : c.api ? fetchTransport('', `${c.api}/rest`) : jsTransport(c),
      {
        via,
        secrets: [c.webKey, c.jsKey, c.jsCode],
        picture: c.webKey
          ? { base: 'https://restapi.amap.com', key: c.webKey }
          : c.api
            ? { base: `${c.api}/rest`, key: '' }
            : undefined,
        seen: (path, what, e, ms) => {
          // 换过 Key 以后，旧的那把再回来什么都不算
          if (rest !== one) return
          const k = KIND.find(([r]) => r.test(path)),
            trouble = what === 'bad' ? troubleOf(e) : null
          if (k) {
            count(k[1], what)
            if (ms != null) jot(k[1], what, ms)
          }
          if (trouble) link.value = { on: 'bad', trouble, why: (e as Error).message, fix: fixOf(e, via) }
          else if (what !== 'bad' && link.peek().on !== 'ok') link.value = { on: 'ok' }
        },
      },
    )
    rest = one
    restKey = id
  }
  return rest
}
let mcp: McpClient | null = null,
  mcpKey = ''
export function amapTools(): McpClient | null {
  const c = config.peek()
  if (!canMcp(c)) return null
  if (!mcp || mcpKey !== c.api) {
    mcp = new McpClient(new URL(`${c.api}/mcp`, location.href).href, {
      seen: (_tool, ok) => count('mcp', ok ? 'ok' : 'bad'),
    })
    mcpKey = c.api!
  }
  return mcp
}
/** 出错的原因，不带句号 */
export const why = (e: unknown) => (e as Error).message.replace(/[。.]$/, '')
/** Key 不对、额度用完、连不上：接着查别的也一样 */
export const hopeless = (e: unknown) => !noneOf((e as AmapError).code ?? '')
/** 是我们自己不要了，不是高德出错 */
export const dropped = (e: unknown) => (e as Error).name === 'AbortError'

/** Key 换了就从头认；断网恢复了，接着查没查成的 */
export function watchLink() {
  let was = ''
  effect(() => {
    const c = config.value,
      id = canQuery(c) ? JSON.stringify([c.webKey, c.api, c.jsKey, c.jsCode, c.serviceHost]) : ''
    if (id === was) return
    was = id
    link.value = { on: id ? 'trying' : 'off' }
  })
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function')
    window.addEventListener('online', () => {
      if (link.peek().trouble === 'down') redo()
    })
}
