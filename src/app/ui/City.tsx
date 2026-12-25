/** 全城散场时刻图：同一场演出，办在哪能散得更晚。左边一面灯，底下拖时刻，右边是选中的站和从图里看出来的事 */
import { useEffect, useRef, useState } from 'preact/hooks'
import { signal } from '@preact/signals'
import { clock } from '../../engine/network.ts'
import {
  BANDS,
  bandOf,
  factsOf,
  lastOf,
  lastText,
  noteOf,
  rangeOf,
  spanText,
  stillOk,
  tally,
  versus,
  type AtlasData,
} from '../analysis/atlas.ts'
import {
  atlas,
  bandNames,
  called,
  canExtend,
  choose,
  counts,
  dimming,
  holdAt,
  holdText,
  isLooking,
  look,
  lookAt,
  lookText,
  nowText,
  okText,
  openAtlas,
  people,
  pickOf,
  ringTable,
  SOONEST,
} from '../state/city.ts'
import { hallsNear, type Hit } from '../state/find.ts'
import { amapRest, config } from '../live/amap.ts'
import { LINES_SAY } from '../live/amap-used.ts'
import { checkCity, cityChecks, citySay } from '../live/city.ts'
import { canQuery } from '../../amap/config.ts'
import { searchUri } from '../../amap/uri.ts'
import { city } from '../state/page.ts'
import { packs } from '../state/store.ts'
import { placeText } from '../text/text.ts'
import { DARK, LAMPS, LIT } from '../map/atlas.ts'
import type { MapData } from '../map/stage.ts'
import { CityMap, only, showPick, strayed } from './CityMap.tsx'
import { Finder } from './Finder.tsx'
import { landOn, TopLine } from './PageSwitch.tsx'

/** 播放停在哪了，只给读屏用 */
const ended = signal('')

export function City({ data }: { data: MapData }) {
  const d = atlas.value,
    ready = d && d !== 'lost' ? d : null,
    [busy, setBusy] = useState(false),
    { service, people: size, extended, at } = city.value,
    dragged = at != null
  useEffect(() => {
    void openAtlas()
    const stop = () => dim(null)
    // 按了返回：正放着的停下，听网址的
    addEventListener('hashchange', stop)
    return () => {
      stop()
      only.value = null
      removeEventListener('hashchange', stop)
    }
  }, [])
  // 换了一张图，或者图例换成「来得及、来不及」两行，原来指着的那一档可能不在了，这里替它放开
  useEffect(() => {
    only.value = null
  }, [dragged, service, size, extended])
  // 刚打开时不念，换了什么才念
  const now = ready ? aloud(ready) : '',
    first = useRef(''),
    heard = useRef(false)
  first.current ||= now
  heard.current ||= now !== first.current
  return (
    <div class="city">
      <main class={`city-night${strayed.value ? ' is-strayed' : ''}`}>
        <Head d={ready} />
        {ready ? (
          <CityMap data={data} d={ready} onPick={(name) => pickStation(ready, name)} />
        ) : (
          <div class="city-map" />
        )}
        {ready && <Key d={ready} />}
        <Deck d={ready} />
      </main>
      <aside class="city-sheet" aria-label="选中的站和从图里看出来的事">
        {ready ? (
          <>
            {/* 没点站时先说从图里看出来的事，点了站就把那一站放在最前 */}
            {!pickedIn(ready) && <Facts d={ready} />}
            <Chosen d={ready} key="chosen" />
            {pickedIn(ready) && <Facts d={ready} />}
            <Rings d={ready} />
            <Asked />
            <p class="note">{noteOf(ready)}</p>
          </>
        ) : d === 'lost' ? (
          <p class="note strong" role="alert">
            全城图没有加载出来。
            <button
              class="quiet"
              onClick={() => {
                if (busy) return
                setBusy(true)
                void openAtlas().finally(() => setBusy(false))
              }}
            >
              {busy ? '正在加载' : '重新加载'}
            </button>
          </p>
        ) : (
          <p class="wait">正在加载全城图……</p>
        )}
      </aside>
      <p class="city-aloud" role="status">
        {ended.value || (heard.current && now)}
      </p>
    </div>
  )
}

