import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { about, base, hasLevers, hm, hover, model, num, scenario, selected, shown } from '../state/store.ts'
import { Curve } from './Curve.tsx'
import { Cases } from './Cases.tsx'
import { heededEdges, moreAll, moreSay } from '../live/earlier.ts'
import { tightest } from '../analysis/tight.ts'
import { afterText, placeText } from '../text/text.ts'
import { AmapRoute } from './AmapRoute.tsx'
import type { View } from '../state/view.ts'

export function Who() {
  const v = shown.value
  if (!v || !base.value) return <p class="wait">正在推算第一场散场……</p>
  const t = v.totals
  const lost = t.stranded || 1,
    k = tightest(model, v)
  return (
    <>
      <Curve />
      <section>
        <h2>他们为什么赶不上</h2>
        <div
          class="why"
          role="img"
          aria-label={`走出场馆时已经没车 ${num(t.tooLate)} 人；排队或挤不上车误点 ${num(t.queued)} 人`}
        >
          <span class="why-late" style={{ flexGrow: t.tooLate / lost }} />
          <span class="why-queue" style={{ flexGrow: t.queued / lost }} />
        </div>
        <dl class="why-list">
          <div>
            <dt>
              <i class="swatch s-late" />
              走出场馆时，已经没车能到家
            </dt>
            <dd>{about(t.tooLate)} 人</dd>
          </div>
          <div>
            <dt>
              <i class="swatch s-queue" />
              本来赶得上，被排队或满员耽误
            </dt>
            <dd>{about(t.queued)} 人</dd>
          </div>
        </dl>
        {k && k.share >= 0.3 && t.stranded >= 1 && (
          <p class="note">
            约 {about(k.n)} 人最晚都得坐同一趟车：{hm(k.dep)} {k.station}开出的{afterText(k.line)}往{k.toward}，
            {hm(k.at)} 以后才走出场馆就赶不上了。
          </p>
        )}
        <p class="note">
          {t.stranded < 1
            ? '没有人赶不上。'
            : t.queued < 1
              ? '都是走出场馆时就没车了，跟排队无关。'
              : t.queued > t.tooLate
                ? '更多的人本来赶得上，但队伍还没排完，末班就开走了。'
                : '更多的人一走出场馆就没车了。'}
          {t.maxWaitMin >= 1 && `进站加候车，等得最久的人等了 ${Math.round(t.maxWaitMin)} 分钟。`}走去车站按每分钟{' '}
          {v.scenario.pace} 米算。
        </p>
      </section>
      <section>
        <h2>他们差多远</h2>
        <Gap g={v.gap} />
      </section>
      <Areas v={v} />
      <Cases />
    </>
  )
}

/** 片区表先给前几个；再展开，先看人多的那些 */
const FIRST = 10,
  MANY = 20
/** 展开到哪一层：只看前几个，人多的都看，全部都看 */
type Depth = 'first' | 'many' | 'all'
/** 从多到少排好的人数，每一层列几个 */
export function depths(lost: number[]): Record<Depth, number> {
  const all = lost.length,
    first = Math.min(FIRST, all)
  // 表里的人数是四舍五入的，写着 20 的就算 20
  return { first, many: Math.max(first, lost.filter((x) => Math.round(x) >= MANY).length), all }
}

