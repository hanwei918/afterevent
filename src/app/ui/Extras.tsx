/** 协调会单里要用高德的几块：上客点、夜班公交、司机导航 */
import { useEffect, useMemo, useState } from 'preact/hooks'
import { hm, model, scenario, set, shown } from '../state/store.ts'
import {
  amapRest,
  amapTools,
  CAR_NOTE,
  clockNow,
  config,
  driveNote,
  findNight,
  findSpots,
  nightNow,
  pickupAt,
  yardNow,
  pickupBlind,
  pickupBy,
  routes,
  spots,
  walkPaths,
} from '../live/live.ts'
import { bareText, placeText } from '../text/text.ts'
import { NeedKey } from './NeedKey.tsx'
import { RideRows } from './Ride.tsx'
import { RoadLinks, WalkLink } from './Road.tsx'
import { isOther } from '../../amap/parking.ts'
import type { Pickup } from '../state/scenario.ts'
import { shareMap } from '../../amap/share.ts'
import { MAX_PATHS, stillQuery, type Still } from '../../amap/still.ts'
import type { LngLat } from '../../amap/rest.ts'
import { driveUri, searchUri } from '../../amap/uri.ts'
import { canMcp, canQuery } from '../../amap/config.ts'
import { shuttleLines } from '../../agent/tools.ts'
import qrcode from 'qrcode-generator'

/** 一页最多自动取这么多张图，来回换设定时不把额度耗光；再要就自己点 */
let budget = 12
/** 高德静态地图：真实道路和此刻的路况，上面是我们要画的线和点。只在网页上看，不打印 */
function StillMap({ of, plan, alt, say }: { of: string; plan: Still | null; alt: string; say: string }) {
  const [got, setGot] = useState<{ of: string; src?: string; bad?: string; at: number } | null>(null),
    [ask, setAsk] = useState(0)
  const api = amapRest(),
    can = !!api?.canStill,
    free = budget > 0
  useEffect(() => {
    if (!can || !plan || got?.of === of || (!free && !ask)) return
    const c = new AbortController(),
      t = setTimeout(async () => {
        budget--
        try {
          const src = await api!.still(stillQuery(plan), c.signal)
          setGot({ of, src, at: clockNow() })
        } catch (e) {
          if ((e as Error).name !== 'AbortError') setGot({ of, bad: (e as Error).message, at: clockNow() })
        }
      }, 1200)
    return () => {
      clearTimeout(t)
      c.abort()
    }
  }, [of, can, !!plan, ask])
  useEffect(
    () => () => {
      if (got?.src) URL.revokeObjectURL(got.src)
    },
    [got],
  )
  if (!can || !plan) return null
  const now = got?.of === of ? got : null
  return (
    <figure class="still no-print">
      {now?.src ? (
        <img src={now.src} alt={alt} width={plan.size[0]} height={plan.size[1]} />
      ) : (
        <div class="still-wait" style={{ aspectRatio: plan.size.join(' / ') }}>
          {now?.bad ? `没取到高德地图：${now.bad}。` : free || ask ? '正在请高德画图……' : ''}
          {(now?.bad || !(free || ask)) && (
            <button
              class="quiet"
              onClick={() => {
                setGot(null)
                setAsk(ask + 1)
              }}
            >
              请高德画图
            </button>
          )}
        </div>
      )}
      {now?.src && (
        <figcaption>
          {say}高德地图，{hm(now.at)} 的路况。只在网页上看，不随协调会单打印。
        </figcaption>
      )}
    </figure>
  )
}
/** 右栏里只有约 360 像素宽，要得再大，高德自己的路名和审图号就缩得看不清 */
const SIZE: [number, number] = [400, 280]

/** 上客点在哪：场馆、上客点和周边车站摆在一张真实地图上 */
function PickupMap() {
  const s = scenario.value,
    v = shown.value
  if (!v || !s.pickup || pickupBlind(s)) return null
  const venue = model.venue(s.venue),
    S = model.packs.networks[s.service].stations,
    near = venue.access.slice(0, 4).flatMap((a) => {
      const x = S.find((y) => y.n === a.station)
      return x?.x == null ? [] : [{ text: `${bareText(a.station)}站`, at: [x.x, x.y!] as LngLat }]
    })
  const plan: Still = {
    size: SIZE,
    paths: walkPaths.value.map((x) => x.path),
    marks: [{ text: '上', at: [s.pickup.lng, s.pickup.lat] }],
    labels: [
      ...near,
      { text: venue.name, at: [venue.lng, venue.lat] },
      { text: '上客点', at: [s.pickup.lng, s.pickup.lat], main: true },
    ],
  }
  return (
    <StillMap
      of={`${s.venue}|${s.pickup.lng},${s.pickup.lat}|${plan.paths.length}`}
      plan={plan}
      alt={`${s.pickup.name}和周边车站的位置`}
      say={`上客点是${s.pickup.name}${plan.paths.length ? '，蓝线是从场馆走到各车站的路' : ''}。`}
    />
  )
}

