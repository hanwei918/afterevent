/** 活动日期和它牵着的东西：用哪张时刻表，那一天公布过的延时。网页和问答共用 */
import { CASES } from '../analysis/cases.ts'
import type { Scenario, Service } from './scenario.ts'

/** 周六、周日按双休日时刻表。节假日看不出来，要另外指定 */
export const serviceOf = (d: string): Service => {
  const w = new Date(`${d}T12:00:00Z`).getUTCDay()
  return w === 0 || w === 6 ? 'weekend' : 'weekday'
}

/** 换到哪一天。公告只管那一天：日期真的变了，旧公告就不再算；新的一天正好有公布过的，就带上那一份。
 *  人数和散场时刻不动，免得把刚填的数换掉 */
export function onDate(
  s: Pick<Scenario, 'venue' | 'date' | 'notice'>,
  date: string | undefined,
  service?: Service,
): Partial<Scenario> {
  if (!date) return { date: undefined, notice: undefined, ...(service && { service }) }
  const set = { date, service: service ?? serviceOf(date) }
  return date === s.date
    ? { ...set, notice: s.notice }
    : { ...set, notice: CASES.find((x) => x.date === date && x.set.venue === s.venue)?.set.notice }
}
