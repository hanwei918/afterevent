/** 首屏讲高德的那一行。先后：专用链接没复制全；没接高德；没接通；接驳方案的复核；末班核对。
 *  高德没接通时，说清原因，并说数字不变。每一种情况都有话说，不会突然空掉 */
import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { playing, whole } from '../state/playback.ts'
import { about, carsNow, denseNow, hasLevers, hm, model, packs, scenario, same, shown, tab } from '../state/store.ts'
import type { Scenario } from '../state/scenario.ts'
import { tunedOf } from '../analysis/dense.ts'
import { canQuery } from '../../amap/config.ts'
import { driveUri, stationUri } from '../../amap/uri.ts'
import {
  auto,
  checked,
  checkKey,
  config,
  cutLink,
  exits,
  extended,
  goOn,
  link,
  nightNow,
  redo,
  retryMap,
} from '../live/live.ts'
import { amapState } from '../map/amap.ts'
import { AMAP_COUNT, LINES_SAY } from '../live/amap-used.ts'
import { open, small } from '../state/layout.ts'
import { earlierSay, moreAll } from '../live/earlier.ts'
import { at as clockText, placeText } from '../text/text.ts'
import { byAmap, recount, recounted, recounting, undoRecount, useRecount } from '../live/recount.ts'
import { rideHead } from '../live/after.ts'
import { toAmap, toBasis } from './NeedKey.tsx'
import { ahead, checkNow, driveNote, firm, planKey, replan } from '../live/recheck.ts'
import { crowdSay, skirt } from '../live/skirt.ts'
import { seeRoad, SKIRT } from '../state/road.ts'
import { bringHome, easy } from '../state/finale.ts'
import { loose, seenOn, showSeen } from '../state/seen.ts'
import { CARS_FIRST, short as fewerCars } from '../analysis/cars.ts'
import { look } from './Gate.tsx'
import { CheckLine } from './Check.tsx'

const Line = ({ children }: { children: ComponentChildren }) => (
  <p class={`live-line${canQuery(config.value) ? ' has-key' : ''}`} role="status">
    {children}
  </p>
)
const again = () => {
  if (amapState.peek().on === 'error') retryMap()
  redo()
}

/** 查的过程不滚动，只有这一句，查完换成结论 */
const ASKING = '正在请高德查末班，和末班以后怎么回'
type Core = { d: number; at: number; ours: number; amap: number | null; told: number | null }
/** 左下角高德的标志和版权行占的高，什么都不能盖上去 */
const MARK = 40
/** 屏幕放不下时，先收哪一行：数大的先收 */
const RANK = { road: 0, last: 1, told: 2, gate: 0.5, night: 4 }
/** 卡片的底边不许碰到高德的标志：放不下就一行一行收，还不行只留头一行，再不行整块不放 */
function fit(el: HTMLElement) {
  const box = el.closest('.night'),
    dl = el.querySelector('dl'),
    rows = [...el.querySelectorAll<HTMLElement>('dl > div')]
  if (!box || !dl) return void (el.style.visibility = '')
  const line =
      box.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(box).getPropertyValue('--tl-h')) || 230),
    // 上面是「让他们回家」那个按钮，也不许压着
    // 矮屏上 .leads 自己不占盒子，要量里面的
    lead = Math.max(
      0,
      ...[...box.querySelectorAll('.leads, .lead-do, .lead-act')].map((x) => x.getBoundingClientRect().bottom),
    ),
    over = () => {
      const r = el.getBoundingClientRect()
      return r.bottom > line - MARK || r.top < lead + 6
    }
  el.style.visibility = ''
  for (const x of [dl, ...rows]) x.style.display = ''
  rows.sort((a, b) => +b.dataset.rank! - +a.dataset.rank!)
  for (const x of rows.slice(0, -1)) {
    if (!over()) return
    x.style.display = 'none'
  }
  if (over()) dl.style.display = 'none'
  if (over()) el.style.visibility = 'hidden'
}
/** 散场时段真查过的一次：只对得上首屏默认那一套，别的场次不提 */
const SEEN = '按 12 月 25 日 22:15 的路况，30 班都送得到',
  isSeen = (s: Scenario) =>
    s.venue === 'birdnest' && s.service === 'weekend' && s.attendance === 60000 && s.end === 1310 && s.buses === 20
