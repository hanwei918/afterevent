import { describe, expect, it } from 'vitest'
import { buildNetwork, clock, unpackTrips, type Trip } from '../src/engine/network.ts'
import { NEVER, routeTo, scanFrom } from '../src/engine/scan.ts'
import { buildPlans, distKm, footLinks } from '../src/engine/plans.ts'
import { clearance, exitShare, simulate, type CrowdParams } from '../src/engine/crowd.ts'
import { extendTrips, MIN_GAP, thicken, planShuttles, SHUTTLE_DEFAULT } from '../src/engine/levers.ts'
import { A, B, C, D, E, H, toyPack } from './toy.ts'

const net = () => buildNetwork(toyPack())
const P: CrowdParams = { attendance: 1000, metroShare: 1, end: H(21, 40), clearMin: 20, earlyShare: 0, baseLoad: 0 }
const w = (...pairs: [number, number][]) => {
  const v = new Float64Array(5)
  for (const [i, x] of pairs) v[i] = x
  return v
}

describe('逐班扫描', () => {
  it('赶上换乘和赶不上换乘差一分钟', () => {
    const n = net()
    // 22:10 上车，22:15 到 B，换乘 3 分钟，22:18 刚好
    expect(scanFrom(n, [{ station: A, at: H(22, 10) }]).arrive[D]).toBe(H(22, 28))
    // 22:11 只能坐 22:20，22:25 到 B，22:28 才到站台，22:26 已走
    expect(scanFrom(n, [{ station: A, at: H(22, 11) }]).arrive[D]).toBe(NEVER)
    expect(scanFrom(n, [{ station: A, at: H(22, 11) }]).arrive[C]).toBe(H(22, 30))
  })
  it('回溯路线首尾相接、时刻递增', () => {
    const r = routeTo(net(), [{ station: A, at: H(22, 1) }], D)!
    expect(r.legs.map((l) => [l.from, l.to, clock(l.dep), clock(l.arr)])).toEqual([
      [A, B, '22:10', '22:15'],
      [B, D, '22:18', '22:28'],
    ])
  })
  it('末班断点：最晚进站时刻', () => {
    const p = buildPlans(net(), [A], { t0: H(21, 30), foot: [] })
    expect(clock(p.stations[0].cliff[D])).toBe('22:10')
    expect(clock(p.stations[0].cliff[C])).toBe('22:20')
    expect(p.stations[0].cliff[E]).toBe(-1)
  })
  it('隔壁站走得到，就算到得了', () => {
    const n = net()
    const f = footLinks(n)
    expect(f.some((x) => x.from === C && x.to === E)).toBe(true)
    const p = buildPlans(n, [A], { t0: H(21, 30), foot: f })
    expect(clock(p.stations[0].cliff[E])).toBe('22:20')
    expect(distKm(116.4, 39.9, 116.5, 39.9)).toBeCloseTo(8.53, 1)
  })
})

describe('散场仿真', () => {
  it('离场曲线单调，规定时间走完 95%', () => {
    expect(clearance(20, 20)).toBeCloseTo(0.95, 2)
    let s = 0
    for (let t = H(21); t < H(24); t++) s += exitShare(t, { ...P, earlyShare: 0.1 })
    expect(s).toBeCloseTo(1, 6)
  })
  it('人数守恒，运力是硬上限', () => {
    const n = net()
    const p = buildPlans(n, [A], { t0: H(21), foot: [] })
    const r = simulate(n, p, { access: [{ station: A, walk: 5, gatePerMin: 1000 }], params: P, weights: w([C, 1]) })
    expect(r.totals.home + r.totals.stranded).toBeCloseTo(1000, 6)
    // 只有 3 班车，每班 100 人
    expect(r.totals.home).toBeCloseTo(300, 6)
    for (const v of r.tripLoad.values()) expect(v).toBeLessThanOrEqual(100 + 1e-9)
    expect(r.totals.queued).toBeGreaterThan(0)
  })
  it('散场越晚，滞留不会变少', () => {
    const n = net()
    const p = buildPlans(n, [A], { t0: H(21), foot: [] })
    let last = -1
    for (let end = H(21); end <= H(22, 40); end += 5) {
      const r = simulate(n, p, {
        access: [{ station: A, walk: 5, gatePerMin: 50 }],
        params: { ...P, attendance: 200, end },
        weights: w([C, 1], [D, 1]),
      })
      expect(r.totals.stranded).toBeGreaterThanOrEqual(last - 1e-6)
      last = r.totals.stranded
    }
    expect(last).toBeCloseTo(200, 6)
  })
  it('一出门就来不及，和排队耽误，分得开', () => {
    const n = net()
    const p = buildPlans(n, [A], { t0: H(21), foot: [] })
    const late = simulate(n, p, {
      access: [{ station: A, walk: 5, gatePerMin: 1e6 }],
      params: { ...P, attendance: 50, end: H(22, 30) },
      weights: w([C, 1]),
    })
    expect(late.totals.tooLate).toBeCloseTo(50, 6)
    const slow = simulate(n, p, {
      access: [{ station: A, walk: 5, gatePerMin: 1 }],
      params: { ...P, attendance: 200, end: H(21) },
      weights: w([C, 1]),
    })
    expect(slow.totals.queued).toBeGreaterThan(100)
  })
})

