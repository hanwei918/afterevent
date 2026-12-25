/** 标题下面那一行：高德此刻的路况下，这套接驳方案几班接不上、约剩多少人；右边直接按路况重排 */
import { about, adopt, hm, scenario, shown } from '../state/store.ts'
import { sooner } from '../state/scenario.ts'
import { backToPlan, better, checkNow, driveNote, looked, replan, planKey, replanNote, stay } from '../live/recheck.ts'
import { crowdSay, skirt } from '../live/skirt.ts'
import { swapNow } from './Worth.tsx'
import { seeRoad, SKIRT } from '../state/road.ts'
import { gap } from '../text/text.ts'
import { toAmap } from './NeedKey.tsx'

export function CheckLine() {
  const x = checkNow.value,
    moving = !!driveNote.value,
    best = better.value,
    hold = stay.value,
    k = x?.on !== 'done' && skirt.value?.of === planKey(scenario.value) ? skirt.value : null,
    /** 有几条接驳线要从散场人流里穿过去 */
    crowd = !!k?.cross.length && `${crowdSay(k)}，看怎么绕开`,
    r = looked.value?.r,
    alt = swapNow.value,
    /** 有班次接不上：不派车、再早一点散，剩得比重排以后还少，就给出那一套 */
    turn = r?.late && alt && !alt.plan.buses && (best || hold) && gap(alt.left, best?.left ?? r.left) >= 0 ? alt : null,
    up = turn ? null : best
  if (!x) return null
  const [a, miss, b] = x.say
  return (
    <div class={`live-line check is-${x.on}`}>
      <p class="check-say" role="status">
        <b>
          {up && x.on === 'fine' ? (
            `高德此刻路况：重排一下，同样 ${shown.value!.scenario.buses} 辆车，再少约 ${gap(up.left, up.was).toLocaleString('zh-CN')} 人`
          ) : (
            <>
              {a}
              {miss && <em>{miss}</em>}
              {b}
              {up && (
                <>
                  。照高德重排，剩 <span class="check-big">{about(up.left)}</span> 人
                </>
              )}
              {turn && (
                <>
                  。早 {sooner(turn.plan)} 分钟散、不派车，剩 <span class="check-big">{about(turn.left)}</span> 人
                </>
              )}
            </>
          )}
        </b>
      </p>
      {!turn && (up || (x.on === 'late' && !hold)) && (
        <button class={`check-do${up && !r?.far ? ' is-gold' : ''}`} disabled={moving} onClick={() => void replan()}>
          {moving ? '正在重排' : '按高德路况重排'}
        </button>
      )}
      {turn && (
        <button class="check-do is-gold" onClick={() => adopt(turn.plan)}>
          改成这一套
        </button>
      )}
      {x.at != null && (
        <p class="check-more">
          {/* 白天查的路况，不当成散场那一刻的结论 */}
          {r?.far && x.on !== 'done' && <b>现在不是散场时段，当晚散场前再查一次才算数</b>}
          {x.on === 'done' ? (
            <>
              <span>
                按 {hm(x.at)} 的路况
                {x.was != null && `，原来的方案约剩 ${about(x.was)} 人`}
              </span>
              <button onClick={backToPlan}>回到原来的方案</button>
            </>
          ) : (
            <button onClick={toAmap}>
              {hm(x.at)} 查的，{x.on === 'late' ? '看是哪几班' : '看明细'}
            </button>
          )}
          {crowd && <button onClick={() => seeRoad(SKIRT)}>{crowd}</button>}
          {hold && x.on === 'late' && !turn && <span>{hold}</span>}
          {replanNote.value && <span>{replanNote.value}</span>}
        </p>
      )}
    </div>
  )
}
