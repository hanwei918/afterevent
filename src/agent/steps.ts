/** 把一次工具调用写成人看得懂的一句。高德的接口名照原样留着，方便对照官方文档 */
import { TOOLS } from './tools.ts'
import type { Step } from './agent.ts'
import { dateText, lineText } from '../app/text/text.ts'

const SAY: Record<string, (v: any) => string> = {
  venue: (v) => v,
  date: (v) => dateText(v),
  day: (v) => (v === 'weekend' ? '周末' : '工作日'),
  end: (v) => `${v} 散场`,
  attendance: (v) => `${Number(v).toLocaleString('zh-CN')} 人`,
  metro_share: (v) => `${Math.round(v * 100)}% 坐地铁`,
  visitor_share: (v) => `外地观众 ${Math.round(v * 100)}%`,
  walk_speed: (v) => `每分钟走 ${v} 米`,
  closed_stations: (v) => (v.length ? `${v.join('、')}封站` : '车站都开'),
  place: (v) => `去${v}`,
  places: (v) => v.join('、'),
  to: (v) => `到 ${v}`,
  from: (v) => `从 ${v}`,
  leave: (v) => `${v} 走出场馆`,
  songs: (v) => (v ? '还能听几首返场' : ''),
  line: (v) => lineText(v),
  minutes: (v) => `各延 ${v} 分钟`,
  extend: (v) => {
    const e = Object.entries(v as Record<string, number>)
    return e.length > 5
      ? `${e.length} 条线延时`
      : e.map(([l, m]) => (m > 0 ? `${lineText(l)}延 ${m} 分钟` : `${lineText(l)}不延`)).join('、')
  },
  extend_to: (v) =>
    Object.entries(v as Record<string, string>)
      .map(([l, x]) =>
        /^(双向|两)/.test(x)
          ? `${lineText(l)}两个方向都延`
          : `${lineText(l)}只延${/^往|环$|^(.行|.城)$/.test(x) ? x : `往${x}方向`}`,
      )
      .join('、'),
  extend_until: (v) =>
    Object.entries(v as Record<string, string>)
      .map(([l, t]) => `${lineText(l)}延到 ${t}`)
      .join('、'),
  special_trains: (v) => (v ? `每个方向 ${v} 列空车` : '不加空车'),
  shuttle_buses: (v) => (v ? `${v} 辆接驳车` : '不派接驳车'),
  kind: (v) => (v === 'sms' ? '提前发给观众的短信' : '现场播报'),
  page: (v) => (v === '协调会单' ? v : `${v}那一页`),
  clear: () => '清空对策',
  reset: () => '回到最初',
  max_stranded: (v) => `不超过 ${Number(v).toLocaleString('zh-CN')} 人`,
  max_share: (v) => `不超过 ${Math.round(v * 1000) / 10}%`,
  allow_metro: (v) => (v ? '' : '不动地铁'),
  allow_buses: (v) => (v ? '' : '不派车'),
  max_buses: (v) => `最多 ${v} 辆车`,
  no_extend: (v) => (v.length > 5 ? '只延指定的线' : `${v.map(lineText).join('、')}不延`),
}
export function stepText(s: Step): { amap: boolean; who: string; title: string; say: string; raw: string } {
  const args = Object.entries((s.args ?? {}) as Record<string, unknown>).filter(([, v]) => v != null),
    cut = (x: string) => (x.length > 120 ? `${x.slice(0, 118)}……` : x)
  const raw = cut(args.map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join('，')),
    t = TOOLS.find((x) => x.name === s.what)
  if (!t || s.who.startsWith('高德'))
    return { amap: s.who.startsWith('高德'), who: s.who, title: s.what, say: raw, raw: '' }
  const say = args
    .map(([k, v]) => {
      try {
        return k === 'to' && t.name === 'announcement' ? `给${v}` : (SAY[k]?.(v) ?? '')
      } catch {
        return ''
      }
    })
    .filter(Boolean)
    .join('，')
  return { amap: false, who: s.who, title: t.title, say: cut(say), raw: args.length ? `${s.what}：${raw}` : s.what }
}