/** 首屏说的那一套，照高德此刻的路况走一遍，结论是什么；还没查完是 null */
function roadSaid(): { head: string; say: string; act: boolean; brief: string; far?: true; around?: number } | null {
  const x = ahead.value,
    s = easy.value
  if (!x?.r || !s || planKey(s) !== x.of) return null
  const { r, up } = x,
    at = hm(r.at),
    later = r.far ? '，散场前再查一次' : ''
  // 白天、深夜查的：先说清现在不是散场时段，再说此刻的路况，免得当成散场那一刻的结论
  if (r.far) {
    const n = up?.add.length,
      now = `${r.late ? `${r.late} 班接不上` : `${r.runs} 班都接得上`}${up ? `，${n ? `换 ${n} 个去处` : '重排班次'}，约 ${about(up.was)} 降到约 ${about(up.left)} 人` : x.doing ? '，正在试换几个去处' : ''}`
    return {
      // 此刻就有接不上的，标题说这个；散场时段查过的那一次放后头，两头的说法对得上
      head: r.late ? `高德此刻路况：${r.late} 班接驳车接不上末班` : isSeen(s) ? SEEN : `现在 ${at}，还不是散场的时候`,
      say: isSeen(s)
        ? `现在 ${at}，不是散场时段，${now}${r.late ? '。12 月 25 日 22:15 查，30 班都接得上' : ''}`
        : `按此刻路况，${now}。散场前会再查`,
      act: !!up,
      far: true,
      brief: isSeen(s)
        ? SEEN.replace('按 ', '高德 ').replace('的路况', '路况')
        : `现在 ${at} 不是散场时段，按此刻路况 ${r.runs} 班车${r.late ? `有 ${r.late} 班接不上` : '都赶得上'}`,
    }
  }
  if (!up)
    return {
      head: r.late
        ? `按高德 ${at} 的路况，${r.runs} 班接驳车里 ${r.late} 班赶不上末班`
        : `按高德 ${at} 的路况，${r.runs} 班接驳车都赶得上末班`,
      say: x.doing ? '正在试换几个去处' : `先不用换去处${later}`,
      act: false,
      brief: `高德 ${at} 的路况：${r.runs} 班接驳车${r.late ? `有 ${r.late} 班接不上` : '都能把人送到家'}`,
    }
  const n = up.add.length
  return {
    head: `按高德 ${at} 的路况，${r.late} 班赶不上末班。${n ? `换 ${n} 个去处` : '重排班次'}，约 ${about(up.was)} 人降到 ${about(up.left)} 人`,
    say: `同样 ${s.buses} 辆车，${n ? `${up.drop.length ? `${up.drop.join('、')}换成` : '加去'}${up.add.join('、')}` : '去处不变，班次重排'}。${firm(up)}${later}`,
    act: true,
    brief: `照高德 ${at} 的路况，接驳车原样开约剩 ${about(up.was)} 人，换去处后约 ${about(up.left)} 人`,
  }
}
/** 再接上绕开人流那一句：哪几条线要从散场的人堆里穿过去 */
function roadAhead(): ReturnType<typeof roadSaid> {
  const x = roadSaid(),
    k = skirt.value && skirt.value.of === ahead.value?.of ? skirt.value : null
  return x && k?.cross.length ? { ...x, say: `${x.say}。${crowdSay(k)}`, around: k.cross.length } : x
}
/** 采用首屏那一套，再按路况重排，拉到全城看新的路线 */
async function takeRoad(around = false) {
  const x = ahead.peek()
  if (!x) return
  await bringHome()
  for (let i = 0; i < 60 && !(shown.peek()?.shuttle && planKey(shown.peek()!.scenario) === x.of); i++)
    await new Promise((go) => setTimeout(go, 100))
  if (planKey(scenario.peek()) !== x.of) return
  if (around) seeRoad(SKIRT)
  else await replan()
}
/** 电脑上接了高德：标题底下摆出刚查了哪两样、查到什么、照它改了什么。查的时候先占好地方，出结果不跳 */
function Asked({ rows, busy, gate }: { rows: Core[]; busy: boolean; gate: string }) {
  const v = shown.value,
    ok = rows.filter((x) => x.ours >= 0),
    home = nightNow.value,
    done = home && !home.busy ? home.rows.filter((x) => !x.error) : [],
    none = done.filter((x) => !x.plan),
    fare = none.map((x) => x.taxi).sort((x, y) => x - y),
    /** 末班以后：几处没有公交可坐，打车多少钱。有一处没给价就不说钱 */
    say = !done.length
      ? null
      : !none.length
        ? `${clockText(home!.at)} 后，人最多的 ${done.length} 处都还有公交`
        : `${clockText(home!.at)} 后，人最多的 ${done.length} 处${none.length < done.length ? `有 ${none.length} 处` : '都'}没公交可坐${fare[0] > 0 ? `，打车 ${about(fare[0])} 到 ${about(fare[fare.length - 1])} 元` : ''}`,
    told = ok.filter((x) => x.told != null),
    word = extended.value,
    early = ok.filter((x) => x.amap! < x.ours),
    /** 差得最多的那一处 */
    first = early.reduce((a, x) => (x.ours - x.amap! > a.ours - a.amap! ? x : a), early[0]),
    /** 末班核对的结论 */
    core = told.length
      ? `按平常的末班比，${ok.length} 处最多差 ${Math.max(...ok.map((x) => Math.abs(x.ours - x.amap!)))} 分钟`
      : early.length
        ? `去${placeText(model.packs.networks[v!.scenario.service].stations[first.d].n)}，要比我们算的再早 ${first.ours - first.amap!} 分钟走`
        : `人最多的 ${ok.length} 处都不比我们算的早，时刻不用改`,
    asked = Math.max(...ok.map((x) => x.at), home?.asked ?? 0),
    road = roadAhead(),
    card = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    fit(card.current!)
  })
  useLayoutEffect(() => {
    const el = card.current!,
      again = () => fit(el)
    addEventListener('resize', again)
    // 标题多一行少一行，卡片会跟着挪；时间轴刚打开时还没定高，定了要再量一次，不然这张卡会一直藏着
    const see = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again)
    for (const x of el
      .closest('.night')
      ?.querySelectorAll('.head h1, .head-ten, .head-band, .head-set, .lead-do, .lead-act, .tl, .map') ?? [])
      see?.observe(x)
    return () => {
      removeEventListener('resize', again)
      see?.disconnect()
    }
  }, [])
  // 右边那一页打开时，图上地方窄：只留一行结论
  if (open.value)
    return (
      <div class="live-line asked is-brief" role="status" ref={card}>
        <button class="asked-more" onClick={toAmap}>
          <b>
            {ok.length && !busy
              ? `高德 ${hm(asked)} 核过末班，${early.length && !told.length ? `最多早 ${first.ours - first.amap!} 分钟` : '时刻不用改'}`
              : '正在请高德核对末班'}
          </b>
          看核对表
        </button>
      </div>
    )
  return (
    <div class="live-line asked" role="status" ref={card}>
      <p class="asked-h">
        <b>
          {road && !(road.far && ok.length && !busy && early.length && !told.length)
            ? road.head
            : ok.length && !busy
              ? `${early.length && !told.length ? '高德末班更早：' : '高德现查：'}${core}`
              : '正在请高德核对末班'}
        </b>
      </p>
      <dl>
        {gate && (
          <div class="is-gate" data-rank={RANK.gate}>
            <dt>千舆</dt>
            <dd>
              {gate}
              <button class="asked-do is-first" onClick={compare}>
                看千舆怎么改了这个数
              </button>
            </dd>
          </div>
        )}
        {road && (
          <div data-rank={RANK.road} class="is-road">
            <dt>接驳车</dt>
            <dd>
              {road.say}
              {road.around && (
                <button class="asked-do" onClick={() => void takeRoad(true)}>
                  看怎么绕开
                </button>
              )}
              {road.act && (
                <button class="asked-do" disabled={!!driveNote.value} onClick={() => void takeRoad()}>
                  {driveNote.value ? '正在换' : '在地图上看'}
                </button>
              )}
            </dd>
          </div>
        )}
        {road && ok.length > 0 && !busy && (
          <div data-rank={RANK.last}>
            <dt>末班</dt>
            <dd>
              {!told.length && early.length
                ? `去${placeText(model.packs.networks[v!.scenario.service].stations[first.d].n)}最晚 ${hm(first.amap!)} 走，比时刻表算的早 ${first.ours - first.amap!} 分钟，照早的写`
                : core}
              <button class="asked-do" onClick={toAmap}>
                看核对表
              </button>
            </dd>
          </div>
        )}
        {!road && !busy && ahead.value && !ahead.value.off && (
          <div data-rank={RANK.road} class="is-road">
            <dt>接驳车</dt>
            <dd>正在照高德此刻的路况试排</dd>
          </div>
        )}
        {word && (
          <div data-rank={RANK.told} class="is-told" title={word.text}>
            <dt>延时公告</dt>
            <dd>高德也收到了：{word.text.split(/[，,]/).pop()}</dd>
          </div>
        )}
        <div data-rank={RANK.night}>
          <dt>末班以后</dt>
          <dd>{say ?? (home && !home.busy ? '这次没查成' : '正在查夜班公交和打车费')}</dd>
        </div>
        {!road && (busy || !ok.length) && (
          <div data-rank={RANK.last}>
            <dt>末班核对</dt>
            <dd>{busy ? '正在查赶不上的人最多的几处' : '这几处，高德没给全程坐地铁的走法'}</dd>
          </div>
        )}
      </dl>
      <button class="asked-more" onClick={toAmap}>
        {asked > 0 && `${hm(asked)} 查，`}高德用在 {AMAP_COUNT} 处
      </button>
    </div>
  )
}

