/** 一个月几场摆在一起：先谈哪一场，哪几场光派车还不够，抄回表格里怎么写 */
import type { Plan, Show } from '../state/shows.ts'
import { DEFAULTS } from '../state/scenario.ts'
import { about, hm } from '../state/store.ts'
import { dateText } from '../text/text.ts'
import { FEW, wanOf } from './moves.ts'

/** 坐地铁的人里几成赶不上算达标，和「配一套方案」同一条线 */
const GOAL = 0.05

/** 几种安排里剩得最少的一种 */
export const bestOf = (x: Show): Plan | null =>
  x.plans.length ? x.plans.reduce((a, b) => ((b.left ?? 1e9) < (a.left ?? 1e9) ? b : a)) : null

/** 能做的都做了，还是没达标：得再早散 */
export function overOf(x: Show): boolean {
  const left = bestOf(x)?.left ?? x.base.left
  return left != null && left > GOAL * x.people * DEFAULTS.metroShare
}

export type By = 'people' | 'date'
export const sorted = (xs: readonly Show[], by: By): Show[] =>
  [...xs].sort((a, b) =>
    by === 'people'
      ? (b.base.left ?? -1) - (a.base.left ?? -1)
      : (a.date ?? '9').localeCompare(b.date ?? '9') || a.end - b.end,
  )
/** 「5 月 16 日鸟巢」 */
const callOf = (x: Show) => `${x.date ? dateText(x.date).split(' 周')[0] : '日期待定的'}${x.venue}`

/** 贴完排期，最上面那一句 */
export function firstText(xs: readonly Show[]): string {
  const x = sorted(xs, 'people')[0],
    left = x?.base.left
  if (left == null) return ''
  if (left < FEW) return `这 ${xs.length} 场都不用大动，写清最晚几点走就行`
  const b = bestOf(x)
  return `这 ${xs.length} 场里先谈${/^\d/.test(callOf(x)) ? ' ' : ''}${callOf(x)}：约 ${about(left)} 人赶不上${
    b?.left != null ? `，${b.say}，还剩约 ${about(b.left)} 人` : ''
  }`
}

/** 抄回 Excel 的一张表，一行一场，列之间是制表符 */
export function tableOf(xs: readonly Show[]): string {
  const n = (v: number | null | undefined) => (v == null ? '' : about(v))
  return [
    [
      '日期',
      '场馆',
      '叫什么',
      '多少人',
      '几点散',
      '不做安排，赶不上',
      '安排',
      '安排以后，赶不上',
      '包车约',
      '要再早散',
    ],
    ...xs.map((x) => {
      const b = bestOf(x)
      return [
        x.date ?? '待定',
        x.venue,
        x.name ?? '',
        x.people.toLocaleString('zh-CN'),
        hm(x.end),
        n(x.base.left),
        b?.say ?? '',
        n(b?.left),
        b && b.yuan > 0 ? `${wanOf(b.yuan)} 万元` : '',
        overOf(x) ? '是' : '',
      ]
    }),
    ['人数都是仿真估算，胡不归推演'],
  ]
    .map((r) => r.join('\t'))
    .join('\n')
}