/** 高德核过没有：接了高德，当场抽几个场馆核；没接，说首末站末班核过 */
function Asked() {
  const on = canQuery(config.value),
    x = cityChecks.value,
    /** 高德给了全程坐地铁走法的才比得了，别的只在末尾提一句 */
    ok = x?.rows.filter((r) => r.amap != null) ?? [],
    none = (x?.rows.length ?? 0) - ok.length
  useEffect(() => (on ? checkCity() : undefined), [on])
  return (
    <section class="city-asked" role="status">
      {!on ? (
        <p>{LINES_SAY}。</p>
      ) : !ok.length ? (
        <p>
          {!x || x.busy
            ? '正在请高德核四个场馆的末班……'
            : `${LINES_SAY}。${none ? '这次抽查的几处，高德没给全程坐地铁的走法' : '高德这次没查成'}。`}
        </p>
      ) : (
        <>
          <p>
            <b>
              高德 {clock(x!.at)} 核了 {ok.length} 个场馆
            </b>
            ，各抽最难回家的一个片区：{citySay(ok)}。{!x!.busy && none > 0 && `另有 ${none} 处没有全程坐地铁的走法。`}
          </p>
          <ul>
            {ok.map((r) => (
              <li key={r.venue}>
                {r.venue}去{placeText(r.area)}
                <span>
                  {r.amap == null
                    ? '高德没给全程坐地铁的走法'
                    : r.ours < 0
                      ? '散场时已经没车'
                      : r.amap === r.ours
                        ? '一分钟不差'
                        : `高德${r.amap < r.ours ? '早' : '晚'} ${Math.abs(r.amap - r.ours)} 分钟`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function Head({ d }: { d: AtlasData | null }) {
  const c = city.value,
    can = canExtend(c),
    n = d?.stations.length ?? packs.value!.networks.weekend.stations.length,
    day = c.service === 'weekend' ? '周末' : '工作日'
  return (
    <header class="city-head">
      <TopLine />
      <h1>
        <span class="bit">同一场演出，</span>
        <span class="bit">办在哪能散得更晚</span>
      </h1>
      <div class="city-set">
        <div class="city-seg" role="group" aria-label="哪张时刻表">
          {(['weekend', 'weekday'] as const).map((s) => (
            <button key={s} aria-pressed={c.service === s} onClick={() => look({ service: s })}>
              {s === 'weekend' ? '周末' : '工作日'}
            </button>
          ))}
        </div>
        <div class="city-seg" role="group" aria-label="来多少人">
          {(d?.sizes ?? [5000, 10000, 30000, 60000]).map((s, i, all) => (
            <button
              key={s}
              aria-label={`${people(s)}人`}
              aria-pressed={c.people === s}
              onClick={() => look({ people: s })}
            >
              {people(s)}
              {i === all.length - 1 && '人'}
            </button>
          ))}
        </div>
        <button
          class="city-late"
          aria-pressed={c.extended}
          disabled={!can}
          onClick={() => look({ extended: !c.extended })}
        >
          所有线路末班延 30 分钟
          {!can && <small>只算过周末 1 万人</small>}
        </button>
      </div>
      <p class="city-sub">
        把一场 {people(c.people)}人的演出，挨个搬到北京 {n} 个地铁站旁边。{day}
        {c.extended && '，所有线路末班都延 30 分钟'}，最晚几点散场，打算坐地铁的人还有{' '}
        {Math.round(100 * (1 - (d?.goal ?? 0.05)))}% 到得了家？
      </p>
    </header>
  )
}

/** 图例：每一档各有几个站，最晚的在前。指着一档，图上只留这一档 */
function Key({ d }: { d: AtlasData }) {
  // 旧浏览器的 click 不说是鼠标还是手指，按下时先记着；键盘没有按下这一步
  const by = useRef('')
  const c = city.value,
    row = lastOf(d, pickOf(d, c)),
    n = tally(row),
    names = bandNames(d.step)
  if (c.at != null) {
    const ok = stillOk(row, c.at)
    return (
      <div class="city-key">
        <h2>{clock(c.at)} 散场</h2>
        <ul>
          <li class="is-plain">
            <i style={{ background: LIT }} />
            来得及<b>{ok} 个站</b>
          </li>
          <li class="is-plain">
            <i style={{ background: DARK }} />
            来不及<b>{row.length - ok} 个站</b>
          </li>
        </ul>
        <p>来得及，是说坐地铁的人里，赶不上的不超过 {Math.round(d.goal * 100)}%。</p>
      </div>
    )
  }
  return (
    <div class="city-key is-bands">
      <h2>最晚几点散场</h2>
      <ul class={only.value == null ? '' : 'is-one'}>
        {names
          .map((name, k) => (
            <li key={k}>
              <button
                aria-label={`${name}，${n[k]} 个站`}
                aria-pressed={only.value === k}
                onPointerEnter={(e) => e.pointerType === 'mouse' && (only.value = k)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && (only.value = null)}
                onPointerDown={(e) => (by.current = e.pointerType)}
                onClick={() => {
                  // 键盘和手指点的，按一下留住，再按一下放开；鼠标指着就已经留住了
                  if (by.current !== 'mouse') only.value = only.value === k ? null : k
                  by.current = ''
                }}
              >
                <i style={{ background: LAMPS[k] }} />
                <span>{name}</span>
                {/* 窄的地方排成一条色带，只写这一档从几点起 */}
                <small>{k ? clock(BANDS[k]) : '更早'}</small>
                <b>{n[k]}</b>
              </button>
            </li>
          ))
          // 末班不延，最晚的那一档一个站也没有，不列
          .filter((_, k) => k < names.length - 1 || n[k])
          .reverse()}
      </ul>
      <p>一格是一小块地，按最近的地铁站算。右边是有几个站。</p>
    </div>
  )
}

const dimmingNow = signal(false)
let timer: ReturnType<typeof setTimeout> | undefined
/** 把时刻从头放到尾；null 是停下。放到一半换了人数，就按新的那一张放完 */
function dim(d: AtlasData | null) {
  clearTimeout(timer)
  dimmingNow.value = !!d
  ended.value = ''
  if (!d) return
  const span = () => dimming(d, lastOf(d, pickOf(d, city.peek()))),
    [from, to] = span(),
    wait = Math.min(420, Math.max(190, 6500 / ((to - from) / d.step))),
    tick = (t: number) => {
      look({ at: t })
      if (t < span()[1]) timer = setTimeout(() => tick(t + d.step), wait)
      else {
        dimmingNow.value = false
        ended.value = `放完了。${clock(t)} 散场，${okText(0)}`
      }
    }
  tick(from)
}

/** 底下一条：每 5 分钟一根，高是这时候散场还有几个站来得及。拖它，城里的灯跟着灭 */
function Deck({ d }: { d: AtlasData | null }) {
  const box = useRef<HTMLDivElement>(null),
    /** 手指刚按下的横坐标：横着挪开了才算拖，竖着划是在翻页 */
    grab = useRef<number | null>(null)
  if (!d) return <div class="city-deck" />
  const c = city.value,
    row = lastOf(d, pickOf(d, c)),
    bars = counts(d, row),
    all = row.length,
    at = c.at,
    shown = at ?? 22 * 60,
    left = (t: number) => ((t - d.early) / d.step + 0.5) / bars.length,
    n = at == null ? 0 : stillOk(row, at),
    span = at == null ? null : spanText(d, pickOf(d, c), at),
    until = bars[bars.length - 1].t,
    [from, to] = dimming(d, row)
  const drag = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect(),
      i = Math.min(bars.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * bars.length)))
    if (bars[i].t !== city.peek().at) look({ at: bars[i].t })
  }
  const keys = (e: KeyboardEvent) => {
    const by = {
      ArrowRight: d.step,
      ArrowUp: d.step,
      ArrowLeft: -d.step,
      ArrowDown: -d.step,
      PageUp: 6 * d.step,
      PageDown: -6 * d.step,
      Home: -1e4,
      End: 1e4,
    }[e.key]
    if (e.key === 'Escape' && at != null) {
      dim(null)
      look({ at: null })
    }
    if (!by) return
    e.preventDefault()
    dim(null)
    look({ at: Math.min(until, Math.max(d.early, shown + by)) })
  }
  return (
    <div class="city-deck">
      <div class="city-read">
        {at == null ? (
          <>
            <b class="is-all">全部时刻</b>
            <span>拖「几点散场」，看哪些站还来得及。柱子越高，来得及的站越多。</span>
          </>
        ) : (
          <>
            <b>
              {clock(at)}
              <small>散</small>
            </b>
            <span>
              {okText(n)}
              {span && <small>{span}</small>}
            </span>
          </>
        )}
      </div>
      <div class="city-bar">
        <button class="city-play" onClick={() => dim(dimmingNow.value ? null : d)}>
          {dimmingNow.value ? '停下' : `播放 ${clock(from)} 到 ${clock(to)}`}
        </button>
        {at != null && (
          <button
            class="city-all"
            onClick={() => {
              dim(null)
              look({ at: null })
              // 这个按钮按完就没了，焦点交给旁边的滑块
              box.current?.focus({ preventScroll: true })
            }}
          >
            看全部时刻
          </button>
        )}
      </div>
      <div
        class={`city-plot${at == null ? ' is-all' : ''}`}
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label="几点散场"
        aria-valuemin={d.early}
        aria-valuemax={until}
        aria-valuenow={shown}
        aria-valuetext={at == null ? '全部时刻，左右键选一个时刻' : `${clock(at)} 散，${okText(n)}`}
        onKeyDown={keys}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          if (e.pointerType === 'touch') grab.current = e.clientX
          else {
            dim(null)
            drag(e)
          }
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          if (grab.current != null) {
            if (Math.abs(e.clientX - grab.current) < 7) return
            grab.current = null
            dim(null)
          }
          drag(e)
        }}
        onPointerUp={(e) => {
          if (grab.current == null) return
          grab.current = null
          dim(null)
          drag(e)
        }}
        onPointerCancel={() => (grab.current = null)}
      >
        <div class="city-bars" aria-hidden="true">
          {bars.map(({ t, n, by }) => (
            <i key={t} class={t === at ? 'is-at' : ''} style={{ height: `${(n / all) * 100}%` }}>
              {/* 和图例同一套颜色：越往后，暗的先一层层剥掉 */}
              {at == null && by.map((m, k) => m > 0 && <u key={k} style={{ flexGrow: m, background: LAMPS[k] }} />)}
            </i>
          ))}
        </div>
        <div class="city-flag" style={{ left: `${left(shown) * 100}%`, '--p': left(shown) }}>
          <span>{at == null ? '几点散场' : `${clock(at)} 散场`}</span>
        </div>
        <div class="city-ticks" aria-hidden="true">
          {bars
            .filter(({ t }) => t % 30 === 0)
            .map(({ t }) => (
              <span key={t} style={{ left: `${left(t) * 100}%` }}>
                {clock(t)}
              </span>
            ))}
        </div>
      </div>
    </div>
  )
}

/** 选中的两处怎么比：说话时晚的那处放前面 */
function compare(d: AtlasData) {
  const c = city.value,
    p = pickOf(d, c),
    row = lastOf(d, p),
    at = c.stations.map((x) => d.stations.indexOf(x)).filter((i) => i >= 0),
    [a, b] = at.length > 1 && row[at[1]] > row[at[0]] ? [at[1], at[0]] : at
  return { at: at.length > 1 ? [a, b] : at, row, vs: at.length > 1 ? versus(d, p, a, b) : null }
}
/** 选中的两处是点一条发现带出来的，就在那一条里比，不在右上角再说一遍 */
const isQuoted = (d: AtlasData) =>
  factsOf(d).some((f) => f.head === toldOf(d) && f.look.marks && isLooking(d, { ...city.value, at: null }, f))
/** 选一个站。发现带出来的两处不是人挑的，不拿来比，从头选起 */
function pickStation(d: AtlasData, name: string) {
  look({ stations: isQuoted(d) ? [name] : choose(city.peek().stations, name) })
  showPick()
}
/** 换几组假设，还站不站得住 */
const shaky = (vs: ReturnType<typeof versus> | null) => !!vs?.gap && !!vs.range && vs.range[0] <= 0
function compareText(d: AtlasData): string {
  const {
      at: [a, b],
      row,
      vs,
    } = compare(d),
    name = (i: number) => called(d.stations[i])
  if (!vs) return ''
  if (vs.gap == null) return `${row[a] || row[b] ? name(row[a] ? b : a) : '两处'} ${clock(d.early)} 散都来不及，没法比`
  if (!vs.gap) return `办在${name(a)}和办在${name(b)}，最晚时刻一样`
  if (shaky(vs)) return `办在${name(a)}比办在${name(b)}只晚 ${vs.gap} 分钟，当成差不多`
  return `办在${name(a)}比办在${name(b)}能晚散 ${vs.gap} 分钟${vs.songs ? `，约 ${vs.songs} 首歌` : ''}`
}
/** 数和单位不拆到两行 */
const whole = (x: string) =>
  x.split(/((?:约 )?\d+ (?:分钟|首歌))/).map((s, i) => (i % 2 ? <span class="nb">{s}</span> : s))
/** 念给读屏听的一句：选中了谁、结论是什么；没选站时说整张图 */
function aloud(d: AtlasData): string {
  const { at, row, vs } = compare(d)
  if (vs) return compareText(d)
  if (at.length) return `${called(d.stations[at[0]])}旁边，最晚 ${lastText(d, row[at[0]])} 散`
  return `${people(city.value.people)}人的场，最晚的站 ${lastText(d, Math.max(...row))} 散；22:00 散，${okText(stillOk(row, 22 * 60))}`
}

/** 选中的一处或两处，和按名字找站 */
/** 自己点了站没有 */
const pickedIn = (d: AtlasData): boolean => compare(d).at.length > 0 && !isQuoted(d)
function Chosen({ d }: { d: AtlasData }) {
  const c = city.value,
    { at, row, vs } = compare(d),
    title = useRef<HTMLHeadingElement>(null),
    sets = `换 ${d.doubt.length} 组假设`,
    on = at.length > 0 && !isQuoted(d),
    drop = (i: number) => {
      look({ stations: c.stations.filter((x) => x !== d.stations[i]) })
      requestAnimationFrame(() => title.current?.focus({ preventScroll: true }))
    }
  return (
    <section class={`city-pick${on ? ' is-on' : ''}`}>
      {!on && (
        <>
          <h2 ref={title} tabIndex={-1}>
            点一格，看那里最晚几点散场
          </h2>
          <p class="note">场馆定了，看演出最晚几点该收。场馆没定，点两处比一比。</p>
        </>
      )}
      {on && vs && (
        <>
          <h2 ref={title} tabIndex={-1}>
            {whole(compareText(d))}
          </h2>
          {vs.range && !!vs.gap && (
            <p class="note">
              {vs.range[1] <= 0
                ? `${sets}，没有一组比那边晚，这 ${vs.gap} 分钟别当真。`
                : vs.range[0] < 0
                  ? `${sets}，最多差 ${vs.range[1]} 分钟，也有反过来的时候。`
                  : vs.range[0] === 0
                    ? `${sets}，最多差 ${vs.range[1]} 分钟，也有算出来一样的。`
                    : `${sets}，都差 ${[...new Set(vs.range)].join(' 到 ')} 分钟。`}
            </p>
          )}
          <Ruler d={d} at={at} />
        </>
      )}
      {on &&
        at.map((i, k) => (
          <Place key={i} d={d} i={i} title={vs || k ? undefined : title} onDrop={() => drop(i)} other={!!vs} />
        ))}
      <Finder
        label={!on ? '找一个站' : vs ? '换一个站来比' : '再找一个站，两处比一比'}
        hint="国贸、望京、宋家庄"
        only="station"
        onPick={(h) => {
          const name = h.station == null ? null : d.stations[h.station]
          if (!name) return
          // 搜到的正好已经选中：不拿掉它，翻过去看就行
          if (isQuoted(d) || !c.stations.includes(name)) pickStation(d, name)
          else showPick()
        }}
      />
      {on && row[at[0]] > 0 && !rangeOf(d, pickOf(d, c), at[0]) && (
        <p class="note">这一档没有换着假设算过。拿来比地方可以，别当准点用。</p>
      )}
    </section>
  )
}

/** 两处放在同一把尺上：竖线是最晚时刻，浅条是换几组假设各落在哪 */
function Ruler({ d, at }: { d: AtlasData; at: number[] }) {
  const p = pickOf(d, city.value),
    row = lastOf(d, p),
    set = at.map((i) => ({ i, v: row[i], r: rangeOf(d, p, i) })),
    all = set.flatMap((x) => [x.v, ...(x.r ?? [])])
  // 有一头是「19:30 散都来不及」，没有时刻可画
  if (all.some((v) => !v)) return null
  const from = Math.floor((Math.min(...all) - 5) / 30) * 30,
    to = Math.ceil((Math.max(...all) + 5) / 30) * 30,
    every = to - from > 120 ? 60 : 30,
    x = (t: number) => `${((t - from) / (to - from)) * 100}%`,
    ticks = Array.from({ length: Math.floor((to - from) / every) + 1 }, (_, k) => from + k * every)
  return (
    <>
      <div class="city-ruler" aria-hidden="true">
        {set.map(({ i, v, r }) => (
          <div key={i}>
            <span>{called(d.stations[i])}</span>
            <div>
              {r && <i style={{ left: x(r[0]), width: `calc(${x(r[1])} - ${x(r[0])})` }} />}
              <b style={{ left: x(v) }} />
            </div>
          </div>
        ))}
        <p>
          {ticks.map((t) => (
            <span key={t} style={{ left: x(t) }}>
              {clock(t)}
            </span>
          ))}
        </p>
      </div>
      {set[0].r && (
        <p class="note" aria-hidden="true">
          竖线是最晚几点散，浅条是换了假设会落在哪。
        </p>
      )}
    </>
  )
}

/** 这一站旁边真有哪些场地：点了才请高德列。没接高德时给一个打开高德的链接 */
function Halls({ d, i }: { d: AtlasData; i: number }) {
  const [got, setGot] = useState<Hit[] | string | null>(null),
    [busy, setBusy] = useState(false),
    p = packs.value!,
    { x, y } = p.networks.weekend.stations[i],
    api = canQuery(config.value) ? amapRest() : null
  if (!api)
    return (
      <p class="city-halls">
        <a
          href={searchUri(`${placeText(d.stations[i])}附近的体育馆`, { lng: x!, lat: y! })}
          target="_blank"
          rel="noreferrer"
        >
          在高德地图上看旁边有哪些场地
        </a>
      </p>
    )
  const ask = async () => {
    setBusy(true)
    setGot(await hallsNear([x!, y!], p, api))
    setBusy(false)
  }
  return (
    <div class="city-halls" aria-live="polite">
      {!Array.isArray(got) && (
        <button class="quiet" disabled={busy} onClick={() => void ask()}>
          {busy ? '高德正在找……' : got ? '再找一次' : '请高德找 1.5 公里内的场地'}
        </button>
      )}
      {typeof got === 'string' && <p>{got}。</p>}
      {Array.isArray(got) && !got.length && <p>高德在 1.5 公里内没找到演出、比赛用的场地。</p>}
      {Array.isArray(got) && got.length > 0 && (
        <>
          <ul>
            {got.map((h) => (
              <li key={h.id}>
                <span>
                  <b>{h.name}</b>
                  <small>{h.note}</small>
                </span>
                <button class="quiet" onClick={() => hold(d, i, h.id)}>
                  拿这里算一场
                </button>
              </li>
            ))}
          </ul>
          <p>高德现查，只看名字和类别。能坐多少人、档期有没有，要问场地方。</p>
        </>
      )}
    </div>
  )
}

/** 打开推演那一页，焦点跟过去 */
function hold(d: AtlasData, i: number, hall?: string) {
  holdAt(d, packs.value!.networks.weekend, d.stations[i], hall)
  landOn('show')
}
function Place({
  d,
  i,
  title,
  other,
  onDrop,
}: {
  d: AtlasData
  i: number
  /** 只选了这一处时，这一句就是这一段的标题 */
  title?: { current: HTMLHeadingElement | null }
  other: boolean
  onDrop: () => void
}) {
  const c = city.value,
    p = pickOf(d, c),
    v = lastOf(d, p)[i],
    range = rangeOf(d, p, i),
    full = placeText(d.stations[i]),
    short = called(d.stations[i]),
    n = short === full ? full : `${short}（${full}站）`,
    say = `${people(c.people)}人的场`,
    others = d.sizes.flatMap((s, size) =>
      s === c.people ? [] : [`${people(s)}人 ${lastText(d, d.last[c.service][size][i])}`],
    ),
    sets = `换 ${d.doubt.length} 组假设`,
    H = other ? 'h3' : 'h2'
  return (
    <div class="city-place">
      <H ref={title} tabIndex={title && -1}>
        {n}旁边，
        {v ? (
          <>
            {say}
            <span class="nb">
              最晚 <b>{clock(v)}</b> 散
            </span>
          </>
        ) : (
          `${say} ${clock(d.early)} 散都来不及`
        )}
      </H>
      <p>{c.extended ? `末班不延的话，最晚 ${lastText(d, d.last[c.service][p.size][i])}` : others.join('，')}</p>
      {range && (
        <p>
          {!range[1]
            ? `${sets}，${clock(d.early)} 散都来不及`
            : !range[0]
              ? `${sets}，好的能到 ${clock(range[1])}，差的 ${clock(d.early)} 散都来不及`
              : range[0] === range[1]
                ? `${sets}，都是 ${clock(range[0])}`
                : `${sets}，在 ${clock(range[0])} 到 ${clock(range[1])} 之间`}
        </p>
      )}
      {c.at != null && <p class="is-now">{nowText(c.at, v)}</p>}
      <div class="city-do">
        <button class="primary" onClick={() => hold(d, i)}>
          在这里办一场，{holdText(d, c, i)}
        </button>
        <button class="quiet" onClick={onDrop}>
          取消选中
        </button>
      </div>
      <Halls key={d.stations[i]} d={d} i={i} />
      {(c.at ?? v) < SOONEST && <p>推演最早从 {clock(SOONEST)} 散场算起。</p>}
    </div>
  )
}

/** 上面少掉一段时，点的那一行别跑掉 */
function stay(el: HTMLElement) {
  const box = el.closest<HTMLElement>('.city-sheet, .city')!,
    // 手机上整页在滚，电脑上只有右边的单子在滚
    roll =
      box.scrollHeight > box.clientHeight && getComputedStyle(box).display !== 'contents' ? box : box.parentElement!,
    was = el.getBoundingClientRect().top
  requestAnimationFrame(() => roll.scrollBy(0, el.getBoundingClientRect().top - was))
}
/** 地图照着哪一条；刚打开时是第一条，整张图的结论。地图接着拖、接着点，话还留着 */
const told = signal<string | null | undefined>(undefined)
const toldOf = (d: AtlasData) => (told.value === undefined ? factsOf(d)[0].head : told.value)
/** 另外还展开着哪几条。点下一条时，上面的不收起，点的那一行才不会从鼠标底下跳走 */
const unfolded = signal<string[]>([])
function Facts({ d }: { d: AtlasData }) {
  const c = city.value
  return (
    <section class="city-facts">
      <h2>从图里看出来的</h2>
      <ul>
        {factsOf(d).map((f) => {
          const on = toldOf(d) === f.head,
            show = on || unfolded.value.includes(f.head),
            { at, row } = compare(d)
          return (
            <li key={f.head} class={on ? 'on' : ''}>
              <button
                aria-expanded={show}
                onClick={(e) => {
                  dim(null)
                  stay(e.currentTarget)
                  // 图正照着这一条，再点就收起；图动过了，就切回这条说的那一张
                  const fold = on && isLooking(d, c, f),
                    was = toldOf(d)
                  unfolded.value = [...unfolded.value, ...(was ? [was] : [])].filter((x) => x !== f.head)
                  told.value = fold ? null : f.head
                  if (!fold) lookAt(d, f)
                }}
              >
                <span>{f.head}</span>
                <small>{lookText(d, f)}</small>
              </button>
              {show && <p>{f.text}</p>}
              {on && f.look.marks && isLooking(d, { ...c, at: null }, f) && (
                <>
                  <Ruler d={d} at={at} />
                  <div class="city-do">
                    {at.map((i) => (
                      <button key={i} class="quiet" onClick={() => hold(d, i)}>
                        在{called(d.stations[i])}办一场，{holdText(d, c, i)}
                      </button>
                    ))}
                  </div>
                  {at.some((i) => (c.at ?? row[i]) < SOONEST) && <p>推演最早从 {clock(SOONEST)} 散场算起。</p>}
                </>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** 人再多，就得更早散：六圈各取居中的站 */
function Rings({ d }: { d: AtlasData }) {
  const c = city.value,
    { sizes, rows } = ringTable(d, c.service)
  return (
    <section class="city-rings">
      <h2>人再多，就得更早散</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">{c.service === 'weekend' ? '周末' : '工作日'}</th>
            {sizes.map((s) => (
              <th key={s} scope="col" class={s === c.people && !c.extended ? 'on' : ''}>
                {people(s)}人
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <th scope="row">{r.name}</th>
              {r.mids.map((v, k) => (
                <td key={k}>
                  <i style={{ background: LAMPS[bandOf(v)] }} />
                  {lastText(d, v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p class="note">{c.extended && '这张表按末班不延算。'}每一格取那一圈居中的站：一半的站比它晚，一半比它早。</p>
    </section>
  )
}
