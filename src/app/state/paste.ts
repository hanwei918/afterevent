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

const WEEK = '(?:\\s*[(]?(?:周|星期|礼拜)[一二三四五六日天][)]?)?',
  /** 打头的一个日期。后面跟着数字、万、人的不是日期：「3.5 万」 */
  FIRST = new RegExp(
    `^(?:(20\\d\\d)\\s*[-/.年]\\s*)?(\\d{1,2})\\s*[-/.月]\\s*(\\d{1,2})(?!\\d|\\s*[万千w人:点])\\s*[日号]?${WEEK}`,
  ),
  /** 接着写的下一天：「-16日」「、5.16」「至31日」 */
  NEXT = new RegExp(
    `^\\s*([-–—~至到、,&和及])\\s*(?:(20\\d\\d)\\s*[-/.年]\\s*)?(?:(\\d{1,2})\\s*[-/.月]\\s*)?(\\d{1,2})(?!\\d|\\s*[万千w人:点])\\s*[日号]?${WEEK}`,
  ),
  DAY = 864e5,
  /** 连着演这么多天以上的，多半是写错了 */
  RUN = 14
/** Excel 英文格式的日子：15-May、15-May-27 */
const MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec',
  EXCEL = /^(\d{1,2})-(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:-(\d\d|20\d\d))?(?![a-z\d])/i
