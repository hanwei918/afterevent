/** 大地图上单看一条接驳路线时，旁边那张说明；和协调会单里去那儿看的按钮 */
import { useEffect } from 'preact/hooks'
import { about, hm } from '../state/store.ts'
import { open } from '../state/layout.ts'
import { replanned } from '../live/live.ts'
import { road, roadNow, roadsNow, seeRoad, startNow, WALKS, watchRoad } from '../state/road.ts'
import { approachFrom, approaching, approachNow, approachSay, findApproach } from '../live/approach.ts'

/** 点了去大地图上看。高德还没给路线的不出 */
export function RoadLinks() {
  const list = roadsNow.value
  if (!list.length) return null
  return (
    <>
      <p class="road-ask no-print">在大地图上看这条路：</p>
      <div class="road-links no-print">
        {list.map((x) => (
          <button key={x.stop} class="quiet" onClick={() => seeRoad(x.stop)}>
            去{x.name}
            <small>{Math.round(x.amap ?? x.plan)} 分钟</small>
          </button>
        ))}
      </div>
    </>
  )
}

export function RoadCard() {
  useEffect(watchRoad, [])
  const x = roadNow.value,
    re = replanned.value,
    at = startNow.value
  if (road.value === WALKS) return <WalkCard />
  if (!x) return null
  const others = roadsNow.value.filter((y) => y.stop !== x.stop)
  return (
    <aside class="area road" aria-label={`去${x.name}的接驳路线`}>
      <button class="area-x" aria-label="关闭，回到全图" onClick={() => (road.value = null)}>
        ×
      </button>
      <h3>接驳车去{x.name}</h3>
      <p class="area-big">
        高德{re ? ` ${hm(re.at)} 的路况` : '此刻'}约 <b>{Math.round(x.amap ?? x.plan)}</b> 分钟
      </p>
      <p class="area-edge">
        {re ? '方案就按它排' : `方案按 ${Math.round(x.plan)} 分钟排`}，{x.runs} 班，送约 {about(x.riders)} 人
      </p>
      {x.late > 0 && <p class="road-late">有 {x.late} 班到站时接不上末班</p>}
      <p class="area-edge road-from">
        {at.sure ? '上客点：' : '上客点先按'}
        {at.name}
        {!at.sure && '，还没定'}
      </p>
      <p class="road-more">
        {others.length > 0 && '换一条：'}
        {others.map((y) => (
          <button key={y.stop} class="text" onClick={() => (road.value = y.stop)}>
            {y.name}
          </button>
        ))}
        <button class="text" onClick={() => (open.value = true)}>
          回到单子
        </button>
      </p>
    </aside>
  )
}

/** 上客点选好以后：从哪几个检票口走过去，约几分钟 */
function WalkCard() {
  const x = approachNow.value
  if (!x) return null
  return (
    <aside class="area road" aria-label="走到上客点的路">
      <button class="area-x" aria-label="关闭，回到全图" onClick={() => (road.value = null)}>
        ×
      </button>
      <h3>走到上客点</h3>
      <p class="area-big">{approachSay(x)}</p>
      <p class="area-edge road-from">{approachFrom(x)}</p>
      <p class="area-edge">上客点：{startNow.value.name}。49 座大巴能不能进，要问场地方</p>
      <p class="road-more">
        <button class="text" onClick={() => (open.value = true)}>
          回到单子
        </button>
      </p>
    </aside>
  )
}
/** 点了先量，量好就飞过去 */
export function WalkLink() {
  const x = approachNow.value
  return (
    <p class="no-print">
      <button
        class="quiet"
        disabled={approaching.value}
        onClick={() => void findApproach().then((ok) => ok && seeRoad(WALKS))}
      >
        {approaching.value ? '正在量……' : '在大地图上看从检票口怎么走过去'}
      </button>
      {x && <span class="note"> {approachSay(x)}</span>}
    </p>
  )
}
