/** 大地图上单看一条接驳路线时，旁边那张说明；和协调会单里去那儿看的按钮 */
import { useEffect } from 'preact/hooks'
import { about, hm, scenario } from '../state/store.ts'
import { open } from '../state/layout.ts'
import { replanned, skirt, skirtSay } from '../live/live.ts'
import { planKey } from '../live/recheck.ts'
import { road, roadNow, roadsNow, seeRoad, SKIRT, startNow, WALKS, watchRoad } from '../state/road.ts'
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
  if (road.value === SKIRT) return <SkirtCard />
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
/** 绕开以后，同一张发车表还剩多少人 */
const skirtLeft = () => {
  const r = skirt.value?.r
  return r
    ? `绕开走，同一张发车表${r.late ? `有 ${r.late} 班接不上末班，` : ` ${r.runs} 班仍都能把人送到家，`}剩约 ${about(r.left)} 人`
    : ''
}
/** 协调会单和「怎么办」里的一段：哪几条接驳线要穿过人流，绕开要多几分钟 */
export function Skirt() {
  const say = skirtSay.value
  if (!say || skirt.value?.of !== planKey(scenario.value)) return null
  return (
    <div class="recheck">
      <p>
        <b>{say.head}。</b>
        {say.rows.length > 0 && (
          <>
            请高德把人走的路都避开再算：
            {say.rows
              .map((x) => `去${x.name} ${x.was} 分钟${x.now == null ? '，没有绕开的路' : `变 ${x.now} 分钟`}`)
              .join('；')}
            。{skirtLeft() && `${skirtLeft()}。`}
            {say.rows.some((x) => x.via) &&
              `${say.rows
                .filter((x) => x.via)
                .map((x) => x.name)
                .join('、')}的司机导航码里已经加上绕行点，加了以后再问过一遍高德，不穿人流。`}
          </>
        )}
      </p>
      <p class="recheck-do no-print">
        <button class="quiet" onClick={() => seeRoad(SKIRT)}>
          在大地图上看人流和车路
        </button>
      </p>
    </div>
  )
}
/** 大地图旁边的说明 */
function SkirtCard() {
  const say = skirtSay.value
  if (!say) return null
  return (
    <aside class="area road" aria-label="接驳车绕开散场人流">
      <button class="area-x" aria-label="关闭，回到全图" onClick={() => (road.value = null)}>
        ×
      </button>
      <h3>接驳车绕开散场人流</h3>
      <p class="area-edge">{say.head}。</p>
      {say.rows.map((x) => (
        <p key={x.name} class="area-big">
          去{x.name} {x.was} 分钟
          {x.now == null ? (
            '，高德没给绕开的路'
          ) : (
            <>
              ，绕开 <b>{x.now}</b> 分钟
            </>
          )}
        </p>
      ))}
      {skirtLeft() && <p class="area-edge">{skirtLeft()}</p>}
      <p class="area-edge road-from">红带是散场的人往地铁站走的路，交给高德当避让区域。封哪几条路，以交管的安排为准</p>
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
