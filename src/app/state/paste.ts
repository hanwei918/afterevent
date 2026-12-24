/** 从表格里贴一整段排期进来：一行一场，日期、场馆、人数、几点散、叫什么，先后不论。认不出的行说清缺什么，不悄悄丢掉 */
import { cnNumber } from '../../agent/local.ts'
import { clock } from '../../engine/network.ts'
import { onDate } from './event.ts'
import { fromHash, nameOf } from './link.ts'
import { roomOf, typical, type Packs, type Scenario } from './scenario.ts'

export interface Row {
  s: Scenario
  /** 没写、或者写得超出范围，替他定的那几项 */
  notes: string[]
}
export interface Pasted {
  rows: Row[]
  bad: { line: string; why: string }[]
}
/** 一次最多算这么多场 */
export const MOST = 40

const flat = (x: string) =>
  x
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s()「」·、,。]/g, '')
const two = (n: number | string) => String(n).padStart(2, '0')

/** 2027-05-15、2027/5/15、2027 年 5 月 15 日、5 月 15 日、5/15。没写年份的，取今天以后最近的那一天 */
export function dayOf(x: string, today: string): string | null {
  const t = x.normalize('NFKC').replace(/\s/g, ''),
    m = /^(?:(20\d\d)[-/.年])?(\d{1,2})[-/.月](\d{1,2})[日号]?(?:[(]?(?:周|星期)[一二三四五六日天][)]?)?$/.exec(t)
  if (!m) return null
  const at = (y: number | string) => `${y}-${two(m[2])}-${two(m[3])}`,
    real = (d: string) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d)
  if (m[1]) return real(at(m[1])) ? at(m[1]) : null
  const y = +today.slice(0, 4),
    d = at(y) >= today ? at(y) : at(y + 1)
  return real(d) ? d : null
}
/** 22:00、22：30、22 点半、晚上十点。零点以后算在前一晚 */
export function timeOf(x: string): number | null {
  const t = x
      .normalize('NFKC')
      .replace(/\s/g, '')
      .replace(/(散场?|结束|左右)$/, ''),
    m = /^(?:晚上?|次日|凌晨)?(\d{1,2}):([0-5]\d)(?::00)?$/.exec(t),
    c = /^(?:晚上?|次日|凌晨)?([\d零一二两三四五六七八九十]{1,3})点(半|[0-5]?\d分?)?$/.exec(t)
  const h = m ? +m[1] : c ? cnNumber(c[1]) : null
  if (h == null || h > 25) return null
  const min = m ? +m[2] : c![2] === '半' ? 30 : parseInt(c![2] ?? '0', 10) || 0,
    hour = h < 5 ? h + 24 : /晚/.test(t) && h < 12 ? h + 12 : c && h < 12 ? h + 12 : h
  return hour * 60 + min
}
const peopleOf = (x: string): number | null => {
  const n = cnNumber(
    x
      .normalize('NFKC')
      .replace(/^约/, '')
      .replace(/[人名位\s]/g, '')
      .replace(/[wW]$/, '万'),
  )
  return n != null && n >= 100 ? Math.round(n) : null
}
/** 从 Excel 贴过来是制表符；手打的按逗号、空格分。60,000 里的逗号不算 */
const cells = (line: string): string[] =>
  (line.includes('\t') ? line.split('\t') : line.split(/[，;；]|,(?!\d{3}(?!\d))|\s{1,}/))
    .map((x) => x.trim())
    .filter(Boolean)

export function readRows(text: string, packs: Packs, today: string): Pasted {
  const halls = [
      ...packs.venues.filter((v) => !v.auto).map((v) => ({ id: v.id, names: [v.name, v.full, ...(v.alias ?? [])] })),
      ...(packs.places ?? []).map((p) => ({ id: p.id, names: [p.name, p.full, ...p.alias] })),
    ].map((v) => ({ id: v.id, names: v.names.map(flat).filter((n) => n.length > 1) })),
    hallOf = (x: string): string | null => {
      const k = flat(x)
      return (
        halls.find((v) => v.names.includes(k))?.id ??
        // 「国家体育场（鸟巢）」「北京工人体育场北门」：写长了也认，取对上的字最多的那个
        halls
          .flatMap((v) => v.names.filter((n) => k.includes(n)).map((n) => ({ id: v.id, len: n.length })))
          .sort((a, b) => b.len - a.len)[0]?.id ??
        null
      )
    },
    out: Pasted = { rows: [], bad: [] }
  const lines = text
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  lines.forEach((line, i) => {
    let date: string | null = null,
      hall: string | null = null,
      people: number | null = null,
      end: number | null = null
    const rest: string[] = []
    for (const x of cells(line)) {
      const d: string | null = date ? null : dayOf(x, today),
        t: number | null = d || end != null ? null : timeOf(x),
        n: number | null = d || t != null || people != null ? null : peopleOf(x),
        h: string | null = d || t != null || n != null || hall ? null : hallOf(x)
      if (d) date = d
      else if (t != null) end = t
      else if (n != null) people = n
      else if (h) hall = h
      else rest.push(x)
    }
    // 表头
    if (i === 0 && !date && people == null && end == null && /日期|场馆|人数|时间|散场/.test(line)) return
    const cut = line.length > 40 ? `${line.slice(0, 40)}……` : line
    if (!hall) return void out.bad.push({ line: cut, why: '没认出在哪个场馆' })
    if (out.rows.length >= MOST) return void out.bad.push({ line: cut, why: `一次最多算 ${MOST} 场，这一场没算` })
    const base = fromHash(`#at=${encodeURIComponent(hall)}&table=weekend`, packs) as Scenario | undefined
    if (!base) return void out.bad.push({ line: cut, why: '没认出在哪个场馆' })
    const v = packs.venues.find((x) => x.id === base.venue),
      notes: string[] = [],
      room = v ? roomOf(v) : Infinity
    let n = people ?? (v ? typical(v).attendance : base.attendance)
    if (people == null) notes.push(`没写人数，先按 ${n.toLocaleString('zh-CN')} 人`)
    else if (n > room) {
      notes.push(`最多坐 ${room.toLocaleString('zh-CN')} 人，按这个数算`)
      n = room
    } else if (n < 500) {
      notes.push('不到 500 人，按 500 人算')
      n = 500
    }
    let t = end ?? base.end
    if (end == null) notes.push(`没写几点散，先按 ${clock(t)}`)
    else if (t < 21 * 60 || t > 24 * 60 + 20) {
      t = Math.min(24 * 60 + 20, Math.max(21 * 60, t))
      notes.push(`只算 21:00 到次日 00:20 散场的，按 ${clock(t)}`)
    }
    if (!date) notes.push('没写日期，按周末时刻表')
    const s: Scenario = { ...base, attendance: n, end: t, orig: undefined, name: nameOf(rest.join(' ')) }
    out.rows.push({ s: { ...s, ...(date && onDate(s, date)) }, notes })
  })
  return out
}
