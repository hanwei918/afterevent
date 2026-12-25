/** 给人看的数字和名字，全站只用这一套 */
import { clock } from '../../engine/network.ts'

const coarse = (n: number): number =>
  n >= 10000
    ? Math.round(n / 100) * 100
    : n >= 1000
      ? Math.round(n / 50) * 50
      : n >= 20
        ? Math.round(n / 10) * 10
        : Math.round(n)
/** 约数：不假装精确 */
export const about = (n: number): string => coarse(n).toLocaleString('zh-CN')
/** 多了几个人、少了几个人，都拿写出来的那两个约数相减：读的人自己减一遍，对得上。全站的差值只用这一个 */
export const gap = (from: number, to: number): number => coarse(to) - coarse(from)
export const lessOf = (from: number, to: number): string => gap(to, from).toLocaleString('zh-CN')
/** 「四成」「 43% 」 */
export const shareText = (x: number): string =>
  Math.abs(x * 10 - Math.round(x * 10)) < 0.001 && x < 1
    ? `${'零一二三四五六七八九'[Math.round(x * 10)]}成`
    : ` ${Math.round(x * 100)}% `
/** 首屏第二句：再晚十分钟，多多少人。add 用上面的 gap 算。more 是再晚二十分钟多多少：后十分钟比前十分钟凶一倍以上才说。fixed 是已经派了车：当晚临时拖，车不改派，和「怎么办」里按新时刻重排的不是一回事 */
export const tenText = (add: number, fixed = false, more?: number | null, hold?: number | null): string =>
  heldMore(add, hold)
    ? `${fixed ? '临时再晚 10 分钟、车不改派' : '再晚 10 分钟散场'}，多 ${add.toLocaleString('zh-CN')} 人；地铁不肯多撑 10 分钟，就多 ${hold!.toLocaleString('zh-CN')} 人。`
    : add < 30
      ? '再晚 10 分钟，人数基本不变。'
      : `${fixed ? '临时再晚 10 分钟、车不改派' : '再晚 10 分钟散场'}，还会多 ${add.toLocaleString('zh-CN')} 人${
          more != null && more > add * 3 ? `；晚 20 分钟，多 ${more.toLocaleString('zh-CN')} 人` : ''
        }。`
/** 手机上收成一行的说法 */
export const tenShort = (add: number, fixed = false, more?: number | null, hold?: number | null): string =>
  heldMore(add, hold)
    ? `再晚 10 分钟多 ${add.toLocaleString('zh-CN')}，地铁不多撑就多 ${hold!.toLocaleString('zh-CN')} 人`
    : add < 30 || fixed || more == null || more <= add * 3
      ? tenText(add, fixed)
      : `再晚 10 分钟多 ${add.toLocaleString('zh-CN')} 人，晚 20 分钟多 ${more.toLocaleString('zh-CN')} 人`
/** 晚散 10 分钟，平常说的是地铁的加密也跟着多撑 10 分钟；加密仍照原来的钟点收，多得多才另说。hold 是那样多几个人 */
const heldMore = (add: number, hold?: number | null): boolean =>
  hold != null && add >= 0 && hold - add >= 300 && hold >= add * 1.5
/** 下雨天每分钟走几米。北京市地方标准里大场馆集中退场的步速；平时按 DEFAULTS.pace。是假设 */
export const RAIN = 46
/** 标题下面唯一的一行小字。大字怎么来的、按什么前提，点开这一行再说，见 Why.tsx */
/** 赶不上的人分两类：走出场馆时就已经没车，和还有车、排队排过了末班。人太少不分 */
export function whyText(all: number, late: number): string | null {
  if (all < 100) return null
  const queue = all - late
  if (queue < all * 0.05) return '都是走出场馆时就已经没车'
  if (late < all * 0.05) return '走出场馆时都还有车，是排队排过了末班'
  return queue >= late
    ? `约 ${about(queue)} 人出来时还有车，是排队排过了末班`
    : `约 ${about(late)} 人出来就没车了，约 ${about(queue)} 人是排队排过了末班`
}
/** 怎么算到家。首屏的说明、协调会单和「谁赶不上」是同一个口径 */
export const homeText = (km: number): string =>
  `能坐到离家最近那一站 ${km} 公里以内的，都算能到家，最后一段走路、骑车或短途打车`