describe('对策', () => {
  it('延时 20 分钟，末班断点跟着后移 20 分钟', () => {
    const pack = toyPack()
    const n = buildNetwork(
      pack,
      extendTrips(unpackTrips(pack), () => 2, [{ line: 0, minutes: 20, headway: 10 }]),
    )
    const p = buildPlans(n, [A], { t0: H(21, 30), foot: [] })
    expect(clock(p.stations[0].cliff[C])).toBe('22:40')
    // 只延一号线，二号线末班没动
    expect(clock(p.stations[0].cliff[D])).toBe('22:10')
  })
  /** 某站某方向的全部发车时刻 */
  const calls = (ts: Trip[], st: number, dir = 0) =>
    ts
      .filter((t) => t.line === 0 && t.dir === dir)
      .flatMap((t) => t.stops.flatMap((x, k) => (x === st && k + 1 < t.stops.length ? [t.dep[k]] : [])))
      .sort((a, b) => a - b)
  it('临客从场馆站空车始发，插在最空的一段', () => {
    const base = unpackTrips(toyPack()),
      tr = thicken(base, [{ station: B, line: 0, dir: 0, from: H(21), to: H(22, 40), count: 2, special: true }]),
      x = tr.filter((t) => t.extra)
    expect(x).toHaveLength(2)
    for (const t of x) {
      expect(t.stops[0]).toBe(B)
      expect(t.empty).toBe(true)
      expect(t.rush).toBe(false)
    }
    // 原来的车一趟没动，前后至少隔两分钟
    expect(tr.slice(0, base.length)).toEqual(base)
    const at = calls(tr, B)
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(MIN_GAP)
  })
  it('按公告的间隔加密：时段里没有大空档，末班一分钟没变', () => {
    const base = unpackTrips(toyPack()),
      tr = thicken(base, [{ station: B, line: 0, dir: 0, from: H(22), to: H(22, 30), headway: 2.5 }]),
      at = calls(tr, B)
    expect(tr.length).toBeGreaterThan(base.length)
    for (let i = 1; i < at.length; i++) {
      expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(MIN_GAP)
      if (at[i] <= H(22, 25)) expect(at[i] - at[i - 1]).toBeLessThanOrEqual(MIN_GAP * 2)
    }
    for (let st = 0; st < 5; st++)
      for (const dir of [0, 1]) expect(Math.max(0, ...calls(tr, st, dir))).toBe(Math.max(0, ...calls(base, st, dir)))
  })
  it('环线一趟车转几圈，加开的只多出一圈', () => {
    const lap = (n: number, at: number): Trip => {
      const stops = Array.from({ length: n * 3 + 1 }, (_, i) => i % 3),
        arr = stops.map((_, i) => at + i * 10)
      return { line: 0, dir: 0, stops, arr, dep: arr, cap: 100 } as unknown as Trip
    }
    const base = [lap(3, H(20)), lap(3, H(20, 15))],
      tr = thicken(base, [{ station: 1, line: 0, dir: 0, from: H(21), to: H(21, 20), count: 1 }]),
      x = tr.slice(2)
    expect(x).toHaveLength(1)
    expect(x[0].stops[0]).toBe(1)
    expect(x[0].dep[0]).toBeGreaterThanOrEqual(H(21))
    expect(x[0].stops.length).toBeLessThanOrEqual(4)
  })
  it('接驳车不超员、不超车辆数，且人数对得上', () => {
    const n = net()
    const p = buildPlans(n, [A], { t0: H(21), foot: [] })
    const input = {
      access: [{ station: A, walk: 5, gatePerMin: 1000 }],
      params: { ...P, end: H(22, 30), attendance: 500 },
      weights: w([C, 1], [D, 1]),
    }
    const base = simulate(n, p, input)
    expect(base.totals.stranded).toBeCloseTo(500, 4)
    const drive = [0, 10, 20, 15, 22]
    const plan = planShuttles({
      net: n,
      foot: [],
      crowd: base,
      drive,
      exclude: [A],
      params: { ...SHUTTLE_DEFAULT, buses: 3 },
    })
    expect(plan.riders).toBeGreaterThan(0)
    for (const r of plan.runs) expect(r.riders).toBeLessThanOrEqual(45 + 1e-9)
    // 同一辆车不能分身
    for (const b of new Set(plan.runs.map((r) => r.bus))) {
      const rs = plan.runs.filter((r) => r.bus === b).sort((x, y) => x.dep - y.dep)
      for (let i = 1; i < rs.length; i++)
        expect(rs[i].dep).toBeGreaterThanOrEqual(rs[i - 1].dep + 2 * drive[rs[i - 1].stop])
    }
    let diverted = 0
    for (const m of plan.divert.values()) for (const x of m) diverted += x
    expect(diverted).toBeCloseTo(plan.riders, 6)
    const after = simulate(n, p, { ...input, divert: plan.divert })
    expect(after.totals.stranded).toBeCloseTo(500 - plan.riders, 4)
  })
  const busy = (attendance: number, end = H(22, 30)) => {
    const n = net(),
      p = buildPlans(n, [A], { t0: H(21), foot: [] })
    return {
      net: n,
      foot: [],
      crowd: simulate(n, p, {
        access: [{ station: A, walk: 5, gatePerMin: 1000 }],
        params: { ...P, end, attendance },
        weights: w([C, 1], [D, 1]),
      }),
      drive: [0, 10, 20, 15, 22],
    }
  }
  it('去处锁定时只开往那几个站；封掉的站锁了也不去', () => {
    const x = busy(500),
      par = { ...SHUTTLE_DEFAULT, buses: 3 }
    expect(planShuttles({ ...x, exclude: [A], only: [D], params: par }).stops.map((s) => s.stop)).toEqual([D])
    expect(planShuttles({ ...x, exclude: [A, D], only: [D], params: par }).runs).toHaveLength(0)
  })
  it('首班不早于定好的时刻；后面还有人来时，不满半车不发', () => {
    const x = busy(500),
      plan = planShuttles({ ...x, exclude: [A], params: { ...SHUTTLE_DEFAULT, buses: 6, notBefore: H(22, 45) } })
    expect(Math.min(...plan.runs.map((r) => r.dep))).toBeGreaterThanOrEqual(H(22, 45))
    const last = Math.max(...plan.runs.map((r) => r.dep))
    for (const r of plan.runs)
      if (r.dep < last - SHUTTLE_DEFAULT.maxHold) expect(r.riders).toBeGreaterThanOrEqual(SHUTTLE_DEFAULT.seats / 2)
  })
  it('人太少、太散时一班也不发；同样的设定每次排出同一套', () => {
    expect(planShuttles({ ...busy(4), exclude: [A], params: { ...SHUTTLE_DEFAULT, buses: 3 } }).runs).toHaveLength(0)
    const once = () =>
      planShuttles({ ...busy(500), exclude: [A], params: { ...SHUTTLE_DEFAULT, buses: 3 } }).runs.map((r) => [
        r.bus,
        r.stop,
        r.dep,
        r.riders,
      ])
    expect(once()).toEqual(once())
  })
})
