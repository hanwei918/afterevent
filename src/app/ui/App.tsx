import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { effect, signal } from '@preact/signals'
import {
  about,
  failure,
  hm,
  overview,
  packs,
  playing,
  scenario,
  selected,
  shown,
  tab,
  told,
  type Tab,
} from '../state/store.ts'
import { amapState, backdrop } from '../map/amap.ts'
import { setTraffic, trafficOn, trafficSay } from '../state/traffic.ts'
import type { MapData } from '../map/stage.ts'
import { unitOf } from '../map/people.ts'
import { down, open, small } from '../state/layout.ts'
import { MapView } from './MapView.tsx'
import { Exits } from './Gate.tsx'
import { Headline } from './Headline.tsx'
import { canQuery } from '../../amap/config.ts'
import { config, roads, routes } from '../live/live.ts'
import { night } from '../text/theme.ts'
import { Timeline } from './Timeline.tsx'
import { AreaCard } from './Area.tsx'
import { RoadCard } from './Road.tsx'
import { lateNow } from '../state/road.ts'
import { Who } from './Who.tsx'
import { How } from './How.tsx'
import { Doc } from './Doc.tsx'
import { wantDraft } from './Lead.tsx'
import { Basis } from './Basis.tsx'
import { Ask, foldTalk, talking } from './Ask.tsx'
import { City } from './City.tsx'
import { Shows } from './Shows.tsx'
import { page as view } from '../state/page.ts'
import { songsOn } from '../state/home.ts'
import { SongsLegend, songsNote } from './Songs.tsx'

const TABS: [Tab, string][] = [
  ['who', '谁赶不上'],
  ['how', '怎么办'],
  ['sheet', '协调会单'],
  ['basis', '依据'],
]