/** 一排停车场，点一个就在那里上客 */
function Lots({ list }: { list: Pickup[] }) {
  return list.length ? (
    <div class="chips no-print">
      {list.map((p) => (
        <button key={p.name} aria-pressed={scenario.value.pickup?.name === p.name} onClick={() => set({ pickup: p })}>
          <b>{p.name}</b>
          <span>走约 {p.walk} 分钟</span>
        </button>
      ))}
    </div>
  ) : (
    <p class="note no-print">附近没有场地自己的停车场，下面是酒店、餐馆和商场的。</p>
  )
}

/** 上客点：自己填，或者请高德找附近的停车场。行车时间和司机导航都从那里算 */
export function PickupSpot() {
  const s = scenario.value,
    x = spots.value?.venue === s.venue ? spots.value : null,
    can = canQuery(config.value)
  const [name, setName] = useState(''),
    [walk, setWalk] = useState('8'),
    [say, setSay] = useState('')
  const own = async (e: Event) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    if (!can) {
      pickupBy(n, Math.min(60, Math.max(1, Math.round(Number(walk)) || 8)))
      setName('')
      return
    }
    setSay('正在请高德定位')
    const bad = await pickupAt(n)
    setSay(bad ? `${bad}。` : '')
    if (!bad) setName('')
  }
  return (
    <div class="spot">
      <p>
        上客点：
        {s.pickup
          ? `${s.pickup.name}，从场馆走约 ${s.pickup.walk} 分钟。${pickupBlind(s) ? '行车时间仍从场馆中心点算。' : ''}`
          : `还没定，开演前必须定下。${
              yardNow.value ? `高德的行车时间先从「${yardNow.value.name}」入口算。` : '行车时间先从场馆中心点算。'
            }`}
      </p>
      <form class="spot-own no-print" onSubmit={(e) => void own(e)}>
        <input
          type="text"
          aria-label="上客点的名字"
          placeholder={can ? '谈好的地方，写路名和路口' : '谈好的地方'}
          value={name}
          onInput={(e) => {
            setName(e.currentTarget.value)
            setSay('')
          }}
        />
        {!can && (
          <label>
            走
            <input
              type="number"
              min={1}
              max={60}
              aria-label="从场馆走几分钟"
              value={walk}
              onInput={(e) => setWalk(e.currentTarget.value)}
            />
            分钟
          </label>
        )}
        <button class="quiet" disabled={say.startsWith('正在')}>
          用这里
        </button>
        {s.pickup && (
          <button type="button" class="quiet" onClick={() => set({ pickup: undefined })}>
            先不定
          </button>
        )}
      </form>
      {say && (
        <p class="note no-print" role="status">
          {say}
        </p>
      )}
      {can && !x?.list.length && (
        <p class="no-print">
          <button class="quiet" disabled={x?.busy} onClick={() => void findSpots()}>
            {x?.busy ? '正在请高德找……' : '请高德找附近的停车场'}
          </button>
          {x?.note && <span class="note"> {x.note}</span>}
        </p>
      )}
      {x && x.list.length > 0 && (
        <>
          <Lots list={x.list.filter((p) => !isOther(p.name))} />
          {x.list.some((p) => isOther(p.name)) && (
            <details class="lots-more no-print">
              <summary>其他停车场：酒店、餐馆、商场自己的</summary>
              <Lots list={x.list.filter((p) => isOther(p.name))} />
            </details>
          )}
          <p class="note no-print">
            {x.note && `${x.note}。`}高德只说明这里有停车场。49 座大巴能不能进、当晚能不能用，要问场地方。
          </p>
        </>
      )}
      {s.pickup && !pickupBlind(s) && <WalkLink />}
      <PickupMap />
    </div>
  )
}

/** 剩下的人：夜班公交和打车费。和「怎么办」页是同一份，那边自己查过了，这里直接有 */
export function Night() {
  if (!canQuery(config.value)) return <NeedKey what="夜班公交和打车费" />
  return nightNow.value ? (
    <RideRows />
  ) : (
    <p class="no-print">
      <button class="quiet" onClick={() => void findNight()}>
        请高德查夜班公交和打车费
      </button>
    </p>
  )
}

const qrSvg = (text: string) => {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  return q.createSvgTag({ cellSize: 3, margin: 6, scalable: true })
}