/** 先看地图上的四个圈，再点才翻到依据页 */
const compare = () => {
  // 正在播放的先停下，不然圈一出来就被收掉
  if (playing.peek()) whole()
  look(true)
  showSeen.value = true
}
/** 看四个圈的时候：照不照千舆，亲手拨一下，牌子、标题和派几辆车当场变 */
function Versus() {
  const c = carsNow.value,
    d = denseNow.value,
    off = loose.value,
    gap = d?.loose == null ? 0 : d.now - d.loose,
    again = recounted.value,
    going = recounting.value
  return (
    <div class="live-line versus" role="status">
      <p class="versus-pick" role="group" aria-label="站口放人快慢，照不照千舆">
        <button aria-pressed={!off} onClick={() => (loose.value = false)}>
          照千舆
        </button>
        <button aria-pressed={off} onClick={() => (loose.value = true)}>
          不照千舆
        </button>
      </p>
      <p>
        <b>
          {off
            ? `${gap > 0 ? `少算约 ${about(gap)} 人` : '四个站都当一般车站'}${c ? `，少派 ${fewerCars(c)} 辆车` : ''}`
            : '四个站的占比，和千舆最多差 2 个百分点'}
        </b>
      </p>
      <p class="versus-how">
        {small.value ? '圈旁写的是四个站各占多少人，千舆对推演。' : '圈旁写的是四个站各占多少人。'}
      </p>
      {(again || going) && (
        <p class="versus-again">
          {again ? (
            <>
              路程照高德当场量的{again.fits ? '，站口再照千舆定一遍，占比一样对得上' : '，站口再定也对不齐千舆'}：
              <b>约 {about(again.people)} 人</b>。默认的是约 {about(d?.now ?? 0)} 人，备车按大的想
              <button class="versus-use" onClick={() => ((showSeen.value = false), useRecount())}>
                整场照它重算
              </button>
            </>
          ) : (
            going
          )}
        </p>
      )}
      <p class="versus-how versus-go">
        {canQuery(config.value) && !again && (
          <button disabled={!!going && /^正在/.test(going)} onClick={() => void recount()}>
            走路也请高德量，再定一遍站口
          </button>
        )}
        <button onClick={() => ((showSeen.value = false), toBasis('cars'))}>怎么算的</button>
        <button onClick={() => ((showSeen.value = false), toBasis('tune-own'))}>换成我这一场</button>
        {c === CARS_FIRST && (
          <button onClick={() => ((showSeen.value = false), toBasis('walk-ways'))}>步行换四种量法</button>
        )}
      </p>
    </div>
  )
}

