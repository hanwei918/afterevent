/** 在大地图上单看一条接驳路线：飞过去，标出上客点、下客点、几分钟。
 *  路线是复核时高德给的那一条，这里不再问高德 */
import { computed, effect, signal } from '@preact/signals'
import { model, playing, scenario, selected, shown } from './store.ts'
import { down, near, open, small, touring } from './layout.ts'
import { songsOn } from './home.ts'
import { whole } from './playback.ts'
import { looked, planKey, replanned, rides, routes, yardNow } from '../live/recheck.ts'
import { pickupBlind, skirt } from '../live/live.ts'
import { world, type Pt } from '../map/geo.ts'
import type { Pad, Solo } from '../map/road.ts'
import { placeText } from '../text/text.ts'
import { approachNow } from '../live/approach.ts'

/** 单看哪一条，写去处的站号；null 是不单看 */
export const road = signal<number | null>(null)

/** 接不上末班的有几班，按去处；按路况重排以后就没有了 */
export const lateNow = computed((): Map<number, number> => {
  const r = replanned.value ? undefined : looked.value?.r
  return new Map((r?.by ?? []).filter((x) => x.runs > 0).map((x) => [x.stop, x.runs]))
})

/** 从哪上客。sure：已经定下来的 */
export const startNow = computed((): { name: string; sure: boolean } => {
  const s = scenario.value
  if (s.pickup && !pickupBlind(s)) return { name: s.pickup.name, sure: true }
  return { name: yardNow.value?.name ?? model.venue(s.venue).name, sure: false }
})

export interface Road {
  stop: number
  /** 开往哪一站 */ name: string
  /** 高德给的几分钟 */ amap: number | null
  /** 方案按几分钟排的 */ plan: number
  runs: number
  first: number
  last: number
  riders: number
  /** 几班到站时接不上末班 */ late: number
}
/** 眼前这套方案里，高德给了路线的几条，班次多的在前 */
export const roadsNow = computed((): Road[] => {
  const v = shown.value
  if (!v?.shuttle) return []
  const S = model.packs.networks[v.scenario.service].stations
  return v.shuttle.stops
    .filter((x) => routes.value.has(x.stop))
    .map((x) => ({
      stop: x.stop,
      name: placeText(S[x.stop].n),
      amap: rides.value.get(x.stop) ?? null,
      plan: x.driveMin,
      runs: x.runs,
      first: x.first,
      last: x.last,
      riders: x.riders,
      late: lateNow.value.get(x.stop) ?? 0,
    }))
    .sort((a, b) => b.runs - a.runs)
})
/** 正在单看的那一条 */
export const roadNow = computed(() => roadsNow.value.find((x) => x.stop === road.value) ?? null)

/** 正在看从检票口走到上客点的几条路时，road 写这个 */
export const WALKS = -1
/** 正在看接驳车怎么绕开散场人流 */
export const SKIRT = -2
/** 交给地图画的：亮哪条线，两头写什么 */
export const solo = computed((): Solo | null => {
  if (road.value === WALKS) return walkIn()
  if (road.value === SKIRT) return skirting()
  const x = roadNow.value,
    path = x && routes.value.get(x.stop)
  if (!x || !path || path.length < 2) return null
  const pts = path.map((p) => world(p[0], p[1])) as Pt[]
  return {
    stop: x.stop,
    walks: [],
    all: pts,
    ends: [
      { name: '上客点', count: '', at: pts[0] },
      {
        name: `下客点 ${x.name}`,
        count: `${Math.round(x.amap ?? x.plan)} 分钟`,
        at: pts[pts.length - 1],
      },
    ],
  }
})

