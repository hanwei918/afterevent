/** 高德复核接驳车：同一套方案，换成高德此刻的行车时间再走一遍。方案和人数都不跟着变，除非人点「按这个路况重排」 */
import '../styles/live.css'
import { about, busy, hm, set, shown } from '../state/store.ts'
import { canQuery } from '../../amap/config.ts'
import {
  backToPlan,
  better,
  CAR_NOTE,
  config,
  driveNote,
  driveSay,
  link,
  looked,
  lookedSay,
  recheckNow,
  redo,
  replan,
  replanned,
  replanNote,
  firm,
  stay,
  yardNow,
} from '../live/live.ts'

export function Recheck() {
  const v = shown.value
  if (!v?.shuttle || !canQuery(config.value)) return null
  const x = looked.value,
    say = lookedSay.value,
    re = replanned.value,
    moving = !!driveNote.value,
    up = better.value,
    // 离散场还早，这时候的路况当不得真：重排的按钮不抢眼
    far = !!x?.r?.far
  if (re)
    return (
      <div class="recheck" aria-live="polite">
        <p>
          {driveSay(
            v.scenario,
            v.shuttle.stops.map((y) => y.stop),
          )}
          。
        </p>
        {re.was != null && !busy.value && (
          <p>
            同样的路况，原来的方案剩约 {about(re.was)} 人，重排以后剩约 {about(v.totals.strandedAll)} 人。
          </p>
        )}
        <p class="recheck-do no-print">
          <button class="quiet" onClick={backToPlan}>
            回到原来的方案
          </button>
        </p>
      </div>
    )
  if (say)
    return (
      <div class="recheck" aria-live="polite">
        <p>
          <b>{say.head}。</b>
          {say.when}
        </p>
        {up && (
          <p>
            <b>
              {far ? `${hm(x!.r!.at)} 的路上` : '按这个路况重排'}，同样 {v.scenario.buses} 辆车能从约 {about(up.was)}{' '}
              人降到约 {about(up.left)} 人
              {up.add.length > 0 &&
                `，${up.drop.length ? `去处由${up.drop.join('、')}换成` : '加去'}${up.add.join('、')}`}
              ，{firm(up)}。{far && '散场前再查一次，照那时的排。'}
            </b>
          </p>
        )}
        {stay.value && <p>{stay.value}。</p>}
        <p class="note">
          {say.more.join('')}
          {CAR_NOTE}。
        </p>
        {say.start && (
          <p class="note">
            {say.start}。
            {yardNow.value && (
              <button class="quiet no-print" onClick={() => set({ pickup: yardNow.peek()! })}>
                就在这里上客
              </button>
            )}
          </p>
        )}
        <p class="recheck-do no-print">
          <button class="quiet" disabled={x!.busy || moving} onClick={recheckNow}>
            {x!.busy ? '正在重新查……' : '重新查'}
          </button>
          <button class={up && !far ? 'primary' : 'quiet'} disabled={x!.busy || moving} onClick={() => void replan()}>
            {moving ? '正在重排……' : '按这个路况重排'}
          </button>
        </p>
        {replanNote.value && <p class="note">{replanNote.value}。</p>}
      </div>
    )
  if (x?.held)
    return (
      <p class="recheck no-print">
        这一页自动查的次数用完了。
        <button class="quiet" onClick={recheckNow}>
          请高德复核这套方案
        </button>
      </p>
    )
  if (x?.why || link.value.on === 'bad')
    return (
      <p class="recheck">
        高德这次没查成：{x?.why ?? link.value.why}。先看离线推演，数字不变。
        <button class="quiet no-print" onClick={redo}>
          再查一次
        </button>
      </p>
    )
  return <p class="recheck">正在请高德按此刻的路况复核这套方案……</p>
}
