import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { base, hm, model, selected, shown } from '../state/store.ts'
import { small } from '../state/layout.ts'
import { about, afterText, placeText } from '../text/text.ts'
import { AmapRoute } from './AmapRoute.tsx'
import { CheckOne } from './Connect.tsx'
import { heeded, moreAt, moreSay } from '../live/earlier.ts'
import { checked } from '../live/live.ts'
import type { View } from '../state/view.ts'

/** 屏幕窄的时候，卡片会压着标题：先收窄，收到底还压着就挪到标题下面 */
const LEAST = 236
function clear(el: HTMLElement) {
  const head = document.querySelector('.head-answer'),
    map = document.querySelector('.map'),
    words = document.createRange()
  if (!head || !map) return
  const fit = () => {
    el.style.width = el.style.top = el.style.maxHeight = ''
    const me = el.getBoundingClientRect(),
      all = map.getBoundingClientRect()
    // 答案摊开时卡片是藏着的
    if (!me.width) return
    words.selectNodeContents(head)
    const text = words.getBoundingClientRect(),
      // 单子正在滑，横着的位置以停住以后为准
      right = all.right - parseFloat(getComputedStyle(el).right),
      room = right - text.right - 14
    if (text.bottom < me.top || room >= me.width) return
    if (room >= LEAST) el.style.width = `${room}px`
    else {
      const top = text.bottom - all.top + 10
      el.style.top = `${top}px`
      el.style.maxHeight = `calc(100% - var(--tl-h, 230px) - ${top + 12}px)`
    }
  }
  fit()
  const ro = new ResizeObserver(fit)
  ro.observe(el)
  ro.observe(head)
  ro.observe(map)
  return () => {
    ro.disconnect()
    el.style.width = el.style.top = el.style.maxHeight = ''
  }
}

/** 点中一个片区后的行程卡 */
export function AreaCard() {
  const d = selected.value,
    v = shown.value
  return d < 0 || !v || v.demand[d] <= 0 ? null : <Card key={d} d={d} v={v} />
}
function Card({ d, v }: { d: number; v: View }) {
  const s = v.scenario,
    compact = small.value
  const pack = model.packs.networks[s.service],
    S = pack.stations
  // 高德核过而且更早的，照它写；was 是我们自己算的
  const x = useMemo(() => heeded(v, d), [v, d, checked.value, base.value]),
    j = x.plan,
    moved = !!x.was && x.was.at !== x.at
  const [more, setMore] = useState(false)
  const from = useRef<Element | null>(null)
  const close = () => {
    selected.value = -1
    const el = from.current
    if (el instanceof HTMLElement && el.isConnected && el !== document.body) el.focus({ preventScroll: true })
  }
  useEffect(() => {
    from.current = document.activeElement
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [])
  // 手机上往下翻过大半屏就自己收起，不一直挡着
  useEffect(() => {
    if (!compact) return
    const y = scrollY,
      off = () => {
        if (Math.abs(scrollY - y) > innerHeight * 0.6) selected.value = -1
      }
    addEventListener('scroll', off, { passive: true })
    return () => removeEventListener('scroll', off)
  }, [compact])
  const box = useRef<HTMLElement>(null)
  useLayoutEffect(() => (compact ? undefined : clear(box.current!)), [compact])
  const name = placeText(S[d].n),
    lost = v.stranded[d],
    bus = v.bus[d]
  const full = !compact || more
  /** 散场前就没车；散场后还有车，但排队会让一部分人赶不上 */
  const gone = x.at >= 0 && x.at < s.end,
    tight = !gone && x.sure < x.at
  return (
    <aside class="area" ref={box} aria-label={`${name}的行程`}>
      <button class="area-x" aria-label="关闭" onClick={close}>
        ×
      </button>
      <h3>{name}</h3>
      <p class="area-big">
        {x.at < 0 ? (
          '这一夜坐地铁到不了'
        ) : gone ? (
          '散场前就没车'
        ) : !tight ? (
          <>
            最晚 <b>{hm(x.at)}</b> 走出场馆
          </>
        ) : x.sure < 0 ? (
          '散场就得走'
        ) : (
          <>
            建议不晚于 <b>{hm(x.sure)}</b> 走出场馆
          </>
        )}
      </p>
      {(gone || tight) && (
        <p class="area-edge">
          车次极限 <b>{hm(x.at)}</b>
          {gone ? ` 走出场馆，比散场早 ${s.end - x.at} 分钟` : '，不排队才赶得上'}
        </p>
      )}
      {moved && (
        <p class="area-heed">
          高德给的更早，照它走；我们按时刻表算是 {hm(x.was!.at)}。{lost >= 1 && `${moreSay(moreAt(v, d), true)}。`}
        </p>
      )}
      {x.at >= s.end && x.sure !== -1 && <p class="area-edge">没算安检和下站台，请再早 5 分钟</p>}
      <p>
        {lost >= 1
          ? `约 ${about(lost)} 人赶不上${bus >= 1 ? `，另有 ${about(bus)} 人坐接驳车` : ''}。`
          : bus >= 1
            ? `约 ${about(bus)} 人坐接驳车。`
            : x.at >= s.end
              ? '按这场的人流，这里的人都能赶上。'
              : ''}
        {x.ride != null && `${x.at < 0 ? '从场馆' : '再晚只能从场馆'}骑车或打车，直线约 ${x.ride.toFixed(1)} 公里。`}
      </p>
      {!full && j && (
        <button class="area-more" onClick={() => setMore(true)}>
          看走法
        </button>
      )}
      {full && (
        <>
          {j && (
            <>
              <h4>{gone ? '提前走的话，最后一种坐法' : '极限这一班怎么坐'}</h4>
              <ol class="legs">
                <li>
                  走到{placeText(S[j.station].n)}站，{j.walk} 分钟
                </li>
                {j.legs.map((l) => (
                  <li key={l.trip} style={{ '--c': pack.lines[l.line].c }}>
                    {hm(l.dep)} {placeText(S[l.from].n)}，坐{afterText(pack.lines[l.line].n)}
                    <span>
                      {hm(l.arr)} 到{placeText(S[l.to].n)}
                    </span>
                  </li>
                ))}
                {j.off !== d && (
                  <li>
                    {j.lastKm > 1.2 ? '骑车或打车' : '步行'}约 {j.last} 分钟到{name}一带，直线 {j.lastKm.toFixed(1)}{' '}
                    公里
                  </li>
                )}
              </ol>
              {j.off !== d && (
                <p class="note">
                  {x.strict >= s.end
                    ? `想一直坐到${name}站，要在 ${hm(x.strict)} 前走出场馆。${x.was && !moved ? '高德给的更早，照它写。' : ''}`
                    : `散场后已经坐不到${name}站本身。`}
                </p>
              )}
            </>
          )}
          {x.at >= 0 && <CheckOne d={d} />}
        </>
      )}
      <AmapRoute v={v} d={d} />
    </aside>
  )
}
