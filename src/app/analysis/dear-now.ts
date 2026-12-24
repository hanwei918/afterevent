/** 返场那一排下面的一句：唱起来以后，在后台把第 1 首和最贵的那一首各推演一遍，见 dear.ts */
import { effect, signal } from '@preact/signals'
import { ask } from '../state/client.ts'
import { dearOf, dearText } from './dear.ts'
import { encore, songs, withSongs } from './encore.ts'
import { small } from '../state/layout.ts'
import { model, same } from '../state/store.ts'
import type { View } from '../state/view.ts'

/** 这一排返场的解释。唱起来、曲线算到了才在后台算，没算好是 null */
export const dear = signal<{ of: string; text: string } | null>(null)
/** 这一排是哪一场的：换了一首不用重算 */
export const dearKey = () => (encore.value ? JSON.stringify(withSongs(0)) : '')
let turn = 0,
  wait: ReturnType<typeof setTimeout> | undefined
effect(() => {
  const of = dearKey(),
    list = of ? songs(small.value ? 5 : 6) : [],
    n = list.find((x) => x.top)?.n
  if (!n || dear.peek()?.of === of) return
  const add = list.map((x) => x.add!),
    mine = ++turn,
    ends = [...new Set([0, 1, n - 1, n])]
  clearTimeout(wait)
  // 主要结果先算，停手一会儿再算这个
  wait = setTimeout(async () => {
    const got = new Map<number, View>()
    for (const k of ends) {
      const s = withSongs(k)
      if (!s || mine !== turn) return
      const v = await ask<View | null>({ kind: 'solve', scenario: s }, 'dear').catch(() => null)
      if (!v || mine !== turn || !same(v.scenario, s)) return
      got.set(k, v)
    }
    const x = dearOf(model, [got.get(0)!, got.get(1)!], [got.get(n - 1)!, got.get(n)!])
    if (x) dear.value = { of, text: dearText(x, add, n) }
  }, 900)
})
