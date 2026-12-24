/** 散场后回填：协调会单页最下面的一节。一格一格敲实际的数，和单子上估的并排，说先改哪一项。
 *  怎么比、怎么说在 review.ts，数存在哪在 refill.ts */
import { useEffect, useState } from 'preact/hooks'
import { ask } from '../state/client.ts'
import { fill, real, wipe } from '../state/refill.ts'
import {
  adviceOf,
  clockOf,
  diffText,
  estText,
  fitSay,
  isClock,
  isOff,
  linesOf,
  type Cell,
  type Change,
  type Fit,
  type Try,
} from '../sheet/review.ts'
import type { Runsheet } from '../sheet/runsheet.ts'
import type { Scenario } from '../state/scenario.ts'
import { at } from '../text/text.ts'
import { model, same, scenario, set } from '../state/store.ts'
import '../styles/refill.css'

/** 让引擎试一遍改成多少。边打字边改的，停手半秒再算 */
function useFit(s: Scenario, tries?: Try): Fit | null {
  const [got, setGot] = useState<{ of: string; f: Fit } | null>(null),
    of = tries ? JSON.stringify([s, tries]) : ''
  useEffect(() => {
    if (!tries) return
    let live = true
    const id = setTimeout(() => {
      ask<Fit | null>({ kind: 'fit', scenario: s, tries }, 'fit').then(
        (f) => live && f && setGot({ of, f }),
        () => {},
      )
    }, 500)
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [of])
  return got?.of === of ? got.f : null
}

/** s 是单子照着排的那一场，和 r 是一套 */
export function Refill({ r, s }: { r: Runsheet; s: Scenario }) {
  const x = real.value,
    { filled, off, first, more } = adviceOf(model, s, r, x),
    got = useFit(s, first?.tries),
    said = got && first?.tries ? fitSay(model, s, got) : null,
    change = first?.change ?? said?.change,
    // 填过的一进来就摊开；之后开合听人的，清空一格重打时不能自己合上
    [open, setOpen] = useState(filled > 0),
    // 刚套用、刚改了设定，单子还没重算完：先别让人照着旧的再点一次
    late = !same(s, scenario.value)
  return (
    <section class="doc-set rf no-print">
      <h3>散场后回填</h3>
      <p class="rf-say">这张单子还没拿当晚的实际对过。散场后把实际的数填上，就知道先改哪一项，下一场用。</p>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{filled ? `填了 ${filled} 格，${off ? `${off} 格对不上` : '都对得上'}` : '填实际的数'}</summary>
        <div class="rf-list">
          <p class="rf-head" aria-hidden="true">
            <span />
            <span>估的</span>
            <span>实际的</span>
          </p>
          {linesOf(r).map(({ cells }) => (
            <div key={cells[0].key} class="rf-set">
              {cells.map((c) => (
                <Box key={c.key} c={c} x={x[c.key]} />
              ))}
            </div>
          ))}
        </div>
        <p class="note">
          问不到的空着，不要估。「还剩多少人」把先前已经叫到车走的也算上。只存在这台浏览器和网址里，不上传；换了场馆、日期，各存各的。
        </p>
        {filled > 0 && (
          <button class="quiet" onClick={wipe}>
            全部清掉
          </button>
        )}
      </details>
      {filled > 0 && (
        <div class="rf-out" aria-live="polite">
          {late ? (
            <p>正在照新的设定重算……</p>
          ) : (
            <>
              {first && (
                <>
                  {change ? <Next x={change} why={first.why} say={said?.say} /> : <p>{first.why}</p>}
                  {!change && first.tries && <p>{said ? said.say : '正在一个数一个数地试，看改成多少对得上……'}</p>}
                </>
              )}
              {more.map((y) => (
                <p key={y}>{y}</p>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  )
}

/** 先改的那一项，和套用的按钮 */
function Next({ x, why, say }: { x: Change; why: string; say?: string }) {
  return (
    <div class="rf-next">
      <h4>先改这一项</h4>
      <p class="rf-what">
        {x.name}
        <b>
          {x.from} 改成 {x.to}
        </b>
      </p>
      <p>
        {why}
        {say}
      </p>
      <button class="primary" onClick={() => set(x.patch)}>
        套用到这一场
      </button>
      <p class="note">首屏和单子都会重算。想退回去，在「依据」页改。</p>
    </div>
  )
}

/** 一格：叫什么、估的、实际的。对不上的标红 */
function Box({ c, x }: { c: Cell; x?: number }) {
  const off = x != null && isOff(c, x),
    say =
      x == null
        ? ''
        : `${off ? '对不上' : '对得上'}，${diffText(c, x)}${isClock(c.key) && x >= 1440 ? '，按次日算' : ''}`
  return (
    <label class={off ? 'rf-row is-off' : 'rf-row'}>
      <span class="rf-name">
        {c.what}
        {say && <small>{say}</small>}
      </span>
      <span class="rf-est">{estText(c)}</span>
      {isClock(c.key) ? <Clock c={c} x={x} /> : <Count c={c} x={x} />}
    </label>
  )
}
function Clock({ c, x }: { c: Cell; x?: number }) {
  return (
    <span class="rf-in">
      <input
        type="time"
        value={x == null ? '' : at(x % 1440)}
        aria-label={`${c.what}，实际`}
        onInput={(e) => fill(c.key, clockOf(e.currentTarget.value))}
      />
    </span>
  )
}
/** 数字框：打字时照人打的样子留着，不替他改 */
function Count({ c, x }: { c: Cell; x?: number }) {
  const [text, setText] = useState(x == null ? '' : String(x)),
    numOf = (t: string) => {
      const d = t.replace(/\D/g, '').slice(0, 6)
      return d ? +d : null
    }
  useEffect(() => {
    if (numOf(text) !== (x ?? null)) setText(x == null ? '' : String(x))
  }, [x])
  return (
    <span class="rf-in">
      <input
        type="text"
        inputMode="numeric"
        autocomplete="off"
        value={text}
        aria-label={`${c.what}，实际多少${c.unit}`}
        onInput={(e) => {
          setText(e.currentTarget.value)
          fill(c.key, numOf(e.currentTarget.value))
        }}
      />
      <i>{c.unit}</i>
    </span>
  )
}