const iso = (y: number | string, m: number | string, d: number | string): string | null => {
  const x = `${y}-${two(m)}-${two(d)}`
  return !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x) ? x : null
}
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10)
const until = (a: string, b: string): string[] | null => {
  const n = Math.round((Date.parse(b) - Date.parse(a)) / DAY)
  return n < 0 || n >= RUN ? null : Array.from({ length: n + 1 }, (_, i) => plus(a, i))
}
/** 一格打头写的日子，连演几天的一天一个；rest 是后面剩下的字。days 是 null：写得像日期，可是没有这一天 */
function daysOf(x: string, today: string): { days: string[] | null; rest: string } | null {
  let t = x
    .normalize('NFKC')
    .trim()
    .replace(EXCEL, (_, d, m, y) => `${y ? `20${y.slice(-2)}-` : ''}${MONTHS.indexOf(m.toLowerCase()) / 3 + 1}-${d}`)
  const m = FIRST.exec(t)
  if (!m) return null
  t = t.slice(m[0].length)
  const y = +today.slice(0, 4),
    here = iso(m[1] ?? y, m[2], m[3]),
    one = m[1] || (here && here >= today) ? here : iso(y + 1, m[2], m[3])
  let days: string[] | null = one ? [one] : null,
    last = one ?? today
  for (let n = NEXT.exec(t); n; n = NEXT.exec(t)) {
    t = t.slice(n[0].length)
    const mon = n[3] ?? last.slice(5, 7),
      same = iso(n[2] ?? last.slice(0, 4), mon, n[4]),
      to = same && !n[2] && n[3] && same < last ? iso(+last.slice(0, 4) + 1, mon, n[4]) : same,
      more = !to || to <= last ? null : /[、,&和及]/.test(n[1]) ? [last, to] : until(last, to)
    days = days && more ? [...days, ...more.slice(1)] : null
    if (to) last = to
  }
  return { days, rest: t.trim() }
}
/** 2027-05-15、2027/5/15、2027 年 5 月 15 日、5 月 15 日、5/15。没写年份的，取今天以后最近的那一天 */
export function dayOf(x: string, today: string): string | null {
  const d = daysOf(x, today)
  return d && !d.rest && d.days?.length === 1 ? d.days[0] : null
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
/** 一格里写了起止两个时刻的，「19:30-22:00」，取后一个 */
const spanOf = (x: string): number[] => {
  const xs = x
    .normalize('NFKC')
    .split(/\s*(?:[-–—~～至到])\s*/)
    .map(timeOf)
  return xs.every((t) => t != null) ? (xs as number[]) : []
}
/** 表头里哪几列是开演、入场的时刻，哪几列是散场的时刻 */
const BEGIN = /开演|开场|开始|开赛|入场|检票|进场/,
  FINISH = /散|结束|终场/,
  /** 用不上的列，里头的数字别当成人数、日期 */
  SKIP = /序号|编号|^no\.?$|票|星期|周几|备注|电话|联系|报批/i,
  ROLES = [
    ['day', /日期|时间|时刻|哪天|哪一天|几点/],
    ['people', /人数|观众|规模|人次|上座/],
    ['hall', /场馆|场地|地点|体育[场馆]|在哪/],
    ['name', /名|演出|活动|内容|项目|赛事|比赛|艺人|歌手|场次/],
  ] as const
type Role = 'begin' | 'finish' | 'skip' | 'other' | (typeof ROLES)[number][0]
const roleOf = (x: string): Role =>
  SKIP.test(x)
    ? 'skip'
    : FINISH.test(x)
      ? 'finish'
      : BEGIN.test(x)
        ? 'begin'
        : (ROLES.find(([, re]) => re.test(x))?.[0] ?? 'other')
/** 比这早就散的，末班还远，不用算；没写明是散场的，多半是开演时刻 */
const SOON = 21 * 60,
  LATE = 24 * 60 + 40
const peopleOf = (x: string): number | null => {
  const n = cnNumber(
    x
      .normalize('NFKC')
      .replace(/^约/, '')
      .replace(/[人名位\s]|左右|[多余+]$/g, '')
      .replace(/[wW]$/, '万'),
  )
  return n != null && n >= 100 ? Math.round(n) : null
}
/** 光一个「2027」多半是年份，不是人数 */
const YEAR = /^20[2-4]\d$/,
  /** 只有数字和日期、时刻、人数用的字，却没认出来的：退回去问，不拿平常的数顶 */
  CODE = /^(?=.*\d)[\d\s:.\-–—~/、,()年月日号点时分半上下午晚凌晨次周星期一二三四五六天至到约万千人wampm+]+$/i,
  NONE = /^(?:待定|未定|暂无|无|tbd|[-–—/]+)$/i,
  WEEKDAY = /^[(]?(?:周|星期|礼拜)[一二三四五六日天][)]?$/
/** 手打的一行按逗号、空格分。60,000 里的逗号不算 */
const byHand = (line: string) =>
  line
    // 「2027 年 5 月 15 日」「15 日 至 16 日」里的空格不分格
    .replace(/(\d)\s+(?=[年月日号])/g, '$1')
    .replace(/([年月])\s+(?=\d)/g, '$1')
    .replace(/([日号])\s*([-–—~～至到])\s*(?=\d)/g, '$1$2')
    .split(/[，;；]|,(?!\d{3}(?!\d))|\s+/)
/** 从 Excel 贴过来是制表符，空格子留着，好和表头对上 */
const cells = (line: string): string[] =>
  (line.includes('\t') ? line.split('\t') : byHand(line))
    .map((x) =>
      x
        .trim()
        .replace(/^["“”']+|["“”']+$/g, '')
        .trim(),
    )
    .map((x) => (NONE.test(x) ? '' : x))
    .filter((x) => x || line.includes('\t'))
/** 一格里的时刻。「19:30开演 22:15散场」只取散场的；认不全就当没认出 */
const timesOf = (x: string): number[] | null => {
  const span = spanOf(x)
  if (span.length) return span
  const out: number[] = []
  for (const y of x.normalize('NFKC').split(/[\s/、,;]+/)) {
    const t = spanOf(y.replace(BEGIN, ''))
    if (!t.length) return null
    if (!BEGIN.test(y)) out.push(...t)
  }
  return out
}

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
  // 行首的制表符是一个空格子，不能去掉
  const lines = text.split(/\r?\n/).filter((x) => x.trim())
  // 表头在前几行里找，它上面的是表的标题
  const isHead = (line: string) => {
    const row = cells(line).filter(Boolean)
    return (
      row.filter((x) => roleOf(x) !== 'other').length >= 2 &&
      row.every((x) => !daysOf(x, today) && timesOf(x) == null && peopleOf(x) == null) &&
      /日期|场馆|场地|地点|人数|时间|散场/.test(line)
    )
  }
  const top = lines.slice(0, 6).findIndex(isHead),
    head = top < 0 ? [] : cells(lines[top]),
    roles = head.map(roleOf),
    wan = head.map((x) => /[(（]\s*万/.test(x))
  let above: { hall: string | null; days: string[] | null } = { hall: null, days: null }

  for (const line of lines.slice(top + 1)) {
    const row = cells(line),
      cut = line.trim().length > 40 ? `${line.trim().slice(0, 40)}……` : line.trim(),
      bounce = (why: string) => void out.bad.push({ line: cut, why })
    // 手打的行不一定照着表头的先后写
    const fits =
      line.includes('\t') === !!lines[top]?.includes('\t') && (line.includes('\t') || row.length === head.length)
    if (!row.some(Boolean) || row.some((x) => /^(?:合计|小计|总计|共计)/.test(x))) continue
    let days: string[] | null = null,
      hall: string | null = null,
      people: number | null = null,
      said = false,
      odd = '',
      year = '',
      wrong = ''
    const rest: string[] = [],
      times: number[] = []
    row.forEach((cell, k) => {
      const role: Role | undefined = fits ? roles[k] : undefined
      let x = cell
      if (!x || role === 'skip' || WEEKDAY.test(x)) return
      if (role === 'other') return void (hall ??= hallOf(x))
      if (role === 'name') {
        rest.push(x)
        return
      }
      if (role === 'people') {
        const n = wan[k] && /^[\d.]+$/.test(x) ? Math.round(+x * 1e4) : peopleOf(x)
        if (n == null) odd ||= x
        else people = n
        return
      }
      const d = role === 'hall' ? null : daysOf(x, today)
      if (d) {
        x = d.rest.replace(/^t(?=\d)/i, '')
        if (!d.days) wrong ||= cell
        else if (!days) {
          // Excel 里散场那一格写的是次日凌晨，算前一晚的场
          const t = role === 'finish' && /^0?[0-4]:/.test(x)
          days = t ? d.days.map((y) => plus(y, -1)) : d.days
        } else if (!x) {
          // 开始、结束分两列写日子的，连着的都算上；没表头的，写了哪天算哪天
          const from: string[] = days,
            both = role === 'finish' ? until(from[0], d.days[0]) : [...new Set([...from, ...d.days])].sort()
          if (both) days = both
          else wrong ||= cell
        }
        if (!x) return
      }
      const t = role === 'hall' ? null : timesOf(x)
      if (t) {
        // 有表头的，开演那一列不看；没有表头的先都收着
        if (role !== 'begin') times.push(...t)
        said ||= role === 'finish' && t.length > 0
        return
      }
      if (role === 'begin') return
      const n = role || people != null || YEAR.test(x) ? null : peopleOf(x),
        h = n != null || hall ? null : hallOf(x)
      if (n != null) people = n
      else if (h) hall = h
      else if (role === 'hall') odd ||= x
      else if (!role && YEAR.test(x)) {
        // 「周杰伦 2027 巡演」是名字；没有别的日子的，是日子没写全
        year = x
        rest.push(x)
      } else if (role || CODE.test(x.normalize('NFKC'))) {
        // 行首光一个小数字是序号
        if (k > 0 || !/^\d{1,3}$/.test(x)) odd ||= x
      } else rest.push(x)
    })
    // 合并的单元格贴过来只有第一行有字，下面几行是空的
    const tab = line.includes('\t'),
      col = roles.indexOf('hall'),
      notes: string[] = [],
      own = days as string[] | null
    if (year && !own) odd ||= year
    if (!hall && above.hall && tab && (own || times.length) && (col < 0 ? !rest.length && !odd : !row[col])) {
      hall = above.hall
      notes.push('场馆空着，照上一行')
    } else above = { hall, days: own ?? (odd || wrong ? null : above.days) }
    if (own) above.days = own
    else if (hall && tab && top >= 0 && above.days?.length === 1 && roles.includes('day')) {
      if (!odd && !wrong && row.some((x, k) => roles[k] === 'day' && !x)) {
        days = above.days
        notes.push('日期空着，照上一行')
      }
    }
    // 写了开演又写了散场的，散场是晚的那个
    const end = times.length ? Math.max(...times) : null
    if (wrong) {
      bounce(
        FIRST.exec(wrong.normalize('NFKC'))?.[0] === wrong.normalize('NFKC')
          ? `没有「${wrong}」这一天，改对日期再贴`
          : `没看懂「${wrong}」是哪几天，一天写一行再贴`,
      )
      continue
    }
    if (!hall) {
      bounce('没认出在哪个场馆')
      continue
    }
    if (odd) {
      bounce(`没看懂「${odd}」，改一下再贴`)
      continue
    }
    if (end != null && end < SOON) {
      bounce(
        said || times.length > 1 ? `${clock(end)} 就散，离末班还早，不用算` : `${clock(end)} 像是开演时刻，补上几点散`,
      )
      continue
    }
    const base = fromHash(`#at=${encodeURIComponent(hall)}&table=weekend`, packs) as Scenario | undefined
    if (!base) {
      bounce('没认出在哪个场馆')
      continue
    }
    const v = packs.venues.find((x) => x.id === base.venue),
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
    else if (t > LATE) {
      t = LATE
      notes.push(`最晚算到 ${clock(LATE)} 散场，按这个钟点算`)
    }
    const on = days as string[] | null
    if (!on) notes.push('没写日期，按周末时刻表')
    else if (on.length > 1) notes.push(`连演 ${on.length} 天，一天一场`)
    const s: Scenario = { ...base, attendance: n, end: t, orig: undefined, name: nameOf(rest.join(' ')) }
    for (const day of on ?? [undefined]) {
      if (out.rows.length >= MOST) {
        bounce(`一次最多算 ${MOST} 场，${on && on.length > 1 ? '后面几天' : '这一场'}没算`)
        break
      }
      out.rows.push({ s: { ...s, ...(day && onDate(s, day)) }, notes })
    }
  }
  return out
}