/** 散场人流和绕开它的接驳路线，镜头落在场馆边上 */
function skirting(): Solo | null {
  const x = skirt.value
  if (!x || x.of !== planKey(scenario.value)) return null
  const on = (path: [number, number][]) => path.map((p) => world(p[0], p[1])) as Pt[],
    crowd = x.ways.map(on),
    S = model.packs.networks[scenario.value.service].stations,
    [xs, ys] = [0, 1].map((k) => crowd.flat().map((q) => q[k])),
    box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    tags: Solo['ends'] = []
  // 每条线的字写在画面里能看见的那一头；几条线走同一条路出去的，合成一句
  for (const y of x.cross) {
    if (!y.now) continue
    const pts = on(y.now.path),
      out = pts.findIndex((q) => q[0] < box[0] || q[0] > box[2] || q[1] < box[1] || q[1] > box[3]),
      at = pts[out < 0 ? pts.length - 1 : Math.max(0, out - 1)],
      near = tags.find((z) => Math.hypot(z.at[0] - at[0], z.at[1] - at[1]) < (box[3] - box[1]) * 0.15),
      name = placeText(S[y.stop].n),
      say = `${Math.round(y.was.minutes)} 变 ${Math.round(y.now.minutes)}`
    if (near)
      Object.assign(near, { name: `${near.name}、${name}`, count: `${near.count.replace(' 分钟', '')}，${say} 分钟` })
    else tags.push({ name, count: `${say} 分钟`, at })
  }
  // 「散场人流」写在离这些字最远的地方，不和绿线叠在一起
  const away = (q: Pt) => Math.min(...tags.map((z) => Math.hypot(z.at[0] - q[0], z.at[1] - q[1]))),
    flow = crowd.flat().sort((a, b) => away(b) - away(a))[0]
  return {
    stop: SKIRT,
    walks: [],
    crowd,
    around: x.cross.flatMap((y) => (y.now ? [on(y.now.path)] : [])),
    all: crowd.flat(),
    most: 16,
    ends: [...(flow ? [{ name: '散场人流', count: '', at: flow }] : []), ...tags],
  }
}

/** 从检票口走到上客点的几条路，每条起点写几分钟 */
function walkIn(): Solo | null {
  const x = approachNow.value
  if (!x) return null
  const walks = x.ways.map((w) => ({ pts: w.path.map((p) => world(p[0], p[1])) as Pt[], guess: w.guess }))
  return {
    stop: WALKS,
    walks,
    all: walks.flatMap((w) => w.pts),
    most: 16,
    ends: [
      { name: '上客点', count: '', at: world(x.to[0], x.to[1]) as Pt },
      ...x.ways.map((w, i) => ({ name: x.gates ? '检票口' : '场馆', count: `${w.minutes} 分钟`, at: walks[i].pts[0] })),
    ],
  }
}

/** 去大地图上看这一条：单子收起来，回到整夜，镜头飞过去 */
export function seeRoad(stop: number) {
  selected.value = -1
  near.value = false
  touring.value = false
  songsOn.value = false
  open.value = false
  whole()
  road.value = stop
  if (small.peek())
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
/** 换了方案、点了别的片区、翻开单子、落到站口、开始播放：都不再单看 */
export function watchRoad(): () => void {
  let of = planKey(scenario.peek())
  return effect(() => {
    // 先把要看的都读一遍，再合起来判断：短路求值会漏掉后面几个，它们变了就不知道
    const now = planKey(scenario.value),
      away = [selected.value >= 0, open.value, down.value, songsOn.value, playing.value, !solo.value].includes(true),
      off = away || now !== of
    of = now
    if (off && road.peek() != null) road.value = null
  })
}

/** 单看一条路时，画面四边各让出多少：标题占着左边（手机上占着上边），说明占着右边（手机上占着底下） */
export function roomFor(map: HTMLElement): Pad {
  const o = map.getBoundingClientRect(),
    words = document.createRange(),
    heads = [...document.querySelectorAll('.head > *')]
      .filter((x) => getComputedStyle(x).visibility !== 'hidden')
      .map((x) => {
        words.selectNodeContents(x)
        return words.getBoundingClientRect()
      }),
    card = document.querySelector('.road')?.getBoundingClientRect()
  if (small.peek()) {
    const top = Math.max(0, ...heads.map((r) => r.bottom)) - o.top
    return { l: 88, r: 88, t: Math.min(o.height * 0.6, top + 34), b: (card ? o.bottom - card.top : 30) + 34 }
  }
  const right = Math.max(0, ...heads.filter((r) => r.width).map((r) => r.right)) - o.left
  return {
    // 走路的几条，起点左边还要写字
    l: Math.min(o.width * 0.54, right + (road.peek() === WALKS ? 150 : 70)),
    r: card ? o.right - card.left + 60 : 120,
    t: 96,
    b: 90,
  }
}
