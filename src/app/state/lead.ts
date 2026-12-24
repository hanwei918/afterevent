/** 首屏顶上那个去处：最近要办的一场，开演前先算好的 */
import { CASES, caseScenario } from '../analysis/cases.ts'
import { dateText } from '../text/text.ts'
import { asStep } from './address.ts'
import { moveTo } from './move.ts'
import { page } from './page.ts'
import { lead } from './ready.ts'
import { about, scenario } from './store.ts'

const c = CASES.find((x) => x.id === lead.case)!

/** 正在看的就是它，不再写 */
export const leadOn = (): boolean => scenario.value.date === c.date && scenario.value.venue === c.set.venue
export const leadName = `${c.name.split('，')[0]}五棵松`
export const leadSay = `${dateText(c.date).replace(/ 周.$/, '')}${c.name}，开演前先算好：约 ${about(lead.left)} 人没地铁到家`
export function goLead() {
  page.value = 'show'
  asStep(() => moveTo(c.set.venue!, caseScenario(c)))
}