/** 整场照高德量的路重算以后，标题底下说清楚，一点就换回来 */
export function ByWalk() {
  if (!byAmap.value) return null
  return (
    <p class="live-walk" role="status">
      <b>现在照高德量的步行路程、照千舆重定的站口算</b>
      <button onClick={undoRecount}>换回默认</button>
    </p>
  )
}

/** short：放在标题下面时用，末班核对只说结论，不列时刻 */
export function LiveLine({ short }: { short?: boolean } = {}) {
  const a = auto.value,
    s = scenario.value,
    p = packs.value,
    l = link.value,
    v = shown.value
  if (cutLink.value) return <Line>这条专用链接没有复制全，看不到真实的高德。请回去把整条网址重新复制一次</Line>
  if (!p) return null
  const from = p.venues.find((x) => x.id === s.venue)?.origin,
    // 观众去向正在用千舆的那一份
    seen = !!from && same(s.tickets, from.districts),
    // 站口照千舆定过的，说清不照它定会差多少人；还没算好就先说前半句
    slow = tunedOf(model, s),
    tuned = slow.length > 0,
    fewer = tuned && carsNow.value,
    /** 采用了方案以后，同一件事会换成另一个数，看的人要糊涂：只在不做安排时说 */
    miss = denseNow.value?.loose == null || hasLevers(s) ? 0 : denseNow.value.now - denseNow.value.loose,
    /** 千舆给了什么，不照它会怎样 */
    lack = `高德千舆数出${s.venue === 'birdnest' ? '奥体中心站进得慢' : '了站口快慢'}，不照它会少算约 ${about(miss)} 人`
  /** 没接高德也点得开的一条：赶不上的人最多的那一处，在高德网页上怎么走 */
  const top = v ? v.stranded.reduce((m, x, i) => (x > v.stranded[m] ? i : m), 0) : -1,
    venue = model.venue(s.venue),
    to = top >= 0 && v!.stranded[top] >= 1 ? p.networks[s.service].stations[top] : null,
    url = to && stationUri({ name: venue.name, lng: venue.lng, lat: venue.lat }, to),
    /** 配了接驳车：送人最多的那条车路，也不用 Key */
    ride = v?.shuttle && same(v.scenario, s) ? [...v.shuttle.stops].sort((a, b) => b.riders - a.riders)[0] : null,
    end = ride && p.networks[s.service].stations[ride.stop],
    worst =
      end?.x != null ? (
        <a
          class="live-go"
          href={driveUri(
            { name: s.pickup?.name ?? venue.name, lng: s.pickup?.lng ?? venue.lng, lat: s.pickup?.lat ?? venue.lat },
            { name: placeText(end.n), lng: end.x, lat: end.y! },
          )}
          target="_blank"
          rel="noopener noreferrer"
        >
          在高德地图看接驳车去{placeText(end.n)}的路
        </a>
      ) : (
        url && (
          <a class="live-go" href={url} target="_blank" rel="noopener noreferrer">
            在高德地图看去{placeText(to!.n)}怎么走
          </a>
        )
      )
  /** 只有一行：现查到了就说查到什么，没查就说高德在这里管什么 */
  const c = carsNow.value
  if (seenOn.value && showSeen.value && !open.value) return <Versus />
  /** 手机上接了高德：先说查到什么，千舆那句单独留一行，别的不说 */
  const both = (found: ComponentChildren) =>
    typeof found === 'string' && short && small.value && !open.value && tuned && fewer && miss >= 50
  const used = (found: ComponentChildren) => (
    <Line>
      <button onClick={tuned && fewer && typeof found !== 'string' ? compare : toAmap}>
        {typeof found === 'string' ? (
          <b>{found}</b>
        ) : tuned ? (
          <b class="is-origin">{miss >= 50 ? lack : '站口放人快慢，照高德千舆定过'}</b>
        ) : (
          seen && <b class="is-origin">观众从哪来，按高德千舆的客流画像推</b>
        )}
        {!both(found) && (
          <span class={`live-more${tuned && fewer && typeof found !== 'string' ? ' is-first' : ''}`}>
            {tuned && fewer && typeof found !== 'string' ? '看站口对照' : `高德用在 ${AMAP_COUNT} 处`}
          </span>
        )}
      </button>
      {both(found) && (
        <button onClick={compare}>
          <b class="is-origin">{lack}</b>
        </button>
      )}
      {typeof found !== 'string' && found}
      {!canQuery(config.value) && worst}
    </Line>
  )
  // 手机的首屏窄：没接高德、又没有这一场的千舆可说，就不占这两行，「依据」里都写着
  if (!canQuery(config.value)) return tuned || seen ? used(null) : short && small.value ? null : used(LINES_SAY)
  // 接驳车已经查到结论的，别的哪一项没查成，不说「没连上」：那是依据页要写的
  if (l.on === 'bad' && !(l.trouble === 'down' && checkNow.value && checkNow.value.on !== 'busy'))
    return (
      <Line>
        <button onClick={l.trouble === 'down' ? again : toAmap}>
          <b>
            {l.trouble === 'down' ? '高德暂时没连上，' : `高德没接通：${l.why}。`}先看离线推演，数字不变。
            {l.trouble === 'down' && seen && '观众从哪来，是按高德千舆的客流画像推的。'}
          </b>
          <span class="live-more">{l.trouble === 'down' ? '再查一次' : '怎么改'}</span>
        </button>
      </Line>
    )
  // 电脑上翻到「怎么办」时，这一行跟着方案走，摆在右边，见 Moves.tsx；标题底下让给地图
  if (checkNow.value) return !small.value && open.value && tab.value === 'how' ? null : <CheckLine />
  if (!a || a.of !== checkKey(s)) return used(l.on === 'trying' ? '正在连高德' : null)
  const S = p.networks[s.service].stations
  const rows = a.list.flatMap((d) => {
    const x = checked.value.get(d)
    return x && !x.error && x.exit != null ? [{ d, at: x.at, ...exits(x) }] : []
  })
  if (short && !small.value && !open.value)
    return (
      <Asked
        rows={rows}
        busy={a.busy}
        gate={
          tuned
            ? `站口放人快慢照它定${denseNow.value?.loose != null && denseNow.value.now - denseNow.value.loose >= 50 ? `，不照它会少算约 ${about(denseNow.value.now - denseNow.value.loose)} 人` : ''}`
            : ''
        }
      />
    )
  const road = short && roadAhead()
  // 白天查的路况说明不了散场那一刻，先说不受钟点影响的末班
  if (road && !(road.far && rows.some((x) => x.ours >= 0 && x.amap! < x.ours))) return used(road.brief)
  if (short && a.busy) return used(ASKING)
  // 末班核完了，接着查末班以后怎么回：这是只有高德答得上来的
  const home = nightNow.value
  if (short && home && home.rows.length && !(road && road.far)) {
    const say = rideHead(
      home.rows.map((x) => ({
        name: placeText(S[x.station].n),
        lines: x.plan?.lines ?? null,
        taxi: x.taxi,
        error: x.error,
      })),
      clockText(home.at),
    )
    if (!home.busy && say) return used(`高德 ${hm(home.asked)} 查：${say}`)
  }
  if (short && home?.busy && !(road && road.far)) return used(ASKING)
  if (rows.length && short && rows.every((x) => x.ours >= 0))
    return used(
      `${hm(Math.max(...rows.map((x) => x.at)))} 请高德倒推 ${earlierSay(
        rows.map((x) => ({ name: placeText(S[x.d].n), ours: x.ours, amap: x.amap! })),
        v && moreAll(v),
      )}`,
    )
  if (rows.length)
    return (
      <Line>
        <button onClick={toAmap} title="看全部核对结果">
          <b>一直坐到本站，最晚几点走出场馆</b>
          {rows.map((x) => (
            <span key={x.d}>
              {placeText(S[x.d].n)}：我们算 {x.ours < 0 ? '已没车' : hm(x.ours)}，高德 {hm(x.amap!)}
            </span>
          ))}
          <span>查询于 {hm(Math.max(...rows.map((x) => x.at)))}</span>
        </button>
      </Line>
    )
  if (a.busy) return used('正在请高德核对末班')
  if (a.held)
    return (
      <Line>
        <button onClick={() => void goOn()}>
          <span>这一页自动核对的次数用完了，点一下接着核对这一场的末班</span>
        </button>
      </Line>
    )
  return (
    <Line>
      <button onClick={toAmap}>
        <span>受影响最大的几个片区，高德没给全程坐地铁的走法，没法对照</span>
      </button>
    </Line>
  )
}
