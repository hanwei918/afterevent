/** 自动配一套对策：先看延哪几条线、延哪个方向最值，再用接驳车补，最后才动散场时刻 */
import { bareOf, endEarly, lineBar, withLine, type Model, type Scenario } from '../state/scenario.ts'
import { clock as hm } from '../../engine/network.ts'
import { afterText, lineText } from '../text/text.ts'

export interface Step {
  what: 'line' | 'special' | 'bus' | 'end'
  label: string
  stranded: number
  saved: number
  /** 要多开几列车 */ trains?: number
  /** 延的是哪条线，数据里的原名 */ line?: string
  /** 只延第几个方向；两个方向都延就不写 */ dir?: number
  /** 末班往后延多少分钟 */ minutes?: number
}
export interface Advice {
  scenario: Scenario
  steps: Step[]
  base: number
  final: number
  target: number
  reached: boolean
  /** 不动任何对策、只提前散场，最晚几点能达标；两小时内都做不到是 null */
  endOnly: number | null
}

/** 用户说了不能动的东西 */
export interface Limits {
  metro?: boolean
  specials?: boolean
  buses?: boolean
  maxBuses?: number
  maxLines?: number
  /** 不能延时的线，也不在上面加空车 */
  noLines?: string[]
  /** 先请主办方早散几分钟，再配别的。早散几乎不管用的场次，还是照原定时刻配 */
  early?: number
}

/** 某条线最多延多少分钟：官方演出延时多在一小时内；快到零点才散的（跨年夜），延一小时常常还接不上，放到两小时 */
export const extMax = (s: Pick<Scenario, 'end'>) => (s.end >= 23.5 * 60 ? 120 : 60)
const MAX_LINES = 4
/** 这么多辆接驳车就能收尾的话，不再请地铁多延一条线：少协调一家，更容易办成 */
const FEW_BUSES = 30
/** 接驳车按 10 辆一档加；再加一档多送不到 100 人就停，按每辆 1,800 元，合每人 180 元。假设，可以改 */
export const BUS_STEP = 10
export const BUS_WORTH = 100
export const MOST_BUSES = 100

/** 「早 10 分钟散（21:50）」 */
export const earlyLabel = (s: Scenario, n: number): string => `早 ${n} 分钟散（${hm(s.end)}）`
/** 「奥体中心站 8 号线每个方向加开 2 列空车」 */
export function specialLabel(model: Model, s: Scenario): string {
  const { station, lines } = model.specialAt(s)
  return `${station}站${afterText(lines.map(lineText).join('、'))}每个方向加开 ${s.specials} 列空车`
}

/** 场次改了，手上这套不用再算 */
const STALE = Symbol('stale')

/** tick：每试一种让出一次，返回 true 就停下不算，结果是 null */
export async function recommend(
  model: Model,
  s0: Scenario,
  target: number,
  tick: (p: { steps: Step[] }) => Promise<boolean>,
  limits: Limits = {},
): Promise<Advice | null> {
  try {
    return await search(model, s0, target, tick, limits)
  } catch (e) {
    if (e === STALE) return null
    throw e
  }
}

