/** 请高德官方 MCP 把接驳线路做成一张「专属地图」，司机用高德地图 App 打开就能逐站导航 */
import type { McpClient } from './mcp.ts'

export interface ShareStop {
  name: string
  lng: number
  lat: number
}
export interface ShareLine {
  title: string
  stops: ShareStop[]
}

const first = (x: any): any => (Array.isArray(x) ? x[0] : x)

/** 名字里带「站」的点先去查 POI 编号，查不到就用坐标 */
async function poiId(mcp: McpClient, name: string): Promise<string> {
  if (!mcp.tools.some((t) => t.name === 'maps_text_search')) return ''
  try {
    const r = await mcp.call('maps_text_search', { keywords: name, city: '北京' })
    return String(first(r?.pois ?? r)?.id ?? '')
  } catch {
    return ''
  }
}

export async function shareMap(
  mcp: McpClient,
  title: string,
  lines: ShareLine[],
  log?: (what: string, args: unknown) => void,
): Promise<string> {
  await mcp.connect()
  // 工具名以服务端给的为准
  const tool = mcp.tools.find((t) => /personal_?map/.test(t.name))
  if (!tool) throw new Error('高德 MCP 没有提供「专属地图」工具')
  const ids = new Map<string, string>()
  for (const s of lines.flatMap((l) => l.stops))
    if (!ids.has(s.name)) {
      log?.('maps_text_search', { keywords: s.name, city: '北京' })
      ids.set(s.name, await poiId(mcp, s.name))
    }
  const args = {
    orgName: title,
    lineList: lines.map((l) => ({
      title: l.title,
      pointInfoList: l.stops.map((s) => ({ name: s.name, lon: s.lng, lat: s.lat, poiId: ids.get(s.name) ?? '' })),
    })),
  }
  log?.(tool.name, { orgName: title, lineList: lines.map((l) => l.title) })
  const r = await mcp.call(tool.name, args)
  const url = /(?:https?|amapuri|androidamap|iosamap):\/\/[^\s"'<>，。]+/.exec(
    typeof r === 'string' ? r : JSON.stringify(r),
  )?.[0]
  if (!url) throw new Error('高德没有返回地图链接')
  return url
}
