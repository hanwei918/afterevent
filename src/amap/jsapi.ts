/** 高德 JS API 的加载，以及借它转发的 Web 服务。
 *  只有「Web 端(JS API)」Key 时，公交和驾车规划走 AMap.WebService，不用把 Web 服务 Key 放进网页 */
import type { AmapConfig } from './config.ts'
import { AmapDown, codeOf, WAIT, type Transport } from './rest.ts'

declare const window: any
declare const document: Document

const idOf = (c: AmapConfig) => `${c.jsKey ?? ''}|${c.jsCode ?? ''}|${c.serviceHost ?? ''}`
let loading: Promise<any> | null = null
/** 这一页拿哪把 Key 加载过。脚本和密钥一页只能定一次，换 Key 要刷新 */
let tried = ''
/** 现在这把 Key 要刷新网页才用得上 */
export const needsReload = (c: AmapConfig): boolean => !!c.jsKey && tried !== '' && tried !== idOf(c)

export function loadAmap(cfg: AmapConfig): Promise<any> {
  if (needsReload(cfg)) return Promise.reject(new AmapDown('换了高德 JS API 的 Key，刷新网页后生效'))
  if (window.AMap?.Map) return Promise.resolve(window.AMap)
  return (loading ??= new Promise<any>((ok, no) => {
    tried = idOf(cfg)
    window._AMapSecurityConfig = cfg.serviceHost
      ? { serviceHost: new URL(cfg.serviceHost, location.href).href.replace(/\/$/, '') }
      : { securityJsCode: cfg.jsCode ?? '' }
    window.__aeAmapReady = () => ok(window.AMap)
    const s = document.createElement('script')
    s.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(cfg.jsKey!)}&callback=__aeAmapReady`
    s.onerror = () => {
      s.remove?.()
      no(new AmapDown('高德地图脚本没加载出来，检查网络'))
    }
    document.head.append(s)
    setTimeout(() => no(new AmapDown('高德地图没有回应，检查 JS API Key、安全密钥和域名白名单')), WAIT)
  }).catch((e) => {
    loading = null
    throw e
  }))
}

/** 脚本刚没加载成功，这么久之内不再插第二个标签：断网时一串请求会一起来 */
const REST = 20e3
export function jsTransport(cfg: AmapConfig, wait = WAIT): Transport {
  let bad: { why: unknown; at: number } | null = null
  return async (path, q) => {
    if (bad && Date.now() - bad.at < REST && !window.AMap?.Map) throw bad.why
    const AMap = await loadAmap(cfg).catch((why) => {
      bad = { why, at: Date.now() }
      throw why
    })
    bad = null
    return new Promise((ok, no) => {
      // 插件加载也算在时限里：它不回调时，后面的请求不能一直排着
      const t = setTimeout(() => no(new AmapDown(`高德 ${Math.round(wait / 1000)} 秒没有回应，稍后再试`)), wait)
      AMap.plugin('AMap.WebService', () => {
        // Key 或参数错时回调状态也是 complete，对错要看返回里的 status，由上一层判断
        AMap.WebService.get(`https://restapi.amap.com${path}`, q, (_state: string, r: any) => {
          clearTimeout(t)
          if (r && typeof r === 'object' && 'status' in r) ok(r)
          // 有的错只给一个英文名，补成和别处一样的形状
          else if (typeof r === 'string' && codeOf(r)) ok({ status: '0', info: r, infocode: codeOf(r) })
          else no(new AmapDown('连不上高德，检查一下网络'))
        })
      })
    })
  }
}
