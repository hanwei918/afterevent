/** 高德只拿来复核：有没有 Key、查成没查成，方案和人数都一样 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { makeContext } from '../src/node/context.ts'
import {
  examine,
  holds,
  MAX_ASK,
  recheckMore,
  recheckSay,
  reroute,
  whenSay,
  type Recheck,
} from '../src/amap/recheck.ts'
import { AmapError, type Drive } from '../src/amap/rest.ts'
import { handle } from '../src/app/state/worker.ts'
import type { Walked } from '../src/engine/walk.ts'

const until = async (f: () => boolean) => {
  for (let i = 0; i < 600 && !f(); i++) await new Promise((r) => setTimeout(r, 50))
  expect(f()).toBe(true)
}
const { model: m } = makeContext({})
/** 高德说每条路几分钟；ok 是前几条查得成，再往后回 bad 这个编号 */
const road = { min: 6, ok: Infinity, bad: '10044', asked: 0 }
const json = (j: unknown) => new Response(JSON.stringify(j))
const fake = async (u: string) => {
  if (!u.includes('driving')) return json({ status: '0', infocode: '20800', info: '' })
  if (++road.asked > road.ok) return json({ status: '0', infocode: road.bad, info: 'X' })
  return json({
    status: '1',
    route: {
      paths: [
        {
          distance: '9000',
          cost: { duration: String(road.min * 60) },
          steps: [
            {
              polyline: '116.4,39.9;116.5,39.9',
              tmcs: [
                { tmc_status: '畅通', tmc_distance: '3000', tmc_polyline: '116.4,39.9;116.42,39.9' },
                { tmc_status: '拥堵', tmc_distance: '1200', tmc_polyline: '116.42,39.9;116.45,39.9' },
              ],
            },
          ],
        },
      ],
    },
  })
}

describe('网页里', async () => {
  const store = await import('../src/app/state/store.ts'),
    live = await import('../src/app/live/live.ts')
  /** 没填 Key 时该是多少 */
  const left = () => m.solve({ ...store.scenario.value, rev: undefined }).stranded
  const go = async (buses: number, extra = {}) => {
    store.set({ buses, ...extra })
    await until(() => !store.busy.value && store.after.value?.scenario.buses === buses)
  }
  const now = () => store.after.value!.totals.strandedAll
  beforeAll(async () => {
    vi.stubGlobal('fetch', fake)
    await store.boot(m.packs)
    live.config.value = { webKey: 'k123456' }
    live.startLive()
    await until(() => !!store.base.value && !store.busy.value)
  })
  it('第 5 次驾车回 10044：数字和没填 Key 一样，路线不留半套，原因写清楚，之后不再自动问', async () => {
    road.ok = 4
    await go(45, { busStops: 8 })
    await until(() => road.asked >= 5)
    await until(() => !live.recheck.value?.busy)
    expect(now()).toBe(left())
    await go(40)
    await new Promise((r) => setTimeout(r, 1500))
    expect(now()).toBe(left())
    expect(road.asked).toBe(5)
    expect(live.link.value).toMatchObject({ on: 'bad', trouble: 'quota', why: '高德账号今天的额度用完了' })
    expect(live.recheck.value).toMatchObject({ busy: false, why: '高德账号今天的额度用完了' })
    expect(live.routes.value.size).toBe(0)
    expect(live.driveSay(store.scenario.value, [])).toBe('单程时间按距离估，不是实时路况。高德这次没查成，没有复核')
  }, 60000)
  it('点「再查一次」：接着查，查齐了给出结论，人数还是原来的', async () => {
    road.ok = Infinity
    road.min = 70
    const was = now()
    live.redo()
    await until(() => !!live.looked.value?.r && !live.looked.value.busy)
    const r = live.looked.value!.r!
    expect(live.link.value).toEqual({ on: 'ok' })
    expect(now()).toBe(was)
    expect(r.plan).toBe(was)
    expect(r.left).toBeGreaterThan(was)
    expect(r.late).toBeGreaterThan(0)
    expect(r.asked).toHaveLength(store.after.value!.shuttle!.stops.length)
    expect(live.routes.value.size).toBe(r.asked.length)
    expect(live.roads.value.get(r.asked[0])!.map((x) => x.level)).toEqual([1, 3])
    expect(live.jam.value!.km).toBe(1.2)
    expect(live.lookedSay.value!.head).toMatch(
      /^按高德 \d\d:\d\d 的路况，同一套方案剩约 [\d,]+ 人，有 \d+ 班到站时接不上末班$/,
    )
  }, 60000)
  it('按这个路况重排，再回到原来的方案：数字一个不差；改了设定，重排的就不作数', async () => {
    const was = now(),
      t = left()
    await live.replan()
    await until(
      () => !store.busy.value && !!live.replanned.value && store.after.value!.scenario.rev === store.scenario.value.rev,
    )
    expect(store.driveSource.value).toBe('amap')
    expect(now()).not.toBe(was)
    expect(
      live.driveSay(
        store.scenario.value,
        store.after.value!.shuttle!.stops.map((x) => x.stop),
      ),
    ).toContain('的路况重排的')
    live.backToPlan()
    await until(() => !store.busy.value && store.after.value!.scenario.rev === store.scenario.value.rev)
    expect(now()).toBe(was)
    expect(was).toBe(t)
    expect(live.replanned.value).toBeNull()
    await live.replan()
    await until(() => !store.busy.value && !!live.replanned.value)
    await go(20)
    expect(live.replanned.value).toBeNull()
    expect(store.driveSource.value).toBe('estimate')
    expect(now()).toBe(left())
  }, 60000)
  it('查到一半撤了车，或者拿掉 Key：不留尾巴', async () => {
    await go(33)
    store.set({ buses: 0 })
    await until(() => live.recheck.value === null)
    expect(live.routes.value.size).toBe(0)
    await go(20)
    live.config.value = {}
    expect(live.link.value).toEqual({ on: 'off' })
    expect(live.recheck.value).toBeNull()
    expect(now()).toBe(left())
    expect(live.driveSay(store.scenario.value, [])).toBe('单程时间按距离估，不是实时路况')
  }, 60000)
})