export const bandText = (r: { low: number; high: number; mid?: number | null } | null): string =>
  !r
    ? '仿真估算，范围正在算'
    : r.high < 10
      ? '仿真估算，八成情形几乎都赶得上'
      : `仿真估算，八成在 ${about(r.low)} 到 ${about(r.high)} 人之间${r.mid != null ? `，正中约 ${about(r.mid)}` : ''}`
/** 放不下时从句号后面折，不把一个词劈成两行 */
export const cut = (t: string): string[] => {
  const at = /[人上算\d]。(?=仿)|人，(?=约)|人；(?=[晚地])/.exec(t)
  return at ? [t.slice(0, at.index + 2), t.slice(at.index + 2)] : [t]
}
/** 对策让赶不上的人明显变多：加一两列空车时人会往这一站挤，可能比不做还差 */
export const worse = (before: number, now: number): boolean => now - before >= Math.max(20, before * 0.02)
/** 「8号线」→「8 号线」，「S1线」→「S1 线」，「亦庄T1线」→「亦庄 T1 线」。只管显示，查线名、站名仍用数据里的原名 */
export const lineText = (n: string): string =>
  n
    .replace(/^(\d+)号线/, '$1 号线')
    .replace(/^([\u4e00-\u9fa5]*)([A-Z]\d+)线/, (_, a, b) => `${a ? `${a} ` : ''}${b} 线`)
/** 接在中文后面的线名：数字、字母开头的前面空一格，「先延 8 号线」「先延亦庄线」 */
export const afterText = (n: string): string => lineText(n).replace(/^(?=[\dA-Z])/, ' ')
/** 大钟寺、木樨地各有两个站，分属两条线：「大钟寺(13号线)」→「大钟寺（13 号线）」 */
export const placeText = (n: string): string =>
  n.replace(/\((\d+)号线\)/, '（$1 号线）').replace(/^(\d+)号航站楼/, '$1 号航站楼')
/** 旁边已经写了线名时用：「大钟寺」 */
export const bareText = (n: string): string => n.replace(/\(.*\)|（.*）/g, '')
/** 「2026-12-31」→「12 月 31 日 周四」 */
export function dateText(d: string): string {
  const x = new Date(`${d}T12:00:00`)
  return `${x.getMonth() + 1} 月 ${x.getDate()} 日 周${'日一二三四五六'[x.getDay()]}`
}
/** 过了零点的时刻写明是次日 */
export const at = (t: number): string => (t >= 24 * 60 ? `次日 ${clock(t)}` : clock(t))
/** 中文和「8 号线」之间空一格。整张单子一起过一遍 */
export const tidy = <T>(x: T): T =>
  (typeof x === 'string'
    ? x.replace(/([\u4e00-\u9fa5])(\d+ 号|S\d)/g, '$1 $2').replace(/(\d+ 号线|\d 线)(?=\d)/g, '$1 ')
    : Array.isArray(x)
      ? x.map(tidy)
      : x && typeof x === 'object'
        ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, tidy(y)]))
        : x) as T

/** 线号小牌上写什么：8、10、S1，没有号的写两个字 */
export const lineTag = (n: string) =>
  /^([A-Z]?\d+)/.exec(n)?.[1] ??
  n
    .replace(/线$/, '')
    .replace(/^首都机场$/, '机场')
    .replace(/^大兴机场$/, '大兴')
    .slice(0, 2)
/** 这个底色上，字用深色才清楚 */
export const darkOn = (c: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 140
}
