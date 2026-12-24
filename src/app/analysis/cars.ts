/** 拿掉高德千舆，会不会派错车：同样提前散场、同样的目标，站口不照千舆定，算出来几辆就够；
 *  照千舆再算，这几辆其实剩多少人，要几辆才够。两边答案一样就不说 */
import { bareOf, endEarly, type Model, type Scenario } from '../state/scenario.ts'
import { SOONEST } from './moves.ts'
import { TUNED, tunedOf } from './dense.ts'

/** 先试提前 10 分钟；这一档两边答案一样，再试不提前、提前 20 分钟 */
const EARLY = [10, 0, 20],
  STEP = 5,
  MOST = 60
export interface Cars {
  early: number
  target: number
  /** 不照千舆：最少派几辆算出来够，算出来剩多少人 */
  buses: number
  told: number
  /** 照千舆：同样这几辆，其实剩多少人 */
  real: number
  /** 照千舆最少要几辆，剩多少人；派到 60 辆也不够是 null */
  need: { buses: number; left: number } | null
}
/** 打开网页的那一场（鸟巢周末 6 万人、22:00）先算好放在这里，首屏不用等。tests/used.test.ts 会重算 */
export const CARS_FIRST: Cars = {
  early: 10,
  target: 1200,
  buses: 10,
  told: 1075,
  real: 1345,
  need: { buses: 15, left: 1035 },
}
/** 打开网页的那一场换 n 组假设，不照千舆会少派车的有几组。算一遍要三四分钟，2026-12-24 算的 */
export const CARS_SWAY = { n: 48, less: 9 }
/** 同样这 48 组，不照千舆会少算 50 人以上的有几组，最多少算多少人；只有一组反过来，多算 45 人 */
export const LESS_SWAY = { n: 48, less: 21, most: 1950 }
/** 少派几辆；派到 60 辆也不够时，至少少派这么多 */
export const short = (c: Cars): number => (c.need?.buses ?? MOST) - c.buses
/** 附近照千舆定过的站口，换回一般车站的速度 */
export const untuned = (model: Model, s: Scenario): Scenario => ({
  ...s,
  gateTo: { ...s.gateTo, ...Object.fromEntries(tunedOf(model, s).map((x) => [x, TUNED[x]])) },
})

/** tick：每算完一个数让出一次，返回 true 就停下不算。附近没有照千舆定过的站口，或者两边答案一样，是 null */
export async function cars(
  model: Model,
  s0: Scenario,
  target: number,
  tick: () => Promise<boolean>,
): Promise<Cars | null> {
  if (!tunedOf(model, s0).length) return null
  const bare = bareOf(s0)
  for (const early of EARLY) {
    if (early && bare.end - early < SOONEST) continue
    const s: Scenario = { ...bare, ...endEarly(bare, early) }
    for (let b = 0; b <= MOST; b += STEP) {
      const told = model.left(untuned(model, { ...s, buses: b }))
      if (await tick()) return null
      if (told > target) continue
      const real = model.left({ ...s, buses: b })
      if (await tick()) return null
      if (real <= target) break
      for (let k = b + STEP; k <= MOST; k += STEP) {
        const left = model.left({ ...s, buses: k })
        if (await tick()) return null
        if (left <= target) return { early, target, buses: b, told, real, need: { buses: k, left } }
      }
      return { early, target, buses: b, told, real, need: null }
    }
  }
  return null
}