async function search(
  model: Model,
  s0: Scenario,
  target: number,
  tick: (p: { steps: Step[] }) => Promise<boolean>,
  limits: Limits,
): Promise<Advice> {
  let steps: Step[] = []
  const left = async (x: Scenario) => {
    if (await tick({ steps })) throw STALE
    return model.left(x)
  }
  const orig = bareOf(s0),
    base = await left(orig),
    bar = lineBar(base)
  // 0. 早散：主办方自己定，不花钱。后面几样都在早散以后的那一场上配
  let bare = orig,
    left0 = base
  const ahead: Step[] = []
  if (limits.early) {
    const x = { ...orig, ...endEarly(orig, limits.early) },
      v = await left(x)
    if (base - v >= bar) {
      ahead.push({ what: 'end', label: earlyLabel(x, limits.early), stranded: v, saved: base - v })
      bare = x
      left0 = v
      steps = ahead
    }
  }
  const maxLines = limits.metro === false ? 0 : Math.min(MAX_LINES, limits.maxLines ?? MAX_LINES),
    maxBuses = limits.buses === false ? 0 : (limits.maxBuses ?? MOST_BUSES),
    most = extMax(s0),
    step = most > 60 ? most : 30
  let s = bare,
    cur = left0

  // 1. 地铁：每轮挑一条「再延 30 分钟」最管用的线；收益不到 3% 就停。深夜散场先按两小时试，定下来以后再看能不能缩成一小时
  const lines = model.packs.networks[s.service].lines.map((l) => l.n).filter((l) => !limits.noLines?.includes(l)),
    picks: { line: string; minutes: number }[] = []
  /** 挑线时两个方向都当延了：有的线要等别的线那一头也延了，才看得出好处 */
  let wide = bare
  /** 逐个方向试着去掉：多出来赶不上的人不到门槛，就不延那一头。留下的那一头自己也要够门槛 */
  const trim = async (x: Scenario, line: string, without: Scenario): Promise<Scenario> => {
    const both = await left(x),
      was = await left(without)
    let best = x,
      low = Infinity
    for (const dir of [0, 1]) {
      const y = { ...x, ...withLine(x, line, x.extend[line], dir) }
      if (was - model.atMost(without, y) - bar > both + bar) continue
      const v = await left(y)
      if (v < low && v - both < bar && was - v >= bar) {
        best = y
        low = v
      }
    }
    return best
  }
  /** 照现在定下的线和方向，把每一步写出来 */
  const tell = async (): Promise<Step[]> => {
    const out: Step[] = [...ahead]
    let x = bare,
      was = left0
    for (const { line, minutes } of picks) {
      const dir = s.oneWay?.[line],
        y = { ...x, ...withLine(x, line, minutes, dir) },
        v = await left(y)
      out.push({
        what: 'line',
        label: `${model.extendName(s, line)}延时 ${minutes} 分钟`,
        stranded: v,
        saved: was - v,
        trains: model.extras(y) - model.extras(x),
        line,
        ...(dir != null && { dir }),
        minutes,
      })
      x = y
      was = v
    }
    return out
  }
  const finish = (x: Scenario) => left({ ...x, buses: Math.min(FEW_BUSES, maxBuses) })
  let enough = cur > target && maxLines > 0 && (await finish(s)) <= target
  while (maxLines > 0 && cur > target && !enough) {
    const was = await left(wide),
      tries: { line: string; minutes: number; sc: Scenario; most: number }[] = []
    for (const line of lines) {
      const minutes = (wide.extend[line] ?? 0) + step
      if (minutes > most || (!(line in wide.extend) && Object.keys(wide.extend).length >= maxLines)) continue
      if (await tick({ steps })) throw STALE
      const sc = { ...wide, ...withLine(wide, line, minutes) }
      tries.push({ line, minutes, sc, most: model.atMost(wide, sc) })
    }
    // 从最有希望的线开始仿真；剩下的再多也追不上已经找到的，就不用试了。估的时候没算队伍松了以后顺带赶上的人，所以再让出一个门槛
    let best: { line: string; minutes: number; sc: Scenario; v: number } | null = null
    for (const x of tries.sort((a, b) => b.most - a.most)) {
      if (best && x.most + bar < was - best.v) break
      const v = await left(x.sc)
      if (!best || v < best.v) best = { ...x, v }
    }
    if (!best || was - best.v < bar) break
    const { line, minutes } = best
    let full: Scenario = { ...s, ...withLine(s, line, minutes) },
      next = full
    if ((await left(full)) - best.v < cur - was + base * 0.01) next = await trim(full, line, s)
    else {
      // 有了这条线，先前去掉的那一头又用得上了：从两个方向都延重新挑起
      next = full = best.sc
      for (const l of Object.keys(full.extend)) next = await trim(next, l, { ...next, ...withLine(next, l, 0) })
    }
    // 去掉的那一头加回来就能达标的，加回来：好过再求一条线
    const short = await finish(next)
    if (next !== full && short > target && short - (await left(next)) + (await left(full)) <= target)
      if ((await finish(full)) <= target) next = full
    s = next
    wide = best.sc
    cur = await left(s)
    picks.push({ line, minutes })
    steps = await tell()
    enough = (await finish(s)) <= target
  }
  // 延两小时的，缩成一小时几乎不差就缩：少让一条线熬夜
  if (step > 30) {
    for (const p of picks) {
      const sc = { ...s, extend: { ...s.extend, [p.line]: 60 } },
        v = await left(sc)
      if (v - cur >= base * 0.01) continue
      p.minutes = 60
      s = sc
      cur = v
    }
    steps = await tell()
  }
  // 2. 场馆站空车
  const at = model.specialAt(s)
  while (
    s.specials < 6 &&
    cur > target &&
    !enough &&
    limits.specials !== false &&
    !at.lines.some((l) => limits.noLines?.includes(l))
  ) {
    // 选站会有小波动，加 2 列看不出好处时，再往前看一步。多送不到 10 人的不值得加
    let sc = s,
      v = cur
    for (const n of [2, 4]) {
      if (s.specials + n > 6) break
      const x = { ...s, specials: s.specials + n },
        y = await left(x)
      if (cur - y >= Math.max(10, base * 0.01 * n)) {
        sc = x
        v = y
        break
      }
    }
    if (sc === s) break
    steps = [
      ...steps,
      {
        what: 'special',
        label: specialLabel(model, sc),
        stranded: v,
        saved: cur - v,
        trains: model.extras(sc) - model.extras(s),
      },
    ]
    s = sc
    cur = v
  }
  // 3. 接驳车：能达标的取最少的一档；达不了标的，加到划不来为止
  if (cur > target && maxBuses > 0) {
    const send = async (n: number) => {
      const v = await left({ ...s, buses: n }),
        runs = model.solve({ ...s, buses: n }).shuttle?.runs ?? []
      return { n, v, used: new Set(runs.map((r) => r.bus)).size }
    }
    let b = await send(Math.min(FEW_BUSES, maxBuses))
    while (b.v > target && b.used === b.n && b.n < maxBuses) {
      const c = await send(Math.min(maxBuses, b.n + BUS_STEP)),
        gain = b.v - c.v
      // 多送的人一档比一档少：这一档划不来，照这样加满也达不了标，就停
      const can = c.used === c.n && c.v - (gain * (maxBuses - c.n)) / BUS_STEP <= target
      if (gain < BUS_WORTH && c.v > target && !can) break
      b = c
    }
    while (b.n > BUS_STEP) {
      const c = await send((Math.ceil(b.n / BUS_STEP) - 1) * BUS_STEP)
      if (b.v <= target ? c.v > target : c.v - b.v >= BUS_WORTH) break
      b = c
    }
    // 一班都没排上的车不要：结果一样，不多包，也不多算钱
    while (b.used < b.n) {
      const c = await send(b.used)
      if (c.v > b.v + 1) break
      b = c
    }
    if (cur - b.v > 0) {
      steps = [...steps, { what: 'bus', label: `${b.n} 辆接驳车`, stranded: b.v, saved: cur - b.v }]
      s = { ...s, buses: b.n }
      cur = b.v
    }
  }
  // 4. 只靠提前散场要提前到几点：散得越早赶不上的越少，先按半小时找，再细到十分钟
  const early = async (k: number) => (await left({ ...orig, end: orig.end - k * 10 })) <= target
  let endOnly: number | null = base <= target ? orig.end : null
  for (let k = 3; endOnly == null && k <= 12; k += 3)
    if (await early(k)) endOnly = orig.end - 10 * ((await early(k - 2)) ? k - 2 : (await early(k - 1)) ? k - 1 : k)
  return { scenario: s, steps, base, final: cur, target, reached: cur <= target, endOnly }
}
