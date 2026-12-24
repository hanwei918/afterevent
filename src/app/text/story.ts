/** 播放时的字幕和快慢：全部从算好的结果里读，末班前后放慢，没有新变化的时段加快 */
import type { Model } from '../state/scenario.ts'
import type { View } from '../state/view.ts'
import { clock as hm } from '../../engine/network.ts'
import { about, lineText, placeText } from './text.ts'

export interface Beat {
  at: number
  text: string
}
export interface Story {
  beats: Beat[]
  /** 从几点放到几点 */
  from: number
  to: number
  /** 每秒走几分钟 */
  speed: (t: number) => number
}

const SECONDS = 21,
  SLOW = 1.7
const made = new WeakMap<View, Story>()

export function storyOf(model: Model, v: View): Story {
  let s = made.get(v)
  if (!s) made.set(v, (s = make(model, v)))
  return s
}

function make(model: Model, v: View): Story {
  const s = v.scenario,
    pack = model.packs.networks[s.service],
    S = pack.stations,
    cum = v.strandedCum,
    T = cum.length,
    all = cum[T - 1] || 0
  const at = (a: Float64Array, t: number) => a[Math.min(T - 1, Math.max(0, Math.round(t - v.t0)))]
  const bins = v.strandedGrid.length / v.demand.length
  const grid = (d: number, t: number) =>
    v.strandedGrid[d * bins + Math.min(bins - 1, Math.max(0, Math.ceil((t - v.t0) / v.gridStep)))]
  /** 这段时间里新赶不上的人，主要去哪些片区 */
  const where = (from: number, to: number, n: number) =>
    [...v.demand.keys()]
      .map((d) => [d, grid(d, to) - grid(d, from)] as const)
      .filter((x) => x[1] >= 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
  const names = (xs: readonly (readonly [number, number])[]) =>
    [...new Set(xs.map(([d]) => placeText(S[d].n)))].join('、')

  const list: (Beat & { rank: number; slow?: boolean })[] = []
  list.push({ at: s.end - 10, rank: 6, text: `${hm(s.end)} 散场。约 ${about(v.totals.demand)} 人打算坐地铁走。` })

  // 赶不上的人数往上跳的几下：多半是一班末班车开走，或者后面的换乘断了
  const jump: { t: number; n: number }[] = []
  for (let i = 1; i < T; i++) {
    const n = cum[i] - cum[i - 1],
      last = jump[jump.length - 1]
    if (n < Math.max(40, all * 0.04)) continue
    if (last && v.t0 + i - last.t <= 3) {
      last.n += n
      last.t = v.t0 + i
    } else jump.push({ t: v.t0 + i, n })
  }
  // 一分钟接一分钟匀着涨的不算跳
  const steady = jump.filter((x) => x.n > all * 0.5 && at(cum, x.t) - at(cum, x.t - 4) < x.n * 0.6)
  const jumps = jump
    .filter((x) => !steady.includes(x))
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
  const lastOf = new Map<string, number>()
  for (const d of v.departures) lastOf.set(`${d.line}|${d.dir}`, d.dep)
  for (const [k, x] of jumps.entries()) {
    // 这些人最后的机会从哪趟车开始：同一趟末班占一半以上，才说是它开走的
    const by = new Map<string, number>(),
      hit = where(x.t - 5, x.t, 14),
      sum = hit.reduce((a, y) => a + y[1], 0)
    const net = model.network(s)
    for (const [d, n] of hit) {
      const l = v.cliffExit[d] >= 0 ? model.journey(s, d, v.cliffExit[d])?.legs[0] : null
      if (!l) continue
      const id = `${l.line}|${net.trips[l.trip].dir}`,
        dep = lastOf.get(id)
      if (dep != null && dep >= x.t - 1 && dep <= x.t + 6) by.set(id, (by.get(id) ?? 0) + n)
    }
    const top = [...by].sort((a, b) => b[1] - a[1])[0]
    let at0 = x.t,
      text = `又有约 ${about(x.n)} 人赶不上，后面的换乘接不上了，主要去${names(hit.slice(0, 3))}。`
    if (top && top[1] > sum * 0.5) {
      const [line, dir] = top[0].split('|').map(Number),
        d = [...v.departures].reverse().find((y) => y.line === line && y.dir === dir)!
      // 时刻和站名都用那趟车的：时间轴上标的也是它
      text = `${lineText(pack.lines[line].n)}往${placeText(S[d.terminus].n)}的末班开出${placeText(S[d.station].n)}，约 ${about(x.n)} 人还没上去。`
      at0 = d.dep
    }
    list.push({ at: at0, rank: k, slow: true, text })
  }
  for (const x of steady)
    list.push({
      at: Math.round(x.t - (x.n / all) * 8),
      rank: 1,
      slow: false,
      text: `走出来的人，多半已经没车。赶不上的过了 ${about(all / 2)} 人。`,
    })

  let peak = 0
  v.waiting.forEach((x, i) => {
    if (x > v.waiting[peak]) peak = i
  })
  if (v.waiting[peak] >= 800) {
    const i = v.waiting.findIndex((x) => x >= v.waiting[peak] * 0.35)
    list.push({ at: v.t0 + i, rank: 5, text: `车站开始排队，排队和候车的有约 ${about(v.waiting[i])} 人。` })
  }
  const g = [...v.gates].sort((a, b) => b.peak - a.peak)[0]
  if (g && g.peak >= 300)
    list.push({ at: g.peakAt, rank: 3, text: `${placeText(S[g.station].n)}站的队伍排到最长，约 ${about(g.peak)} 人。` })
  const early = cum.findIndex((x) => x >= Math.max(50, all * 0.08))
  if (early > 0 && all >= 200)
    list.push({
      at: v.t0 + early,
      rank: 4,
      text: `已经有约 ${about(cum[early])} 人赶不上，主要去${names(where(v.t0, v.t0 + early, 2))}。`,
    })
  if (v.shuttle?.runs.length) {
    const r = [...v.shuttle.runs].sort((a, b) => a.dep - b.dep)[0]
    list.push({
      at: r.dep,
      rank: 2,
      text: `接驳车开始发车，开往${v.shuttle.stops
        .slice(0, 3)
        .map((x) => placeText(S[x.stop].n))
        .join('、')}。`,
    })
  }

  // 最后一次变化之后，再走几分钟就收
  let end = T - 1
  while (end > 0 && cum[end - 1] >= all - Math.max(1, all * 0.012)) end--
  let out = v.exitCum.findIndex((x) => x >= v.exitCum[T - 1] * 0.97)
  if (out < 0) out = T - 1
  const from = s.end - 10,
    to = Math.min(v.t0 + T - 1, Math.max(v.t0 + end + 3, v.t0 + out, s.end + 30, ...jumps.map((x) => x.t + 6)))
  const most = [...v.stranded.keys()]
    .filter((d) => v.stranded[d] >= 1)
    .sort((a, b) => v.stranded[b] - v.stranded[a])
    .slice(0, 3)
  const gone = v.totals.strandedAll
  const close = {
    at: to,
    rank: -1,
    text:
      gone < 1
        ? '这一夜，打算坐地铁的人都赶上了。'
        : `整夜合计约 ${about(gone)} 人赶不上${most.length ? `，最多的是去${most.map((d) => placeText(S[d].n)).join('、')}` : ''}。`,
  }

  const slow = list.filter((x) => x.slow).map((x) => x.at),
    isSlow = (t: number) => slow.some((x) => t > x - 2 && t <= x + 3)
  let n = 0
  for (let t = from; t < to; t++) if (isSlow(t + 0.5)) n++
  const base = Math.min(12, Math.max(3.4, (to - from - n) / Math.max(6, SECONDS - n / SLOW)))
  const speed = (t: number) => (isSlow(t) ? SLOW : base)
  // 每句至少留两秒：离得太近的，留要紧的那句
  const sec = (a: number, b: number) => {
    let x = 0
    for (let t = a; t < b; t++) x += 1 / speed(t + 0.5)
    return x
  }
  const keep: typeof list = []
  for (const x of [...list].filter((y) => y.at >= from && sec(y.at, to) >= 1.6).sort((a, b) => a.rank - b.rank))
    if (keep.every((y) => y === x || sec(Math.min(x.at, y.at), Math.max(x.at, y.at)) >= 2)) keep.push(x)
  // 空得太久的地方，报一下涨到多少了
  for (let k = 0; k <= keep.length; k++) {
    keep.sort((a, b) => a.at - b.at)
    const a = keep[k]?.at ?? to,
      b = keep[k + 1]?.at ?? to,
      t = Math.round((a + b) / 2)
    if (sec(a, b) >= 6.5 && at(cum, t) - at(cum, a) >= Math.max(30, all * 0.08))
      keep.push({ at: t, rank: 7, text: `赶不上的人涨到约 ${about(at(cum, t))} 人。` })
  }
  return {
    from,
    to,
    speed,
    beats: [
      ...keep.map((x) =>
        /^\d/.test(x.text) && x.rank === 6 ? x : { ...x, text: `${hm(Math.round(x.at))}，${x.text}` },
      ),
      close,
    ]
      .sort((a, b) => a.at - b.at)
      .map(({ at, text }) => ({ at, text })),
  }
}
