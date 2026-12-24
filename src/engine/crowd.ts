/**
 * 散场仿真：观众按曲线离开看台 → 走到车站 → 进站排队 → 逐班上车。
 * 每分钟推进一步；到不到得了，由逐班时刻决定；挤不挤得上，由列车剩余运力决定。
 * 选站时假定大家会绕开已经排满的车：先出来的人先占位，后来的人按下一趟估计。
 */
import type { Network } from './network.ts'
import type { PlanTable } from './plans.ts'
import { NEVER } from './scan.ts'

export interface Access {
  station: number
  /** 场馆出口走到进站口的分钟数 */
  walk: number
  /** 每分钟最多放进多少人（安检、闸机、限流一起算） */
  gatePerMin: number
}
export interface CrowdParams {
  attendance: number
  /** 打算坐地铁走的比例 */
  metroShare: number
  /** 散场时刻（最后一首歌结束、终场哨） */
  end: number
  /** 结束后多少分钟有 95% 的人走出场馆 */
  clearMin: number
  /** 提前离场的比例，摊在结束前 25 分钟 */
  earlyShare: number
  /** 列车到场馆站时已经坐了多满 */
  baseLoad: number
  /** 不看各站排队、只按平时最快的路走的人占多少；没写是 0 */
  blind?: number
  /** 站口给赶末班的人单开一条通道：照排就会没车的人里，有多少会走它；没写是 0 */
  lane?: number
}
export interface CrowdInput {
  access: Access[]
  params: CrowdParams
  /** 目的站权重，内部会归一化 */
  weights: Float64Array
  /** 改由接驳车送走的人：[出场分钟 - t0][目的站]；不参与地铁排队 */
  divert?: Map<number, Float64Array>
  /** 每分钟出场的人各去哪个站（access 的下标，-1 是没去）；给了就照走，不再重新选。派接驳车以后，剩下的人不会因为有人被接走就换一个站 */
  choice?: Map<number, Int8Array>
}
export interface CrowdResult {
  t0: number
  /** 每个目的站：想坐地铁的人、坐上车能到的人、滞留的人 */
  demand: Float64Array
  home: Float64Array
  stranded: Float64Array
  /** 走出场馆时就已经来不及（一分钟不排队也没车） */
  tooLate: Float64Array
  /** 本来赶得上，被排队或满员耽误 */
  queued: Float64Array
  /** 目的站 → 最晚几点走出场馆还能赶上（不排队） */
  cliffExit: Int32Array
  /** 目的站 → 按这场的人流，从几点起走出场馆的人每一分钟都过半赶不上；没有是 NEVER */
  failFrom: Int32Array
  /** 目的站 → 按这场的人流，最晚几点走出场馆还稳妥（到那时为止走出来的人、和最近 5 分钟走出来的人，都有九成以上赶得上）；-1 是一散场就不稳 */
  sureUntil: Int32Array
  /** 逐分钟 */
  exit: Float64Array
  queueLen: Float64Array[]
  platformWait: Float64Array[]
  /** 每个场馆站一共放进去多少人 */
  entered: number[]
  strandedAt: Float64Array
  boardedAt: Float64Array
  arrivedAt: Float64Array
  /** 每趟车在场馆附近上了多少人 */
  tripLoad: Map<number, number>
  /** 流水：时刻、目的站、人数，三个一组 */
  strandLog: number[]
  /** 上车流水：时刻、从第几个场馆站上的车、目的站、人数，四个一组。人流图据此倒推每个人坐了哪几趟车 */
  rideLog: number[]
  /** 每分钟走出场馆、往这个场馆站去的人 */
  heading: Float64Array[]
  /** 出场分钟 × 目的站 的滞留人数，接驳车据此派车 */
  strandedByExit: Map<number, Float64Array>
  choice: Map<number, Int8Array>
  totals: {
    demand: number
    home: number
    stranded: number
    tooLate: number
    queued: number
    maxWaitMin: number
    meanWaitMin: number
  }
}

/** 离场曲线：结束后第 x 分钟，累计走出场馆的比例 */
export function clearance(x: number, clearMin: number): number {
  if (x <= 0) return 0
  const k = 1.6
  return 1 - Math.exp(-3 * (x / clearMin) ** k)
}

const EARLY_SPAN = 25
/** 给赶末班的人单开的通道，最多占一个站口多大一份放行速度 */
export const LANE_ROOM = 0.5

