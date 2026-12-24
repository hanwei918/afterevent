/** 标题下面那一行：高德此刻的路况下，这套接驳方案几班接不上、约剩多少人；右边直接按路况重排 */
import { about, hm } from '../state/store.ts'
import { backToPlan, checkNow, driveNote, replan, replanNote } from '../live/recheck.ts'
import { toAmap } from './NeedKey.tsx'

export function CheckLine() {
  const x = checkNow.value,
    moving = !!driveNote.value
  if (!x) return null
  const [a, miss, b] = x.say
  return (
    <div class={`live-line check is-${x.on}`}>
      <p class="check-say" role="status">
        <b>
          {a}
          {miss && <em>{miss}</em>}
          {b}
        </b>
      </p>
      {x.on === 'late' && (
        <button class="check-do" disabled={moving} onClick={() => void replan()}>
          {moving ? '正在重排' : '按路况重排'}
        </button>
      )}
      {x.at != null && (
        <p class="check-more">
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
          {replanNote.value && <span>{replanNote.value}</span>}
        </p>
      )}
    </div>
  )
}
