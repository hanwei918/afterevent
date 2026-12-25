/** 命令行和 MCP Server 共用：装数据、准备推演环境 */
import weekday from '../../data/packs/network-weekday.json' with { type: 'json' }
import weekend from '../../data/packs/network-weekend.json' with { type: 'json' }
import venues from '../../data/app/venues.json' with { type: 'json' }
import places from '../../data/app/places.json' with { type: 'json' }
import people from '../../data/app/people.json' with { type: 'json' }
import { DEFAULTS, Model, typical, type Packs, type Scenario } from '../app/state/scenario.ts'
import { handle, type Job } from '../app/state/worker.ts'
import type { View } from '../app/state/view.ts'
import type { Walked } from '../engine/walk.ts'
import { clock as hm } from '../engine/network.ts'
import { about, lessOf, placeText } from '../app/text/text.ts'
import { AmapRest, type Drive, type LngLat } from '../amap/rest.ts'
import { amapMcp } from '../amap/mcp.ts'
import { dateFor } from '../amap/date.ts'
import { heldSay, verify } from '../amap/verify.ts'
import { detours, type Detour } from '../amap/detour.ts'
import { crowdWays, type WalkPart } from '../amap/skirt.ts'
import { startSay } from '../amap/parking.ts'
import { examine, holds, recheckMore, recheckSay, reroute, whenSay, type Trial } from '../amap/recheck.ts'
import { beijing, type Ctx } from '../agent/tools.ts'
import { yardFor } from '../agent/yard.ts'

const lanes = new Map<string, Promise<unknown>>()
export function makeContext(env: Record<string, string | undefined> = process.env): Ctx {
  const packs = {
    networks: { weekday, weekend },
    // 用到别处当场馆时会往后添，各拿各的一份
    venues: [...venues],
    places: places.list,
    population: (people as any).population,
    hotels: (people as any).hotels,
    district: (people as any).district,
  } as unknown as Packs
  const v = packs.venues[0],
    key = env.AMAP_WEB_KEY?.trim()
  const event: Scenario = { ...DEFAULTS, venue: v.id, ...typical(v) }
  let seq = 0
  const ready = handle(++seq, { kind: 'init', packs }, 'init', () => {})
  const c: Ctx = {
    model: new Model(packs),
    event,
    run: async <T>(job: Job, channel: string) => {
      await ready
      // 同一个通道来了新的，先前那次会作废：几处一起问的，排着队算
      const turn = (lanes.get(channel) ?? Promise.resolve()).then(() => handle(++seq, job, channel, () => {}))
      lanes.set(
        channel,
        turn.catch(() => {}),
      )
      return (await turn) as T
    },
    rest: key ? new AmapRest(key) : null,
    mcp: key ? amapMcp(key) : null,
    hint: '设置环境变量 AMAP_WEB_KEY，填高德「Web 服务」Key',
  }
  c.refine = refiner()
  c.detour = detourer()
  c.earlier = asker()
  return c
}

/** 哪几条接驳线要穿过散场人流。人走的路从场馆中心往周边各站量，车从上客点起步；同一套安排二十分钟内不重查 */
function detourer(): NonNullable<Ctx['detour']> {
  const known = new Map<string, { at: number; r: Detour[] }>()
  return async (s, c) => {
    if (!c.rest || !(s.buses > 0)) return null
    const id = JSON.stringify({ ...s, rev: 0 }),
      had = known.get(id)
    if (had && Date.now() - had.at < 20 * 60e3) return had.r
    const plan = (await c.run<View>({ kind: 'solve', scenario: s }, 'detour')).shuttle
    if (!plan) return null
    const rest = c.rest,
      v = c.model.venue(s.venue),
      S = c.model.packs.networks[s.service].stations,
      from =
        s.pickup ?? (await yardFor(rest, v, s, () => c.log?.('高德 Web 服务', 'place/around', { near: v.name }))) ?? v,
      at: LngLat = [from.lng, from.lat],
      to = (x: number): LngLat => [S[x].x!, S[x].y!],
      walks: WalkPart[][] = [],
      drives: [number, Drive][] = []
    for (const a of v.access) {
      const x = S.find((y) => y.n === a.station)
      if (x?.x == null) continue
      c.log?.('高德 Web 服务', 'direction/walking', { to: a.station })
      walks.push((await rest.walk([v.lng, v.lat], [x.x, x.y!])).parts)
    }
    for (const { stop } of plan.stops) {
      c.log?.('高德 Web 服务', 'direction/driving', { to: S[stop].n })
      drives.push([stop, await rest.drive(at, to(stop))])
    }
    const r = await detours(rest, at, crowdWays(walks), drives, to)
    known.set(id, { at: Date.now(), r })
    return r
  }
}

