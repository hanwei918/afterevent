/** 向高德问哪一天。写了日期就用那天；没写，用下一个同类的日子；已经过去的，用最近一个同类的日子对照 */
export interface Asked {
  date: string
  /** 换过日期时说明原因 */ note: string | null
}
type Day = 'weekday' | 'weekend'

/** 北京时间的今天，和运行的机器在哪个时区无关 */
const today = (now: Date): Date => {
  const d = new Date(now.getTime() + 8 * 3600e3)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}
const write = (d: Date) => `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`
const weekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6

/** 下一个符合「周末」或「工作日」的日期。节假日调休不在此列 */
export function nextDate(service: Day, now = new Date()): string {
  const d = today(now)
  while (weekend(d) !== (service === 'weekend')) d.setUTCDate(d.getUTCDate() + 1)
  return write(d)
}
export function dateFor(s: { service: Day; date?: string }, now = new Date()): Asked {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s.date ?? '')
  if (!m) return { date: nextDate(s.service, now), note: null }
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  // 凌晨 4 点前还算前一晚的营运日
  if (d.getTime() >= today(new Date(now.getTime() - 4 * 3600e3)).getTime()) return { date: write(d), note: null }
  const date = nextDate(s.service, now)
  return { date, note: `这场已经过去，用最近的${s.service === 'weekend' ? '周末' : '工作日'} ${dayText(date)}对照` }
}
/** 「2026-12-31」→「12 月 31 日」 */
export const dayText = (d: string): string => {
  const [, m, x] = d.split('-').map(Number)
  return `${m} 月 ${x} 日`
}
