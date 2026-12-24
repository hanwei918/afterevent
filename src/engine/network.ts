/** 夜间路网：把紧凑的数据包展开成适合逐班扫描的结构 */

export interface PackStation {
  n: string
  x: number | null
  y: number | null
}
export interface PackLine {
  n: string
  c: string
  dirs: string[]
  loop: boolean
  group: string
  asOf: string | null
  edition: string | null
  seq: number[]
  /** 单独计价的机场线：不拿来当市内两站之间的捷径 */
  own?: boolean
}
export type PackTrip = [
  line: number,
  dir: number,
  cap: number,
  route: string,
  stops: number[],
  arr0: number,
  runs: number[],
  stays: number[],
]
export interface NetworkPack {
  meta: {
    city: string
    service: 'weekday' | 'weekend'
    date: string
    keepFrom: number
    source: string
    sourceUrl: string
  }
  stations: PackStation[]
  lines: PackLine[]
  platforms: [station: number, line: number, dir: number][]
  xfer: [from: number, to: number, minutes: number][]
  trips: PackTrip[]
}

export interface Trip {
  line: number
  dir: number
  cap: number
  route: string
  stops: number[]
  arr: number[]
  dep: number[]
  /** 延时方案里加开的列车 */
  extra?: boolean
  /** 空车始发，到场馆站时车上没有别的乘客 */
  empty?: boolean
  /** 地铁照惯例给大活动加密的车，不是我们提的对策 */
  rush?: boolean
}

export interface Network {
  pack: NetworkPack
  trips: Trip[]
  nStations: number
  nPlatforms: number
  platformStation: Int32Array
  platformsAt: number[][]
  /** 站台 → 换乘目标站台、分钟 */
  xferTo: Int32Array[]
  xferMin: Int32Array[]
  /** 所有区间，按发车时刻升序 */
  cDep: Int32Array
  cArr: Int32Array
  cTrip: Int32Array
  cFrom: Int32Array
  cTo: Int32Array
  /** 出发站台、到达站台 */
  cFromP: Int32Array
  cToP: Int32Array
  /** 机场线用：1 不在这里上车，2 不在这里下车 */
  cBar: Uint8Array
  /** 某一分钟起的第一个区间下标 */
  firstAt: Int32Array
  tMin: number
  tMax: number
}

export function unpackTrips(pack: NetworkPack): Trip[] {
  return pack.trips.map(([line, dir, cap, route, stops, a0, runs, stays]) => {
    const arr = [a0]
    const dep = [a0 + stays[0]]
    for (let i = 1; i < stops.length; i++) {
      arr.push(dep[i - 1] + runs[i - 1])
      dep.push(arr[i] + stays[i])
    }
    return { line, dir, cap, route, stops, arr, dep }
  })
}

/** 换乘至少留几分钟。数据里不同线路之间记成 0 分钟的，正好是六个同台换乘站（国家图书馆、北京西站、郭公庄、朱辛庄、阎村东、东坝北）
 *  走到对面就上车的那几对方向，照旧；同一条线原地折返不算换乘，也照旧 */
export const leastChange = (pack: NetworkPack, least: number): NetworkPack => ({
  ...pack,
  xfer: pack.xfer.map(([a, b, m]) => [
    a,
    b,
    m > 0 && pack.platforms[a][1] !== pack.platforms[b][1] ? Math.max(m, least) : m,
  ]),
})

