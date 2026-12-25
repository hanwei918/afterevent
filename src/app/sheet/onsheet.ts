/** 单子上要写、又是别处查来的几样：高德路况复核的结论、剩下的人怎么回、各站离得最近的口、单价。
 *  只收我们自己算出来的数、查的时刻和名字，高德给的分钟数和路线不进单子。没接高德、没查到、查的不是这一套安排，都是空的 */
import { doors } from '../live/doors.ts'
import { rideHome } from '../live/after.ts'
import { looked, nightKey, planKey, replanned, yardNow } from '../live/recheck.ts'
import { skirt } from '../live/skirt.ts'
import { model, scenario } from '../state/store.ts'
import type { Check, Extra } from './runsheet.ts'
import type { Recheck } from '../../amap/recheck.ts'
import type { View } from '../state/view.ts'
import { placeText } from '../text/text.ts'

/** 首班和查的时刻差这么多分钟以上，路况就不是一回事了；和复核那边一个口径 */
const FAR = 120
const away = (a: number, b: number) => {
  const d = Math.abs((a % 1440) - (b % 1440))
  return Math.min(d, 1440 - d) >= FAR
}

/** 高德复核过的写复核的结论；已经按路况重排过的，写重排以后的 */
export function checkOf(
  v: View,
  o: {
    look?: Recheck | null
    redo?: { at: number } | null
    yard?: { name: string } | null
    name: (stop: number) => string
  },
): Check | null {
  const sh = v.shuttle
  if (!sh?.stops.length) return null
  const from = o.yard?.name ?? null
  if (o.redo)
    return {
      at: o.redo.at,
      left: v.totals.strandedAll,
      runs: sh.stops.reduce((n, x) => n + x.runs, 0),
      late: 0,
      by: [],
      from,
      off: away(o.redo.at, Math.min(...sh.stops.map((x) => x.first))),
      redone: true,
    }
  const r = o.look
  return r
    ? {
        at: r.at,
        left: r.left,
        runs: r.runs,
        late: r.late,
        by: r.by.map((x) => ({ stop: placeText(o.name(x.stop)), at: x.at ?? [], lost: x.lost })),
        from,
        off: r.far || r.otherDay,
      }
    : null
}

/** 眼前这一场，单子上能写的几样 */
export function onSheet(v: View): Pick<Extra, 'check' | 'around' | 'ride' | 'mouths' | 'fee'> {
  const s = v.scenario,
    S = model.packs.networks[s.service].stations,
    re = replanned.value,
    ride = rideHome.value,
    near = doors.value,
    { name, busYuan, crewYuan, cabBays, cabMin } = scenario.value
  return {
    check: checkOf(v, {
      look: looked.value?.r,
      redo: re?.of === planKey(s) ? re : null,
      yard: yardNow.value,
      name: (stop) => S[stop].n,
    }),
    around:
      skirt.value?.of === planKey(s)
        ? skirt.value.cross.map((x) => ({ stop: placeText(S[x.stop].n), via: x.via }))
        : [],
    ride: ride?.of === nightKey(v) ? { at: ride.at, say: ride.say } : null,
    mouths: near?.venue === s.venue ? near.of : null,
    fee: { name, busYuan, crewYuan, cabBays, cabMin },
  }
}