/** 查一个片区最晚几点走时，顺手请高德按同一天倒推一遍，更早就照它。同一场同一个片区二十分钟内不重查；查不成就用自己算的 */
function asker(): NonNullable<Ctx['earlier']> {
  const known = new Map<string, { at: number; t: number | string | null }>()
  return async (d, v, c) => {
    const s = v.scenario
    // 有公告、延了时的场次，高德不知道，不能拿来往早里改
    if (!c.rest || s.notice?.length || s.specials > 0 || Object.values(s.extend).some((x) => x > 0)) return null
    const { date } = dateFor(s, c.today?.() ?? new Date()),
      key = JSON.stringify([d, date, s.venue, s.end, s.service, s.closed, s.walks, s.pace]),
      had = known.get(key)
    if (had && Date.now() - had.at < 20 * 60e3) return had.t
    c.log?.('高德 Web 服务', 'direction/transit/integrated', {
      to: c.model.packs.networks[s.service].stations[d].n,
      date,
    })
    const r = await verify(c.rest, c.model, s, d, v.cliffExit[d], date).catch(() => null),
      t =
        r?.exit != null && r.amap != null && r.ours > r.amap
          ? r.exit
          : r
            ? heldSay(r.amap == null || r.ours < 0 ? null : Math.round(r.amap - r.ours))
            : null
    if (r) known.set(key, { at: Date.now(), t })
    return t
  }
}

/** 方案一律按距离估的行车时间排，接没接高德都一样；接了高德，就把同一张发车表放进高德此刻的行车时间里走一遍，附一句结论。
 *  查过的路二十分钟内不再查。只留在内存里 */
export function refiner(): NonNullable<Ctx['refine']> {
  const known = new Map<string, Map<number, { at: number; d: Drive | null }>>(),
    KEEP = 20 * 60e3
  return async (s, c, full) => {
    const est = '单程时间按距离估算，不是实时路况。'
    if (!c.rest || !(s.buses > 0)) return est
    const v = c.model.venue(s.venue),
      S = c.model.packs.networks[s.service].stations
    // 上客点没定的，先从场馆边上高德写明是地面的停车场起步。没找到、搜索这一样没开通，都不耽误复核：从场馆正中间算，照实说
    const yard = s.pickup
        ? null
        : await yardFor(c.rest, v, s, () => c.log?.('高德 Web 服务', 'place/around', { near: v.name })),
      from = s.pickup ?? yard ?? v,
      at: LngLat = [from.lng, from.lat],
      m = known.get(at.join()) ?? new Map()
    known.set(at.join(), m)
    const view = await c.run<View>({ kind: 'solve', scenario: s }, 'refine'),
      plan = view.shuttle
    if (!plan) return est
    const near = new Map<number, Drive | null>(),
      drive = async (stop: number) => {
        const had = m.get(stop)
        if (had && Date.now() - had.at < KEEP) {
          near.set(stop, had.d)
          return had.d
        }
        c.log?.('高德 Web 服务', 'direction/driving', { to: S[stop].n })
        const d = await c.rest!.drive(at, [S[stop].x!, S[stop].y!]).catch((e) => {
          // 只有「这条路算不出来」才跳过，Key 不对、额度用完就不再一条条试
          if (!/^208/.test(String((e as { code?: string }).code ?? ''))) throw e
          return null
        })
        m.set(stop, { at: Date.now(), d })
        near.set(stop, d)
        return d
      }
    const out = await examine({
      s,
      plan,
      left: view.totals.strandedAll,
      now: () => beijing(c.today?.() ?? new Date()),
      run: (job) => c.run<Walked[] | null>(job, 'walk'),
      drive,
    })
    // 有班次接不上：再试排一次，同样的车换几个去处能不能多送人
    const road = out?.r.late
        ? await reroute({
            s,
            model: c.model,
            first: plan.stops.map((x) => x.stop),
            known: near,
            drive,
            run: (job) => c.run<Trial | null>(job, 'reroute'),
          }).catch(() => null)
        : null,
      name = (x: number) => placeText(S[x].n),
      swap = !road
        ? ''
        : holds(out!.r, road)
          ? `按这个路况重排，同样 ${s.buses} 辆车能降到约 ${about(road.left)} 人，路上再慢一半也比原来的少约 ${lessOf(out!.r.slow.left, road.slow)} 人：${(road.plan ?? []).map((x) => `${name(x.stop)} ${x.runs} 班（${hm(x.first)} 到 ${hm(x.last)}）`).join('、')}。发车表没有改，换不换由你定。`
          : '试排过，换去处也稳不住，先不改。'
    return out
      ? `${recheckSay(out.r)}。${full ? recheckMore(out.r, (x) => S[x].n).join('') : ''}${swap}${whenSay(out.r)}${s.pickup ? '' : `${startSay(yard)}。`}`
      : est
  }
}