/** from：trips 的前一段就是它的那些车，后面是新加开的。原来的区间已经排好序，只把新的插进去，不从头排；结果和从头排一样 */
export function buildNetwork(pack: NetworkPack, trips: Trip[] = unpackTrips(pack), from?: Network): Network {
  const nS = pack.stations.length
  const nP = pack.platforms.length
  const platformStation = from?.platformStation ?? Int32Array.from(pack.platforms.map((p) => p[0]))
  const platformsAt: number[][] = from?.platformsAt ?? Array.from({ length: nS }, () => [])
  const pIndex = new Map<number, number>()
  pack.platforms.forEach(([s, l, d], i) => {
    if (!from) platformsAt[s].push(i)
    pIndex.set(s * 10000 + l * 10 + d, i)
  })
  const to: number[][] = Array.from({ length: nP }, () => [])
  const mi: number[][] = Array.from({ length: nP }, () => [])
  if (!from)
    for (const [a, b, m] of pack.xfer) {
      to[a].push(b)
      mi[a].push(m)
    }

  const order: { d: number; a: number; t: number; i: number }[] = []
  for (let t = from?.trips.length ?? 0; t < trips.length; t++)
    for (let i = 0; i + 1 < trips[t].stops.length; i++) order.push({ d: trips[t].dep[i], a: trips[t].arr[i + 1], t, i })
  // 同一分钟内：同车按顺序；不同车按到达时刻，零分钟区间才不会被扫漏
  order.sort((x, y) => x.d - y.d || x.a - y.a || x.t - y.t || x.i - y.i)
  const old = from?.cDep.length ?? 0,
    n = old + order.length
  const mk = () => new Int32Array(n)
  const cDep = mk(),
    cArr = mk(),
    cTrip = mk(),
    cFrom = mk(),
    cTo = mk(),
    cFromP = mk(),
    cToP = mk()
  // 机场线只许去机场或从机场出来：后面没有机场站的不上车，前面没经过机场站的不下车
  const cBar = new Uint8Array(n)
  const onlyHere = platformsAt.map((ps) => new Set(ps.map((p) => pack.platforms[p][1])).size === 1)
  for (let i = 0, j = 0, k = 0; i < n; i++) {
    const o = order[k]
    // 时刻全一样时，原来的车排在前面
    if (from && j < old && (!o || from.cDep[j] < o.d || (from.cDep[j] === o.d && from.cArr[j] <= o.a))) {
      cDep[i] = from.cDep[j]
      cArr[i] = from.cArr[j]
      cTrip[i] = from.cTrip[j]
      cFrom[i] = from.cFrom[j]
      cTo[i] = from.cTo[j]
      cFromP[i] = from.cFromP[j]
      cToP[i] = from.cToP[j]
      cBar[i] = from.cBar[j++]
      continue
    }
    const t = trips[o.t]
    k++
    cDep[i] = o.d
    cArr[i] = o.a
    cTrip[i] = o.t
    cFrom[i] = t.stops[o.i]
    cTo[i] = t.stops[o.i + 1]
    cFromP[i] = pIndex.get(cFrom[i] * 10000 + t.line * 10 + t.dir)!
    cToP[i] = pIndex.get(cTo[i] * 10000 + t.line * 10 + t.dir)!
    if (!pack.lines[t.line].own) continue
    if (!t.stops.slice(o.i + 1).some((s) => onlyHere[s]) && !onlyHere[cFrom[i]]) cBar[i] |= 1
    if (!t.stops.slice(0, o.i + 1).some((s) => onlyHere[s]) && !onlyHere[cTo[i]]) cBar[i] |= 2
  }
  const tMin = n ? cDep[0] : 0
  const tMax = Math.max(0, ...trips.map((t) => t.arr[t.arr.length - 1]))
  const firstAt = new Int32Array(tMax + 2).fill(n)
  for (let i = n - 1; i >= 0; i--) firstAt[cDep[i]] = i
  for (let t = tMax; t >= 0; t--)
    if (firstAt[t] === n || firstAt[t] > firstAt[t + 1]) firstAt[t] = Math.min(firstAt[t], firstAt[t + 1])
  return {
    pack,
    trips,
    nStations: nS,
    nPlatforms: nP,
    platformStation,
    platformsAt,
    xferTo: from?.xferTo ?? to.map((x) => Int32Array.from(x)),
    xferMin: from?.xferMin ?? mi.map((x) => Int32Array.from(x)),
    cDep,
    cArr,
    cTrip,
    cFrom,
    cTo,
    cFromP,
    cToP,
    cBar,
    firstAt,
    tMin,
    tMax,
  }
}

export const clock = (t: number): string => {
  const m = ((Math.round(t) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