export function exitShare(t: number, p: CrowdParams): number {
  let v = 0
  if (t >= p.end - EARLY_SPAN && t < p.end) v += p.earlyShare / EARLY_SPAN
  const x = t - p.end
  if (x >= 0) v += (1 - p.earlyShare) * (clearance(x + 1, p.clearMin) - clearance(x, p.clearMin))
  return v
}

interface Cohort {
  exitT: number
  n: Float64Array
  left: number
  total: number
  reach: number
  /** 这一批里，轮到让路时愿意走通道的人。只在到站那一刻问一次 */
  will?: Float64Array
}

export function simulate(net: Network, plans: PlanTable, input: CrowdInput): CrowdResult {
  const { access, params, divert } = input
  const nD = net.nStations
  const { t0, t1 } = plans
  if (t0 > params.end - (params.earlyShare > 0 ? EARLY_SPAN : 0)) throw new Error('行程表开始得太晚，盖不住离场的人')
  const T = t1 - t0 + 1
  // 逐分钟的记录画到人走完为止，哪怕地铁已经收车
  const TT = Math.max(T, Math.ceil(params.end + params.clearMin * 2) - t0 + 1)
  const nA = access.length
  const sp = access.map((a) => {
    const s = plans.stations.find((x) => x.station === a.station)
    if (!s) throw new Error('缺少车站行程表')
    return s
  })
  let wSum = 0
  for (let d = 0; d < nD; d++) wSum += input.weights[d]
  const w = Float64Array.from(input.weights, (x) => x / wSum)

  const zero = () => new Float64Array(nD)
  const demand = zero(),
    home = zero(),
    stranded = zero(),
    tooLate = zero(),
    queued = zero()
  const cliffExit = new Int32Array(nD).fill(-1)
  sp.forEach((s, a) => {
    for (let d = 0; d < nD; d++) if (s.cliff[d] >= 0) cliffExit[d] = Math.max(cliffExit[d], s.cliff[d] - access[a].walk)
  })

  const exit = new Float64Array(TT),
    strandedAt = new Float64Array(TT),
    boardedAt = new Float64Array(TT),
    arrivedAt = new Float64Array(TT + 1)
  const queueLen = access.map(() => new Float64Array(TT)),
    platformWait = access.map(() => new Float64Array(TT))
  const tripLoad = new Map<number, number>()
  const entered = access.map(() => 0)
  const strandedByExit = new Map<number, Float64Array>(),
    choice = new Map<number, Int8Array>()
  /** 每趟车留给散场观众的位子，和已经打算坐它的人 */
  const seats = (j: number) => {
    const x = net.trips[j]
    return x.cap * (x.empty ? 1 : 1 - params.baseLoad)
  }
  const claimed = new Float64Array(net.trips.length)
  /** 车站进站队伍，先到先进 */
  const queue: Cohort[][] = access.map(() => [])
  const arriving: Map<number, Cohort[]>[] = access.map(() => new Map())
  /** 站台上等车的人，按出场分钟分批，便于追溯谁没赶上 */
  const waiting: Cohort[][] = access.map(() => [])
  const strandLog: number[] = [],
    rideLog: number[] = [],
    heading = access.map(() => new Float64Array(TT))
  let maxWaitMin = 0,
    waitSum = 0,
    waitN = 0
  const total = params.attendance * params.metroShare,
    blind = Math.min(1, Math.max(0, params.blind ?? 0))

  const strand = (t: number, exitT: number, d: number, n: number, late: boolean) => {
    stranded[d] += n
    strandLog.push(t, d, n)
    if (late) tooLate[d] += n
    else queued[d] += n
    strandedAt[Math.min(TT - 1, Math.max(0, t - t0))] += n
    let m = strandedByExit.get(exitT)
    if (!m) strandedByExit.set(exitT, (m = zero()))
    m[d] += n
  }

  // 同一分钟里谁先选：把目的站打散了排，免得总是编号小的站先挑
  const order = Array.from({ length: nD }, (_, d) => d).sort(
    (a, b) => ((a * 7919) % 1009) - ((b * 7919) % 1009) || a - b,
  )

  for (let t = t0; t <= t1; t++) {
    const i = t - t0
    // 1. 出场，并选车站：按当前队伍估计，哪个站能最早到家
    const out = total * exitShare(t, params)
    if (out > 0) {
      exit[i] = out
      const take = divert?.get(t)
      const groups = access.map(() => zero()),
        fixed = input.choice?.get(t),
        pick = new Int8Array(nD).fill(-1)
      choice.set(t, pick)
      // 每个站前面还有多少人：已经在排的、在路上的，加上这一分钟里先选了它的。我走过去的这段时间里，队伍也在往前挪
      const ahead = access.map((_, a) => backlog(queue[a], arriving[a]))
      const readyAt = (a: number) => t + Math.max(access[a].walk, Math.floor(ahead[a] / access[a].gatePerMin))
      const go = (a: number, d: number, n: number) => {
        groups[a][d] += n
        ahead[a] += n
      }
      for (const d of order) {
        let n = out * w[d]
        if (n <= 0) continue
        demand[d] += n
        if (take && take[d] > 0) n = Math.max(0, n - take[d])
        if (n <= 0) continue
        // 不知道别的站排多长的人：只按不排队时哪个站最早到家来选
        if (blind > 0) {
          let to = -1,
            at = NEVER
          for (let a = 0; a < nA; a++) {
            const ready = t + access[a].walk
            if (ready <= t1 && sp[a].arrive[Math.max(0, ready - t0)][d] < at) {
              to = a
              at = sp[a].arrive[Math.max(0, ready - t0)][d]
            }
          }
          if (to >= 0) {
            const m = n * blind
            go(to, d, m)
            const f = sp[to].firstTrip[Math.max(0, t + access[to].walk - t0)][d]
            if (f >= 0) claimed[f] += m
            n -= m
            if (n <= 0) {
              pick[d] = to
              continue
            }
          }
        }
        if (fixed) {
          if (fixed[d] < 0) strand(t, t, d, n, true)
          else go((pick[d] = fixed[d]), d, n)
          continue
        }
        let best = -1,
          bestAt = NEVER,
          bestGo = NEVER,
          seat = -1,
          via = -1
        for (let a = 0; a < nA; a++) {
          const ready = Math.max(t0, readyAt(a)),
            p = sp[a]
          for (let r = ready, g = 0; r <= t1 && g < 60; g++) {
            const at = p.arrive[r - t0][d]
            if (at >= NEVER || at > bestAt || (at === bestAt && ready >= bestGo)) break
            const f = p.firstTrip[r - t0][d]
            // 还有位子就坐这趟；到家时间一样时，选更早能进站的，不会都挤在同一个站
            if (f < 0 || claimed[f] < seats(f)) {
              best = a
              bestAt = at
              bestGo = ready
              seat = f
              via = p.viaTrip[r - t0][d]
              break
            }
            r = (p.depAt.get(f)?.find((x) => x >= r) ?? r) + 1
          }
        }
        if (seat >= 0) claimed[seat] += n
        if (via >= 0) claimed[via] += n
        if (best < 0) {
          // 按估计已经赶不上：如果不排队还来得及，就去试；否则当场滞留
          for (let a = 0; a < nA; a++) {
            const ready = t + access[a].walk
            if (ready <= t1 && sp[a].arrive[ready - t0][d] < bestAt) {
              best = a
              bestAt = sp[a].arrive[ready - t0][d]
            }
          }
          if (best < 0) {
            strand(t, t, d, n, true)
            continue
          }
        }
        go((pick[d] = best), d, n)
      }
      groups.forEach((g, a) => {
        const s = g.reduce((x, y) => x + y, 0)
        if (s <= 0) return
        heading[a][i] = s
        const at = t + access[a].walk
        if (!arriving[a].has(at)) arriving[a].set(at, [])
        arriving[a].get(at)!.push({ exitT: t, n: g, left: s, total: s, reach: at })
      })
    }
    for (let a = 0; a < nA; a++) {
      // 2. 走到车站，排队进站
      const come = arriving[a].get(t)
      if (come) {
        if (params.lane) for (const c of come) c.will = c.n.map((x) => x * params.lane!)
        queue[a].push(...come)
        arriving[a].delete(t)
      }
      // 队里已经没车可坐的人离开，不再占进站名额
      for (const c of queue[a])
        for (const d of sp[a].dead[i]) {
          const n = c.n[d] * (c.left / c.total)
          if (!(n > 0)) continue
          strand(t, c.exitT, d, n, c.exitT > cliffExit[d])
          c.total -= c.n[d]
          c.n[d] = 0
          c.left -= n
        }
      if (queue[a].some((c) => c.left < 1e-6)) queue[a] = queue[a].filter((c) => c.left >= 1e-6)
      let room = access[a].gatePerMin
      // 单开的通道：照现在的队伍排下去就没车坐的人，末班早的先进。最多占一半的放行速度，不能把别人都拦在外面
      if (params.lane && queue[a].length) {
        const wait = backlog(queue[a], new Map()) / room,
          late: number[] = []
        for (let d = 0; d < nD; d++) if (sp[a].cliff[d] >= t && sp[a].cliff[d] < t + wait + 5) late.push(d)
        late.sort((x, y) => sp[a].cliff[x] - sp[a].cliff[y])
        let fast = room * LANE_ROOM
        for (const d of late)
          for (const c of queue[a]) {
            if (fast <= 1e-9) break
            const f = c.left / c.total,
              k = Math.min(Math.min(c.n[d], c.will![d]) * f, fast)
            if (!(k > 1e-9)) continue
            const last = waiting[a].find((x) => x.exitT === c.exitT),
              g = last ?? { exitT: c.exitT, n: zero(), left: 0, total: 0, reach: c.reach }
            if (!last) waiting[a].push(g)
            g.n[d] += k
            g.left += k
            g.total += k
            // 这一批里还没进站的份额要跟着改，剩下的人各去哪才不会变
            c.n[d] -= k / f
            c.will![d] -= k / f
            c.total -= k / f
            c.left -= k
            fast -= k
            room -= k
            entered[a] += k
          }
        if (queue[a].some((c) => c.left < 1e-6)) queue[a] = queue[a].filter((c) => c.left >= 1e-6)
      }
      while (room > 1e-9 && queue[a].length) {
        const c = queue[a][0]
        const k = Math.min(room, c.left)
        const f = k / c.total
        // 同一批出场的人并到一起，站台上按出场分钟分批
        const last = waiting[a][waiting[a].length - 1]
        const g =
          last && last.exitT === c.exitT ? last : { exitT: c.exitT, n: zero(), left: 0, total: 0, reach: c.reach }
        if (g !== last) waiting[a].push(g)
        for (let d = 0; d < nD; d++) g.n[d] += c.n[d] * f
        g.left += k
        g.total += k
        c.left -= k
        room -= k
        entered[a] += k
        if (c.left < 1e-6) queue[a].shift()
      }
      let q = 0
      for (const c of queue[a]) q += c.left
      queueLen[a][i] = q
      // 3. 站台：到不了的当场滞留；这一分钟发出的车，按剩余运力上人
      const ft = sp[a].firstTrip[i],
        vt = sp[a].viaTrip[i],
        arr = sp[a].arrive[i],
        due = sp[a].due[i],
        dead = sp[a].dead[i]
      if (!waiting[a].length) continue
      for (const c of waiting[a])
        for (const d of dead) {
          const n = c.n[d]
          if (n <= 0) continue
          strand(t, c.exitT, d, n, c.exitT > cliffExit[d])
          c.n[d] = 0
          c.left -= n
        }
      if (due.length) {
        const want = new Map<number, number>()
        for (const d of due) {
          let n = 0
          for (const c of waiting[a]) n += c.n[d]
          if (n > 0) want.set(ft[d], (want.get(ft[d]) ?? 0) + n)
        }
        const share = new Map<number, number>()
        for (const [trip, n] of want) {
          if (trip < 0) {
            share.set(trip, 1)
            continue
          }
          const used = tripLoad.get(trip) ?? 0
          const take = Math.max(0, Math.min(n, seats(trip) - used))
          share.set(trip, take / n)
          tripLoad.set(trip, used + take)
          boardedAt[i] += take
        }
        for (const d of due) {
          const f = share.get(ft[d])
          if (!f) continue
          const at = Math.min(T, arr[d] - t0)
          let on = 0
          for (const c of waiting[a]) {
            const go = c.n[d] * f
            if (go <= 0) continue
            on += go
            if (vt[d] >= 0) tripLoad.set(vt[d], (tripLoad.get(vt[d]) ?? 0) + go)
            home[d] += go
            c.n[d] -= go
            c.left -= go
            arrivedAt[at] += go
            const wait = t - c.reach
            waitSum += go * wait
            waitN += go
            if (wait > maxWaitMin && go > 0.5) maxWaitMin = wait
          }
          if (on > 0) rideLog.push(t, a, d, on)
        }
      }
      waiting[a] = waiting[a].filter((c) => c.left > 1e-6)
      let p = 0
      for (const c of waiting[a]) p += c.left
      platformWait[a][i] = p
    }
  }
  // 全网收车后才走出场馆的人
  for (let t = t1 + 1; t <= params.end + params.clearMin * 4; t++) {
    const out = total * exitShare(t, params)
    if (out <= 0) continue
    exit[Math.min(TT - 1, t - t0)] += out
    const take = divert?.get(t)
    for (let d = 0; d < nD; d++) {
      const n = out * w[d]
      demand[d] += n
      const left = n - (take?.[d] ?? 0)
      if (left > 0) strand(t, t, d, left, true)
    }
  }
  // 收车后还在队里的人
  for (let a = 0; a < nA; a++) {
    const rest = [
      ...queue[a].map((c) => ({ c, f: c.left / c.total })),
      ...[...arriving[a].values()].flat().map((c) => ({ c, f: 1 })),
      ...waiting[a].map((c) => ({ c, f: 1 })),
    ]
    for (const { c, f } of rest)
      for (let d = 0; d < nD; d++) if (c.n[d] > 0) strand(t1, c.exitT, d, c.n[d] * f, c.exitT > cliffExit[d])
  }

  const failFrom = new Int32Array(nD).fill(NEVER),
    sureUntil = Int32Array.from(cliffExit)
  const first = params.end - (params.earlyShare > 0 ? EARLY_SPAN : 0),
    lastX = Math.ceil(params.end + params.clearMin * 1.6)
  const share = Float64Array.from({ length: lastX - first + 1 }, (_, i) => total * exitShare(first + i, params)),
    gone = Array.from({ length: lastX - first + 1 }, (_, i) => strandedByExit.get(first + i)),
    sent = Array.from({ length: lastX - first + 1 }, (_, i) => divert?.get(first + i))
  for (let d = 0; d < nD; d++) {
    if (!(w[d] > 0)) continue
    /** 这一分钟走出来的人，和其中赶不上的 */
    const all = (x: number) => (x < first ? 0 : Math.max(0, share[x - first] * w[d] - (sent[x - first]?.[d] ?? 0))),
      bad = (x: number) => (x < first ? 0 : (gone[x - first]?.[d] ?? 0))
    for (let x = lastX; x >= first && all(x) > 1e-9 && bad(x) >= 0.5 * all(x); x--) failFrom[d] = x
    if (cliffExit[d] < first) continue
    let a = 0,
      b = 0,
      a5 = 0,
      b5 = 0
    sureUntil[d] = -1
    for (let x = first; x <= Math.min(lastX, cliffExit[d]); x++) {
      a += all(x)
      b += bad(x)
      a5 += all(x) - all(x - 5)
      b5 += bad(x) - bad(x - 5)
      if (b <= 0.1 * a + 1e-9 && b5 <= 0.1 * a5 + 1e-9) sureUntil[d] = x
    }
    // 人走完了还没断过，就到末班为止
    if (sureUntil[d] === lastX) sureUntil[d] = cliffExit[d]
  }
  const sum = (x: Float64Array) => x.reduce((a, b) => a + b, 0)
  return {
    t0,
    demand,
    home,
    stranded,
    tooLate,
    queued,
    cliffExit,
    failFrom,
    sureUntil,
    exit,
    queueLen,
    platformWait,
    entered,
    strandedAt,
    boardedAt,
    arrivedAt,
    tripLoad,
    strandLog,
    rideLog,
    heading,
    strandedByExit,
    choice,
    totals: {
      demand: sum(demand),
      home: sum(home),
      stranded: sum(stranded),
      tooLate: sum(tooLate),
      queued: sum(queued),
      maxWaitMin,
      meanWaitMin: waitN ? waitSum / waitN : 0,
    },
  }
}

function backlog(q: Cohort[], arriving: Map<number, Cohort[]>): number {
  let n = 0
  for (const c of q) n += c.left
  for (const cs of arriving.values()) for (const c of cs) n += c.left
  return n
}