describe('走一遍', async () => {
  const s = { ...makeContext({}).event, buses: 45, busStops: 12 },
    whole = m.solve(s),
    plan = whole.shuttle!,
    left = whole.stranded
  const run = async (job: any) => (await handle(1, job, 'walk-test', () => {})) as Walked[] | null
  const est = (stop: number): Drive => ({
    minutes: plan.stops.find((x) => x.stop === stop)?.driveMin ?? 12,
    km: 9,
    path: [],
    toll: 0,
    roads: [],
    at: Date.now(),
  })
  beforeAll(async () => {
    await handle(0, { kind: 'init', packs: m.packs }, 'init', () => {})
  })
  it('照我们估的时间走，一个人也不多；慢得越多，剩的越多', async () => {
    const got = await Promise.all(
      [1, 1.5, 3].map((k) =>
        run({
          kind: 'walk',
          scenario: s,
          runs: plan.runs,
          minutes: plan.stops.map((x) => [x.stop, x.driveMin]),
          slow: [k],
        }),
      ),
    )
    const [a, b, c] = got.map((x) => x![0])
    expect(a).toMatchObject({ late: 0, lost: 0, behind: 0, runs: plan.runs.length })
    expect(b.lost).toBeGreaterThanOrEqual(a.lost)
    expect(c.lost).toBeGreaterThan(b.lost)
    expect(c.behind).toBeGreaterThan(0)
    expect(c.by.reduce((x, y) => x + y.lost, 0)).toBeCloseTo(c.lost)
    expect(c.by.reduce((x, y) => x + y.runs, 0)).toBe(c.late)
    expect(c.lost).toBeLessThanOrEqual(plan.riders + 1e-6)
  })
  it('只查班次最多的 8 个去处；高德没给路线的仍按我们估的', async () => {
    const asked: number[] = [],
      skip = plan.stops[0].stop,
      wide = {
        runs: plan.runs,
        stops: [...plan.stops, ...[1, 2, 3].map((k) => ({ stop: 300 + k, driveMin: 12, runs: 0, first: 1400 }))],
      }
    const { r } = (await examine({
      s,
      left,
      plan: wide,
      run,
      now: () => 22 * 60 + 41,
      drive: async (x) => {
        asked.push(x)
        return x === skip ? null : est(x)
      },
    }))!
    expect(asked).toHaveLength(MAX_ASK)
    expect(r).toMatchObject({ late: 0, none: [skip], more: wide.stops.length - MAX_ASK })
    expect(Math.abs(r.diff)).toBeLessThan(1e-9)
    expect(r.left).toBe(r.plan)
  })
  it('有一条没查成，整个不算', async () => {
    let n = 0
    await expect(
      examine({
        s,
        plan,
        run,
        left,
        now: () => 0,
        drive: async (x) => {
          if (++n > 4) throw new AmapError('10003', '')
          return est(x)
        },
      }),
    ).rejects.toThrow('今天的额度用完了')
    await expect(examine({ s, plan, run, left, now: () => 0, drive: async () => null })).rejects.toThrow('规划不出')
  })
})

