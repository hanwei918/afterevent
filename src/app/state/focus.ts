/** 运行图画什么：哪几条线，或者点开的片区怎么坐；车上各有多少人 */
import { signal } from '@preact/signals'
import { model, selected, shown } from './store.ts'
import { ask } from './client.ts'
import { small } from './layout.ts'
import { lastOf } from '../analysis/last.ts'
import { linesOf } from '../text/diagram.ts'
import type { Flow } from '../analysis/flow.ts'
import type { View } from './view.ts'

/** 选了看哪些线。空的是默认那几条，ALL 是要紧的全画，其余是线名：记名字，换时刻表也不乱 */
export const look = signal('')
export const ALL = '*'

const known = new WeakMap<View, ReturnType<typeof linesOf>>()
/** 要紧的线，见 linesOf */
export function keyLines(v: View): ReturnType<typeof linesOf> {
  let x = known.get(v)
  if (!x) known.set(v, (x = linesOf(model, v)))
  return x
}
/** 现在画哪几条线 */
export function linesIn(v: View): number[] {
  const { main, all } = keyLines(v),
    i = model.packs.networks[v.scenario.service].lines.findIndex((l) => l.n === look.value)
  if (i >= 0) return [i]
  // 手机上一次只画一条，画多了看不清
  return small.value ? main.slice(0, 1) : look.value === ALL ? all : main
}
/** 点开的片区：最晚的那种坐法。整夜都坐不到、或者一站地铁也不坐的，没有行程图 */
export function tripIn(v: View) {
  const d = selected.value
  if (d < 0 || v.demand[d] <= 0) return null
  const { at, plan } = lastOf(model, v, d)
  return plan?.legs.length ? { d, at, plan } : null
}

/** 每趟车每一段有多少散场观众。结果一出来就在后台算好，展开时不用等 */
export const riders = signal<{ v: View; f: Flow | null } | null>(null)
/** 换了设定，旧图最多留这么久；还没算好就先换图，粗细后补 */
const PATIENCE = 500
export function countRiders(): () => void {
  let late = 0
  const stop = shown.subscribe((v) => {
    clearTimeout(late)
    if (!v || riders.peek()?.v === v) return
    const put = (f: Flow | null) => {
      if (shown.peek() !== v) return
      clearTimeout(late)
      riders.value = { v, f }
    }
    late = setTimeout(put, riders.peek() ? PATIENCE : 0, null) as unknown as number
    ask<Flow | null>({ kind: 'flow', scenario: v.scenario }, 'runs').then(
      (f) => f && put(f),
      () => put(null),
    )
  })
  return () => {
    clearTimeout(late)
    stop()
  }
}