/** 接驳车走哪条路：高德算出的路线画在真实道路上 */
function RouteMap() {
  const v = shown.value
  if (!v?.shuttle) return null
  const s = v.scenario,
    S = model.packs.networks[s.service].stations,
    from = s.pickup && !pickupBlind(s) ? s.pickup : model.venue(s.venue),
    // 高德没给路线的去处不画；路线是查齐了才一起放出来的
    all = v.shuttle.stops.filter((x) => routes.value.has(x.stop)),
    ready = all.length > 0 && !driveNote.value
  const stops = all.slice(0, MAX_PATHS),
    more = v.shuttle.stops.length - stops.length
  const plan: Still | null = ready
    ? {
        size: SIZE,
        paths: stops.map((x) => routes.value.get(x.stop)!),
        marks: [{ text: '发', at: [from.lng, from.lat] }],
        labels: [
          ...stops.map((x) => ({
            text: `${bareText(S[x.stop].n)}${x.runs}班`,
            at: [S[x.stop].x!, S[x.stop].y!] as LngLat,
          })),
          {
            text: s.pickup && !pickupBlind(s) ? '上客点' : model.venue(s.venue).name,
            at: [from.lng, from.lat],
            main: true,
          },
        ],
      }
    : null
  return (
    <StillMap
      of={`${from.lng},${from.lat}|${stops.map((x) => `${x.stop}:${x.runs}`).join()}`}
      plan={plan}
      alt={`接驳车开往${stops.map((x) => S[x.stop].n).join('、')}的路线`}
      say={`蓝线是高德算出的接驳路线${more > 0 ? `，只画了班次最多的 ${stops.length} 条` : ''}。`}
    />
  )
}

/** 司机导航：每个方向一个码，不用 Key；经 server.mjs 打开时，还能请高德 MCP 把几条线做成一张专属地图 */
export function DriverMap() {
  const v = shown.value,
    whole = canMcp(config.value)
  const [state, setState] = useState<{ of: string; url?: string; note?: string; busy?: boolean } | null>(null)
  // 线路没变，做好的地图就还能用
  const id = useMemo(() => (v?.shuttle ? JSON.stringify(shuttleLines(model, v)) : ''), [v]),
    cur = state?.of === id ? state : null
  const codes = useMemo(() => {
    if (!v?.shuttle) return []
    const lines = shuttleLines(model, v)[1],
      s = v.scenario
    // 码是给司机的手机扫的，从他当时的位置出发；点开的链接多半在电脑上，要带起点。
    // 码会被截图、打印，上客点是高德查来的，坐标不能写进去：起点用场馆，上客点按名字在场馆附近搜
    const code = (title: string, url: string, scan: string) => ({ title, url, svg: qrSvg(scan) })
    const venue = model.venue(s.venue),
      gate = { name: venue.full.replace(/（.*）/, ''), lng: venue.lng, lat: venue.lat },
      meet = s.pickup && !pickupBlind(s) ? searchUri(s.pickup.name, gate) : ''
    return [
      ...(meet ? [code(`先到${s.pickup!.name}`, meet, meet)] : []),
      ...lines.map((l) =>
        code(placeText(l.title.split('，')[0]), driveUri(gate, l.stops[1]), driveUri(null, l.stops[1])),
      ),
    ]
  }, [v])
  const moving = !!driveNote.value
  if (!v?.shuttle) return null
  const go = async () => {
    setState({ of: id, busy: true })
    try {
      setState({ of: id, url: await shareMap(amapTools()!, ...shuttleLines(model, v)) })
    } catch (e) {
      setState({ of: id, note: (e as Error).message })
    }
  }
  return (
    <>
      <RouteMap />
      <RoadLinks />
      <p class="driver-say">司机用高德地图 App 或手机相机扫码，从当时的位置直接导航过去。</p>
      <div class="codes">
        {codes.map((x) => (
          <a key={x.title} href={x.url} target="_blank" rel="noreferrer">
            <span class="driver-qr" dangerouslySetInnerHTML={{ __html: x.svg }} />
            <b>{x.title}</b>
          </a>
        ))}
      </div>
      <p class="note">{CAR_NOTE}。</p>
      {whole &&
        (cur?.url ? (
          <div class="driver">
            <div class="driver-qr" dangerouslySetInnerHTML={{ __html: qrSvg(cur.url) }} />
            <p>
              用高德地图 App 扫一扫，几条线都在这一张专属地图里。
              <a href={cur.url} target="_blank" rel="noreferrer">
                已经在手机上，点这里
              </a>
            </p>
          </div>
        ) : (
          <p class="no-print">
            <button class="quiet" disabled={cur?.busy || moving} onClick={() => void go()}>
              {cur?.busy ? '正在请高德生成……' : '再做一张全部线路的专属地图'}
            </button>
            {(cur?.note || moving || state) && (
              <span class="note">
                {' '}
                {cur?.note ?? (moving ? '行车时间还在复算，定下来再做' : cur ? '' : '接驳方案变了，要重做一张')}
              </span>
            )}
          </p>
        ))}
    </>
  )
}