describe('按路况重排', async () => {
  const s = { ...makeContext({}).event, end: 1310, buses: 20 },
    plan = m.solve(s).shuttle!,
    first = plan.stops.map((x) => x.stop),
    run = async (job: any) => (await handle(1, job, 'reroute-test', () => {})) as any
  beforeAll(async () => {
    await handle(0, { kind: 'init', packs: m.packs }, 'init', () => {})
  })
  it('原来的去处堵死了就换；车还是那么多，换到的每一站都真查过', async () => {
    const known = new Map<number, Drive | null>(),
      drive = async (stop: number) => {
        known.set(stop, {
          minutes: first.slice(1).includes(stop) ? 70 : 20,
          km: 9,
          path: [],
          toll: 0,
          roads: [],
          at: Date.now(),
        })
      }
    const x = (await reroute({ s, model: m, first, known, drive, run }))!
    expect(x.stops.every((y) => known.has(y))).toBe(true)
    expect(x.stops.filter((y) => first.slice(1).includes(y)).length).toBeLessThan(first.length - 1)
    expect(x.plan!.map((y) => y.stop)).toEqual(x.stops)
    expect(x.slow).toBeGreaterThanOrEqual(x.left)
  })
  it('一条路都没查到，直说；中途作废，不出结果', async () => {
    const known = new Map<number, Drive | null>()
    await expect(
      reroute({ s, model: m, first, known, run, drive: async (x) => void known.set(x, null) }),
    ).rejects.toThrow('没给出')
    const d = { minutes: 20, km: 9, path: [], toll: 0, roads: [], at: 0 }
    expect(
      await reroute({ s, model: m, first, known, run, drive: async (x) => void known.set(x, d), gone: () => true }),
    ).toBeNull()
  })
  it('此刻少得多、路上再慢一半也少得多，才劝人换', () => {
    const r = { left: 1000, slow: { left: 1300 } } as Recheck
    expect(holds(r, { stops: [], left: 800, slow: 1100 })).toBe(true)
    expect(holds(r, { stops: [], left: 800, slow: 1290 })).toBe(false)
    expect(holds(r, { stops: [], left: 980, slow: 1000 })).toBe(false)
  })
})

describe('怎么说', () => {
  const r: Recheck = {
    at: 22 * 60 + 41,
    first: 22 * 60 + 10,
    runs: 59,
    plan: 1000,
    left: 1152,
    late: 3,
    by: [{ stop: 7, runs: 3, lost: 152 }],
    slow: { left: 2400, late: 20 },
    diff: -9.2,
    asked: [7, 8],
    none: [],
    more: 0,
    jam: { stop: 7, km: 1.24 },
    far: false,
    otherDay: false,
  }
  const name = (x: number) => ({ 7: '草桥', 8: '天通苑' })[x]!
  it('结论一句话', () => {
    expect(recheckSay(r)).toBe('按高德 22:41 的路况，同一套方案剩约 1,150 人，有 3 班到站时接不上末班')
    expect(recheckSay({ ...r, late: 0, left: 1000, by: [] })).toBe(
      '按高德 22:41 的路况，同一套方案仍剩约 1,000 人，59 班都能把人送到家',
    )
    expect(recheckMore(r, name)).toEqual([
      '接不上的是去草桥的 3 班约 150 人。',
      '这几条路，高德平均比我们估的快 9 分钟。',
      '最堵的一段约 1.2 公里，在去草桥的路上。',
      '路上再慢一半，剩约 2,400 人，有 20 班接不上。',
    ])
  })
  it('查的时候离散场太远，要说清楚', () => {
    expect(whenSay(r)).toBe('')
    expect(whenSay({ ...r, at: 646, far: true })).toBe(
      '这是 10:46 的路况，散场时会不一样，定稿前请在同一个星期几的 22 点前后重查。',
    )
    expect(whenSay({ ...r, otherDay: true })).toContain('同一个星期几')
  })
})