export function App({ data }: { data: MapData }) {
  const t = tab.value,
    out = small.value || open.value,
    page = useRef<HTMLDivElement>(null),
    whole = view.value !== 'show',
    bar = useRef<HTMLElement>(null),
    /** 手机上翻到正文了没有：还在首屏时，四个页签都不亮 */
    [there, setThere] = useState(false)
  useEffect(() => {
    const io = new IntersectionObserver((xs) => setThere(xs[xs.length - 1].isIntersecting), {
      rootMargin: '0px 0px -40% 0px',
    })
    io.observe(page.current!.parentElement!)
    return () => io.disconnect()
  }, [])
  // index.html 里的「正在打开」留到界面真的画出来再撤
  useLayoutEffect(() => document.querySelector('.boot')?.remove(), [])
  // 从别处翻到某一页，单子跟着抽出来；一播放就合上，把地方让给地图
  useEffect(() => {
    let was = tab.peek()
    const a = tab.subscribe((x) => {
        if (x !== was) open.value = true
        was = x
      }),
      b = playing.subscribe((on) => {
        if (on) open.value = false
      }),
      esc = (e: KeyboardEvent) => {
        // 全城图盖着的时候，底下的单子看不见，不动它
        if (view.peek() !== 'show') return
        if (e.key === 'Escape' && selected.peek() < 0 && !(e.target instanceof HTMLInputElement)) open.value = false
      }
    // 不管从哪里换的页，上一页点开的片区卡都收起来；网址里连页带片区一起换的，留着
    let page0 = tab.peek(),
      lit = selected.peek()
    const c = effect(() => {
      const k = tab.value,
        d = selected.value,
        stale = k !== page0 && d === lit
      page0 = k
      lit = d
      if (stale && d >= 0) selected.value = -1
    })
    addEventListener('keydown', esc)
    return () => {
      a()
      b()
      c()
      removeEventListener('keydown', esc)
    }
  }, [])
  const go = (k: Tab) => {
    // 问答收起时整页会变短，边滚边变会停过头，这时直接到位
    const talked = talking.peek()
    view.value = 'show'
    foldTalk()
    open.value = true
    // 片区卡是上一页点开的，留着会盖住标题
    if (k !== tab.peek()) selected.value = -1
    const p = page.current!,
      leaf = p.parentElement!
    // 手机上标签栏平时露在屏幕底下，正文还在下面，点了就翻上来
    if (!small.peek() || (k === tab.peek() && p.getBoundingClientRect().top <= innerHeight * 0.6)) {
      tab.value = k
      return
    }
    // 旧的一页先没了，整页忽然变短，浏览器会把人顶回地图上去：换好以前先撑住原来的高
    leaf.style.minHeight = `${leaf.offsetHeight}px`
    tab.value = k
    selected.value = -1
    requestAnimationFrame(() => {
      const now = page.current!,
        far = now.getBoundingClientRect().top > bar.current!.getBoundingClientRect().bottom + 2
      // 手机上整页滚动，新一页总从头看起
      now.scrollIntoView({
        block: 'start',
        behavior: far && !talked && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto',
      })
      leaf.style.minHeight = ''
    })
  }
  const keys = (e: KeyboardEvent) => {
    const d = /^Arrow(Right|Down)$/.test(e.key) ? 1 : /^Arrow(Left|Up)$/.test(e.key) ? -1 : 0
    if (!d) return
    e.preventDefault()
    const i = (TABS.findIndex(([k]) => k === tab.peek()) + d + TABS.length) % TABS.length
    go(TABS[i][0])
    ;(bar.current!.children[i] as HTMLElement).focus()
  }
  return (
    <div class={`app${open.value ? ' is-open' : ''}${whole ? ' is-city' : ''}${talking.value ? ' is-talk' : ''}`}>
      <main class="night" inert={whole}>
        <MapView data={data} />
        <Headline />
        <AreaCard />
        <RoadCard />
        <Legend />
        <Timeline />
      </main>
      <div class="app-under" inert={whole}>
        <Mini />
        <Ask />
      </div>
      <div class="paper">
        <div class="spine" inert={whole && small.value}>
          <div class="brand">
            <b>胡不归</b>
            <span>散场末班车推演，给场馆和主办方</span>
          </div>
          <nav
            class="tabs"
            role="tablist"
            aria-label="四个部分"
            aria-orientation={small.value ? 'horizontal' : 'vertical'}
            ref={bar}
            onKeyDown={keys}
          >
            {TABS.map(([k, n]) => (
              <button
                key={k}
                id={`tab-${k}`}
                role="tab"
                aria-selected={!whole && out && t === k && (!small.value || there)}
                aria-controls="page"
                tabIndex={t === k ? 0 : -1}
                onClick={() => {
                  go(k)
                  if (k === 'sheet') wantDraft()
                }}
              >
                <span>{n}</span>
              </button>
            ))}
          </nav>
          {!small.value && open.value && (
            <button class="fold" onClick={() => (open.value = false)}>
              <span>收起</span>
            </button>
          )}
        </div>
        <div class="leaf" inert={!out || whole}>
          {failure.value && (
            <p class="fail" role="alert">
              这次没算出来：{failure.value}
            </p>
          )}
          <div class="page" id="page" role="tabpanel" aria-labelledby={`tab-${t}`} key={t} ref={page}>
            {t === 'who' ? <Who /> : t === 'how' ? <How /> : t === 'sheet' ? <Doc /> : <Basis />}
          </div>
        </div>
      </div>
      {view.value === 'city' && <City data={data} />}
      {view.value === 'mine' && <Shows />}
    </div>
  )
}

