/** 标题下面误差那一行。点开说清楚：大字为什么写这个数，不写正中间那个；哪两项最能把它拉低 */
import { useEffect, useRef, useState } from 'preact/hooks'
import { DOUBTS, spanOf } from '../analysis/doubt.ts'
import { matters, untilText } from '../analysis/dense.ts'
import { bandText, shareText } from '../text/text.ts'
import { about, band, denseNow, model, same, scenario, sense, senseNow, shown, type Told } from '../state/store.ts'
import { toPage } from './Finale.tsx'

export function Why({ t, ok }: { t: Told; ok: boolean }) {
  const [on, setOn] = useState(false),
    box = useRef<HTMLSpanElement>(null),
    r = ok ? band.value : null,
    d = ok ? denseNow.value : null,
    s = scenario.value,
    x = on ? sense.value : null,
    now = shown.value?.totals.strandedAll ?? 0
  useEffect(() => {
    if (!on) return
    if (!same(sense.peek()?.of, s)) void senseNow()
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current!.contains(e.target as Node)) setOn(false)
    }
    addEventListener('pointerdown', away, true)
    addEventListener('keydown', away)
    return () => {
      removeEventListener('pointerdown', away, true)
      removeEventListener('keydown', away)
    }
  }, [on, s])
  // 单动一项，最多能少到几个人：取少得最多的两项
  const cuts = same(x?.of, s)
    ? x!.rows
        .map((q) => ({ key: q.key, to: Math.min(q.low, q.high) }))
        .sort((a, b) => a.to - b.to)
        .filter((q) => now - q.to >= Math.max(50, now * 0.1))
        .slice(0, 2)
    : null
  const mid = r?.mid ?? null
  return (
    <span class="why" ref={box}>
      <button type="button" class="head-range" aria-expanded={on} onClick={() => setOn(!on)}>
        {bandText(r)}
        {mid != null && r!.high >= 10 && <span class="head-mid">，正中间约 {about(mid)}</span>}
      </button>
      {on && r && (
        <span class="why-box" role="note">
          <span>
            大字是约 <b>{about(now)}</b> 人，每一项假设都取默认值：{shareText(t.s.metroShare)}坐地铁
            {`${d && matters(d) ? `，地铁${untilText(d).replace(/\d$/, '$& ')}` : ''}。`.replace(' 。', '。')}
          </span>
          {mid != null && r.high >= 10 && (
            <span>
              把假设一起换 48 组，正中间是约 <b>{about(mid)}</b> 人。
              {Math.abs(mid - now) >= now * 0.1 &&
                (mid < now ? '大字比它高，照大字备车更稳。' : '大字比它低，报预算、定车数照这个数更稳。')}
            </span>
          )}
          <span>
            {!cuts
              ? '哪一项最能把人数拉低，正在算……'
              : !cuts.length
                ? '单独换哪一项，人数都少不了一成。'
                : `最能把人数拉低的是${cuts
                    .map(
                      (q) =>
                        `「${spanOf(DOUBTS.find((y) => y.key === q.key)!, s, model).name}」，换到最有利的一头约 ${about(q.to)} 人`,
                    )
                    .join('；其次是')}。`}
          </span>
          <button type="button" class="link" onClick={() => toPage('basis')}>
            看每一项假设
          </button>
        </span>
      )}
    </span>
  )
}
