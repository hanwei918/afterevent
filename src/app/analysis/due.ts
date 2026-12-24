/** 倒排日期：哪件事最晚哪天定。
 *  五个场馆都在北京，按《北京市大型群众性活动安全管理条例》算：第十四条，举办前二十个工作日申请安全许可；
 *  第二十二条，要改举办时间，在原定时间的五个工作日前报。
 *  国务院《大型群众性活动安全管理条例》（第 505 号令）第十三条是举办日的 20 日前，北京的更早，照北京的来 */
import { dateText } from '../text/text.ts'

/** 随许可申请一起报、演出前一周核对、前一天办、当天核对 */
export type Stage = 'apply' | 'check' | 'eve' | 'day'
export const STAGES: Stage[] = ['apply', 'check', 'eve', 'day']
/** 申请许可、报变更各要提前几个工作日 */
export const APPLY_WORKDAYS = 20
export const CHANGE_WORKDAYS = 5
const CHECK_DAYS = 7

const iso = (x: Date) => x.toISOString().slice(0, 10)
/** 往前数几个工作日。只扣周末；法定节假日每年才公布，没有算 */
export function workdaysBefore(date: string, n: number): string {
  const x = new Date(`${date}T12:00:00Z`)
  while (n > 0) {
    x.setUTCDate(x.getUTCDate() - 1)
    if (x.getUTCDay() % 6) n--
  }
  return iso(x)
}
export function daysBefore(date: string, n: number): string {
  const x = new Date(`${date}T12:00:00Z`)
  x.setUTCDate(x.getUTCDate() - n)
  return iso(x)
}
/** 北京时间的今天 */
export const todayOf = (now = Date.now()): string => iso(new Date(now + 8 * 3600e3))
/** 「12 月 3 日」 */
export const shortDate = (d: string): string => dateText(d).replace(/ 周.*/, '')

/** 这一步最晚是哪一天 */
export const dueDate = (k: Stage, date: string): string =>
  k === 'apply'
    ? workdaysBefore(date, APPLY_WORKDAYS)
    : daysBefore(date, k === 'check' ? CHECK_DAYS : k === 'eve' ? 1 : 0)

/** 写在单子上的期限。填了活动日期就写几月几日 */
export function dueText(k: Stage, date?: string): string {
  if (!date)
    return { apply: `${APPLY_WORKDAYS} 个工作日前`, check: `${CHECK_DAYS} 天前`, eve: '前一天', day: '当天' }[k]
  return k === 'day' ? '当天' : `${shortDate(dueDate(k, date))}${k === 'eve' ? '' : '前'}`
}
/** 活动还没到，这一步的期限已经过了。办完的场次不算 */
export const overdue = (k: Stage, date?: string, today = todayOf()): boolean =>
  !!date && date >= today && dueDate(k, date) < today