/** 图例和数据说明。灯、座位、路上的点是同一把尺 */
function Legend() {
  const amap = amapState.value.on === 'on',
    cut = amapState.value.on === 'error',
    v = shown.value,
    bus = !!v?.shuttle,
    // 标题的数先到，图例这一行就先写上，免得后来再长高一行
    all = v ? v.totals.demand : (told.value?.demand ?? 0),
    unit = all ? unitOf(all) : 0
  /** 电脑上的近景、接了高德又翻开单子的全城图：说明收起来，给地图让地方。出处一直露着 */
  const slim = amap && open.value && !down.value && !small.value,
    jam = bus && [...roads.value.values()].some((xs) => xs.some((x) => x.level > 1)),
    folded = slim || (down.value && !small.value),
    credit = (
      <span>
        {amap && backdrop.value === 'amap' ? '车站和线路 ' : folded ? '' : down.value ? '街区和步行的路 ' : '底图 '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap 贡献者
        </a>
        {!(amap && backdrop.value === 'amap') && '、Overture Maps'}
      </span>
    )
  const note = (
    <p class="lg-note">
      {songsOn.value && <span>{songsNote}</span>}
      {unit > 0 && <span>一个点约 {unit} 人。</span>}
      {bus && canQuery(config.value) && routes.value.size > 0 && (
        <span class="lg-road">
          接驳路线和路况：高德地图，刚查的。
          {!slim && jam && (
            <>
              <i style={{ background: night.jam[0] }} />
              缓行 <i style={{ background: night.jam[1] }} />
              拥堵。
            </>
          )}
        </span>
      )}
      {down.value && small.value && <span>人数是仿真估算。</span>}
      {down.value && (
        <span class="lg-crowd">
          假设每平方米排 2.5 人，队伍宽 10 米。
          {/* 自己挑的地方只画路，没有楼 */}
          {!/^[@~]/.test(scenario.value.venue) && '没公布高度的楼按占地面积估，只用于画面。'}
        </span>
      )}
      {trafficSay.value && <span>{trafficSay.value}。</span>}
      {(cut || amapState.value.slow) && <span>高德地图{cut ? '没画出来' : '还没画好'}，先看自带的图，数字不变。</span>}
      {!folded && credit}
    </p>
  )
  return (
    <div class={`legend${amap ? ' has-amap' : ''}${slim ? ' is-slim' : ''}`}>
      <ul>
        {songsOn.value ? (
          <SongsLegend />
        ) : down.value ? (
          <>
            <li>
              <i class="lg-way" />
              {small.value ? '还在看台上、路上和排队的人' : '还在路上和排队'}
            </li>
            <li>
              <i class="lg-lost" />
              没走成
            </li>
            <li>
              <i class="lg-train" />
              列车，红的是末班
            </li>
            {bus && (
              <li>
                <i class="lg-bus" />
                去坐接驳车的人和车
              </li>
            )}
          </>
        ) : overview.value ? (
          <>
            <li>
              <i class="lg-on" />
              坐地铁到得了家
            </li>
            <li>
              <i class="lg-lost" />
              {slim ? '赶不上：盘里是座位' : '赶不上：圆盘里是座位，外面是家'}
            </li>
            {bus && (
              <li>
                <i class="lg-bus" />
                接驳车送走{lateNow.value.size > 0 && '，红线的有几班接不上'}
              </li>
            )}
            {slim && jam && (
              <li class="lg-jam">
                <i style={{ background: night.jam[0] }} />
                缓行
                <i style={{ background: night.jam[1] }} />
                拥堵
              </li>
            )}
          </>
        ) : (
          <>
            <li>
              <i class="lg-on" />
              现在走出场馆，还能坐地铁到
            </li>
            <li>
              <i class="lg-off" />
              末班已过，到不了
            </li>
            <li>
              <i class="lg-way" />
              还没上车和在路上的人
            </li>
            <li>
              <i class="lg-lost" />
              已经赶不上的人
            </li>
          </>
        )}
      </ul>
      <Exits />
      {folded ? (
        <details class="lg-more">
          <summary>说明</summary>
          {note}
        </details>
      ) : (
        note
      )}
      {folded && <p class="lg-note lg-credit">{credit}</p>}
      {(amap || amapState.value.on === 'loading') && (
        <div class="lg-base" role="group" aria-label="底图看哪一张">
          <button
            aria-pressed={amap && backdrop.value === 'amap'}
            disabled={!amap}
            onClick={() => (backdrop.value = 'amap')}
          >
            {amap ? '高德地图' : '高德地图载入中'}
          </button>
          <button aria-pressed={!amap || backdrop.value === 'dots'} onClick={() => (backdrop.value = 'dots')}>
            点云
          </button>
          {/* 路况只画在全城和整夜的图上，近景里不给按 */}
          {amap && backdrop.value === 'amap' && overview.value && !down.value && (
            <button aria-pressed={trafficOn.value} onClick={() => setTraffic(!trafficOn.value)}>
              路况
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** 手机上标题滚出屏幕后，顶上留一行结论，点它回到顶部 */
const away = signal(false)
function Mini() {
  useEffect(() => {
    const el = document.querySelector('.head-answer')
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => {
      away.value = !e.isIntersecting && e.boundingClientRect.top < 0
    })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  if (!small.value || !away.value) return null
  // 人数和场次对得上才报，免得旧人数配着新的散场时刻
  const s = scenario.value,
    t = told.value,
    v = packs.value?.venues.find((x) => x.id === s.venue)
  return (
    <button
      class="mini no-print"
      onClick={() =>
        scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      }
    >
      <span>
        {v?.name} {hm(s.end)} 散场
      </span>
      <b>
        {!t
          ? '正在算……'
          : t.lev
            ? `约 ${about(t.before)} ${t.now > t.before ? '变成' : '降到'}约 ${about(t.now)} 人赶不上`
            : `约 ${about(t.now)} 人赶不上`}
      </b>
    </button>
  )
}
