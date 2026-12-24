/** 上客点定了以后，从各个检票口走过去约几分钟。人点了才量，结果只放在内存里 */
import { computed, signal } from '@preact/signals'
import type { AmapRest, LngLat } from '../../amap/rest.ts'
import { distKm } from '../../engine/plans.ts'
import { amapRest, dropped, hopeless } from './amap.ts'
import { pickupBlind } from './live.ts'
import { model, scenario } from '../state/store.ts'

export interface Way {
  minutes: number
  path: LngLat[]
  /** 高德没量成，按直线的 1.3 倍估 */ guess: boolean
}
export interface Approach {
  to: LngLat
  /** 从检票口量的；高德没标检票口的场馆，从正中间量 */ gates: boolean
  ways: Way[]
}
/** 最多量几处检票口；离得很近的几处算一处 */
const MOST = 4
const SAME = 0.05
const km = (a: LngLat, b: LngLat) => distKm(a[0], a[1], b[0], b[1])

/** 从一堆搜到的地方里挑检票口：名字里写着，离场馆 700 米以内；地铁站里的不算 */
export function gatesOf(list: { name: string; at: LngLat }[], venue: LngLat): LngLat[] {
  const out: LngLat[] = []
  for (const p of list)
    if (
      /检票口/.test(p.name) &&
      !/站|地铁/.test(p.name) &&
      km(p.at, venue) < 0.7 &&
      out.every((q) => km(p.at, q) > SAME)
    )
      out.push(p.at)
  return out.slice(0, MOST)
}
/** 没接高德、额度用完，都退回直线估，照实标明 */
export async function measure(
  api: AmapRest | null,
  venue: LngLat,
  to: LngLat,
  pace: number,
  name = '',
): Promise<Approach> {
  const list = await (api?.around(venue, '', 800, undefined, 1, `${name}检票口`) ?? Promise.resolve([])).catch((e) => {
      if (dropped(e)) throw e
      return []
    }),
    found = gatesOf(list, venue),
    ways: Way[] = []
  let down = !api
  for (const from of found.length ? found : [venue]) {
    const w = down
      ? null
      : await api!.walk(from, to).catch((e) => {
          if (dropped(e)) throw e
          if (hopeless(e)) down = true
          return null
        })
    ways.push({
      minutes: Math.max(1, Math.round((w ? w.meters : km(from, to) * 1300) / pace)),
      // 高德的路停在路边，两头接到检票口和上客点
      path: w ? [from, ...w.path, to] : [from, to],
      guess: !w,
    })
  }
  return { to, gates: found.length > 0, ways }
}

const done = signal<Map<string, Approach>>(new Map())
export const approaching = signal(false)
const keyNow = (): string | null => {
  const s = scenario.value
  return s.pickup && !pickupBlind(s) ? [s.venue, s.pickup.lng, s.pickup.lat, s.pace].join('|') : null
}
/** 眼前这个上客点量过的；换了上客点就是 null */
export const approachNow = computed(() => done.value.get(keyNow() ?? '') ?? null)
/** 量一遍，量过的不再量。回 false 是没量成，或者中途换了上客点 */
export async function findApproach(): Promise<boolean> {
  const s = scenario.peek(),
    key = keyNow()
  if (!key || approaching.peek()) return false
  if (done.peek().has(key)) return true
  const v = model.venue(s.venue)
  approaching.value = true
  try {
    const x = await measure(amapRest(), [v.lng, v.lat], [s.pickup!.lng!, s.pickup!.lat!], s.pace, v.name)
    done.value = new Map(done.peek()).set(key, x)
    return keyNow() === key
  } catch {
    return false
  } finally {
    approaching.value = false
  }
}
/** 「从 4 处检票口走过去约 5 到 9 分钟」 */
export function approachSay(x: Approach): string {
  const ms = x.ways.map((w) => w.minutes),
    [a, b] = [Math.min(...ms), Math.max(...ms)]
  return `从${x.gates ? ` ${ms.length} 处检票口` : '场馆正中间'}走过去约 ${a === b ? a : `${a} 到 ${b}`} 分钟`
}
/** 路程怎么来的 */
export function approachFrom(x: Approach): string {
  const n = x.ways.filter((w) => w.guess).length
  return n === 0
    ? '路程是高德量的，按散场时走路的速度折成分钟'
    : n === x.ways.length
      ? '高德没量，路程按直线的 1.3 倍估'
      : '实线是高德量的，虚线按直线的 1.3 倍估'
}
