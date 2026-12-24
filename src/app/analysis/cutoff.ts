/** 底线：散到几点，换哪组假设都有一成以上坐地铁的人赶不上。
 *  人数随假设能差几倍，这个时刻却站得住：规定只写「必要时」协调延时，没写什么时候算必要，散场晚过它就算 */
import { draws } from './doubt.ts'
import { bareOf, type Model, type Scenario } from '../state/scenario.ts'

/** 坐地铁的人里，几成赶不上就算出事。是我们定的，可以改 */
export const PART = 0.1
/** 这一组假设下，赶不上的还不到一成。曲线上那条带（ribbon.ts）也照它数，两处才不会各说各的 */
export const mild = (left: number, x: Pick<Scenario, 'attendance' | 'metroShare'>): boolean =>
  left < PART * x.attendance * x.metroShare
/** 每几分钟试一档；最早、最晚试到几点 */
export const STEP = 10
const FROM = 21 * 60,
  TO = 24 * 60
export interface Cutoff {
  /** 组组都有一成以上赶不上的最早一档；散到半夜都没有，是 null */
  at: number | null
  /** 换了几组假设 */
  n: number
}
/** tick：每算完一场让出一次，返回 true 就停下不算，结果是 undefined。
 *  从原定时刻往两头找：有一组还不到一成就换下一档，不必每档都算满 */
export async function cutoff(
  model: Model,
  s0: Scenario,
  n: number,
  tick: () => Promise<boolean>,
): Promise<Cutoff | null | undefined> {
  const s = bareOf(s0),
    ps = draws(s, n)
  // 上一档是哪组假设撑住的，下一档先问它，多半一下就知道
  let first = 0
  const all = async (end: number): Promise<boolean | undefined> => {
    for (let i = 0; i < n; i++) {
      const p = ps[(first + i) % n],
        x = { ...s, ...p, end }
      if (await tick()) return undefined
      if (mild(model.left(x), x)) {
        first = (first + i) % n
        return false
      }
    }
    return true
  }
  let at = Math.min(TO, Math.max(FROM, Math.ceil(s.end / STEP) * STEP)),
    ok = await all(at)
  if (ok === undefined) return undefined
  if (ok)
    while (at - STEP >= FROM) {
      const was = await all(at - STEP)
      if (was === undefined) return undefined
      if (!was) break
      at -= STEP
    }
  else
    for (;;) {
      if (at + STEP > TO) return { at: null, n }
      at += STEP
      ok = await all(at)
      if (ok === undefined) return undefined
      if (ok) break
    }
  return { at, n }
}