function Areas({ v }: { v: View }) {
  const [depth, setDepth] = useState<Depth>('first')
  const box = useRef<HTMLElement>(null),
    had = useRef(0)
  const S = model.packs.networks[v.scenario.service].stations
  const rows = [...v.demand.keys()]
    .filter((d) => v.demand[d] > 0 && v.stranded[d] >= 1)
    .sort((a, b) => v.stranded[b] - v.stranded[a])
  const n = depths(rows.map((d) => v.stranded[d])),
    list = rows.slice(0, n[depth]),
    rest = n.all - n.many,
    long = list.length > n.first,
    more = moreAll(v)
  // 指针还停在某一行上就按了返回，地图别一直亮着那一片
  useEffect(
    () => () => {
      hover.value = -1
    },
    [],
  )
  // 展开时焦点落在新出来的第一行；收起时人可能已经翻到很下面，把表头带回眼前，焦点落在第一行
  useLayoutEffect(() => {
    const el = box.current!,
      from = had.current
    had.current = list.length
    if (!from) return
    const top = parseFloat(getComputedStyle(el).scrollMarginTop)
    if (depth === 'first' && el.getBoundingClientRect().top < top) el.scrollIntoView()
    el.querySelectorAll<HTMLElement>('tbody th button')[depth === 'first' ? 0 : from]?.focus({ preventScroll: true })
  }, [depth])
  return (
    <section class={`who-areas${long ? ' is-long' : ''}`} ref={box}>
      <h2>哪些片区受影响最大</h2>
      {long && (
        <div class="who-bar">
          <span>{list.length < n.all ? `${MANY} 人以上的 ${list.length} 个` : `全部 ${n.all} 个`}</span>
          <button class="more" onClick={() => setDepth('first')}>
            只看前 {FIRST} 个
          </button>
        </div>
      )}
      <table class="areas">
        <thead>
          <tr>
            <th scope="col">片区</th>
            <th scope="col">建议不晚于</th>
            <th scope="col">赶不上</th>
          </tr>
        </thead>
        <tbody>
          {list.map((d, k) => (
            <tr
              key={d}
              class={selected.value === d ? 'on' : ''}
              onPointerEnter={() => (hover.value = d)}
              onPointerLeave={() => (hover.value = -1)}
              onClick={() => (selected.value = selected.value === d ? -1 : d)}
            >
              <th scope="row">
                <button>{placeText(S[d].n)}</button>
                {k < FIRST && <AmapRoute v={v} d={d} />}
              </th>
              <When v={v} d={d} />
              <td class="n">
                <span class="bar" style={{ width: `${(v.stranded[d] / v.stranded[rows[0]]) * 46}px` }} />
                {about(v.stranded[d])}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.length < n.many ? (
        <button class="more" onClick={() => setDepth('many')}>
          展开 {MANY} 人以上的 {n.many} 个片区
        </button>
      ) : (
        list.length < n.all && (
          <button class="more" onClick={() => setDepth('all')}>
            展开其余 {rest} 个，每个不到 {MANY} 人
          </button>
        )
      )}
      <p class="note">
        点一行看怎么走。「建议不晚于」算上了排队；「车次极限」按不排队算，过了就没车。没列出的片区，按这场人流都赶得上，或者就在场馆附近。高德的路线按你点开那一刻的车次给。
        {list.some((d) => heededEdges(v, d).by) &&
          `写着「高德更早，照它走」的，是高德给的末班更早。${more == null ? '' : `${moreSay(more)}，表里的人数没有加。`}`}
      </p>
      <p class="note">
        片区以地铁站命名。能坐到离那一站 {v.scenario.lastMile} 公里以内、再骑车或短途打车的，算能到家。
        {hasLevers(scenario.value) && '这里已经计入你选的对策。'}
      </p>
    </section>
  )
}

/** 走出场馆的两个时刻：算上排队还稳妥的写大字，不排队的极限写小字。名字和协调会单一致 */
function When({ v, d }: { v: View; d: number }) {
  const { at, sure, by } = heededEdges(v, d),
    end = v.scenario.end,
    // 高德核过而且更早的，照它写
    amap = by && <small>高德更早，照它走</small>
  if (at < 0) return <td class="n">坐不到</td>
  if (at < end)
    return (
      <td class="n">
        <span class="sober">散场前就没车</span>
        <small>车次极限 {hm(at)}</small>
        {amap}
      </td>
    )
  if (sure >= at)
    return (
      <td class="n">
        {hm(at)}
        {amap}
      </td>
    )
  return (
    <td class="n">
      {sure < end ? <span class="sober">散场就得走</span> : hm(sure)}
      <small>车次极限 {hm(at)}</small>
      {amap}
    </td>
  )
}

/** 赶不上不等于困在场馆：很多人能先坐一段 */
function Gap({ g }: { g: View['gap'] }) {
  const all = g.near + g.here + g.mid + g.far
  if (all < 1) return <p class="note">没有人赶不上。</p>
  const rows: [string, number, string][] = [
    ['能先坐到离家 5 公里以内', g.near, 'g-near'],
    ...(g.here >= 1 ? [['家离场馆不到 5 公里，直接骑车或打车', g.here, 'g-here'] as [string, number, string]] : []),
    ['只能坐到离家 5 到 15 公里', g.mid, 'g-mid'],
    ['离家还有 15 公里以上', g.far, 'g-far'],
  ]
  return (
    <>
      <div class="why" role="img" aria-label={rows.map(([n, x]) => `${n} ${num(x)} 人`).join('；')}>
        {rows.map(([n, x, k]) => x > 0 && <span key={n} class={k} style={{ flexGrow: x / all }} />)}
      </div>
      <dl class="why-list">
        {rows.map(([n, x, k]) => (
          <div key={n}>
            <dt>
              <i class={`swatch ${k}`} />
              {n}
            </dt>
            <dd>{about(x)} 人</dd>
          </div>
        ))}
      </dl>
      <p class="note">按各人排完队时还开着的车次算，都是直线距离。能先坐一段的，坐到那里再短途打车。</p>
    </>
  )
}
