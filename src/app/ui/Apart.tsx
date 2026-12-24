import '../styles/apart.css'
import { signal } from '@preact/signals'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ask } from '../state/client.ts'
import { busSay, howOf, rowsOf, type Apart as Four, type Row } from '../analysis/apart.ts'
import { model, same, scenario } from '../state/store.ts'
import { Fold } from './Fold.tsx'
import type { Scenario } from '../state/scenario.ts'

/** 算到哪儿给到哪儿；记着是哪一场的，换了场次就不再显示 */
const four = signal<{ of: Scenario; x: Four } | null>(null)
const bad = signal(false)
/** 正在算哪一场：来回翻页时不从头重算 */
let doing: Scenario | null = null
async function apartNow() {
  const of = scenario.peek(),
    put = (x: Four | null) => {
      if (x && same(of, scenario.peek())) four.value = { of, x }
    }
  if (same(doing, of)) return
  doing = of
  bad.value = false
  try {
    put(await ask<Four | null>({ kind: 'apart', scenario: of }, 'apart', put))
  } catch {
    // 别的结果都不靠它，算不出来就只在这一节说
    if (same(of, scenario.peek())) bad.value = true
  }
  if (doing === of) doing = null
}

/** 没放进误差范围的四条，单独算。翻到这一节才开始算，不耽误打开这一页 */
export function Apart() {
  const s = scenario.value,
    box = useRef<HTMLDivElement>(null),
    [near, setNear] = useState(false),
    x = same(four.value?.of, s) ? four.value!.x : null
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return setNear(true)
    const io = new IntersectionObserver((xs) => setNear(xs[xs.length - 1].isIntersecting), { rootMargin: '160px' })
    io.observe(box.current!)
    return () => io.disconnect()
  }, [])
  const done = !!x && (x.bus === null || !!x.bus?.slow)
  useEffect(() => {
    if (!near || done) return
    const t = setTimeout(() => void apartNow(), 400)
    return () => clearTimeout(t)
  }, [near, s])
  const rows = x && rowsOf(x, (i) => model.packs.networks[s.service].stations[i].n),
    blank = rowsOf({ now: 0 }, () => '')
  return (
    <Fold title="另外四条，单独算" say="查不到实测，没放进误差范围。一次只改一条。">
      <div ref={box} />
      <p>查不到实测，都是假设，没放进前面的误差范围。一次只改一条，看赶不上的人变成多少。仿真估算。</p>
      <List xs={(rows ?? blank).own} bad={bad.value} />
      <p class="ap-bus">{busSay(x?.bus)}</p>
      <List xs={(rows ?? blank).bus} bad={bad.value} />
      {done && (
        <details class="bs-knobs">
          <summary>这几条怎么算的</summary>
          <dl class="src">
            {howOf(x, s.lastMile).map((y) => (
              <div key={y.name}>
                <dt>{y.name}</dt>
                <dd>{y.text}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </Fold>
  )
}

function List({ xs, bad }: { xs: Row[]; bad: boolean }) {
  if (!xs.length) return null
  return (
    <ul class="ap">
      {xs.map((y) => (
        <li key={y.id}>
          <h3>
            {y.name}
            <small>{y.if}</small>
          </h3>
          <p class="ap-n">
            {y.to ? (
              <>
                {y.from && <small>{y.from}</small>}
                <b>{y.to}</b>
              </>
            ) : (
              <small>{bad ? '没算出来' : '正在算……'}</small>
            )}
          </p>
          {y.say && <p class="ap-say">{y.say}</p>}
        </li>
      ))}
    </ul>
  )
}
