import { drawn } from '../state/seen.ts'
import { small } from '../state/layout.ts'
import { about, busy, clock, hm, overview, shown, told } from '../state/store.ts'

/** 时间轴左边的读数，兼作曲线的图例：默认是整夜的合计；播放或拖时间轴时，是那一刻 */
export function Clock() {
  const v = drawn.value,
    t = clock.value,
    // 标题里的两个数比这一夜的细账先到，有就用它，两处一直是同一个数。都没到就空着，地方先占好
    swap = v !== shown.value,
    sum = (swap ? null : told.value) ?? (v && { demand: v.totals.demand, now: v.totals.strandedAll }),
    bus = v?.totals.byBus ?? 0
  if (overview.value || !v)
    return (
      <div class={`clock is-whole${v && busy.value ? ' is-old' : ''}${bus >= 1 && small.value ? ' is-four' : ''}`}>
        <p class="clock-time">
          {bus >= 1 && !small.value && sum ? (
            <>
              整夜<small>{about(sum.demand)} 人坐地铁</small>
            </>
          ) : (
            '整夜合计'
          )}
        </p>
        <dl>
          {(bus < 1 || small.value) && (
            <div>
              <dt class="k-exit">坐地铁的</dt>
              <dd>{sum ? about(sum.demand) : ' '}</dd>
            </div>
          )}
          {bus >= 1 && (
            <div>
              <dt class="k-bus">改坐接驳车</dt>
              <dd class="c-bus">{about(bus)}</dd>
            </div>
          )}
          <div class="c-wait">
            <dt class="k-wait">排队或候车</dt>
            <dd>
              <small>最多</small> {v ? about(Math.max(...v.waiting)) : ' '}
            </dd>
          </div>
          <div>
            <dt class="k-lost">赶不上</dt>
            <dd class="c-lost">{sum ? about(sum.now) : ' '}</dd>
          </div>
        </dl>
      </div>
    )
  const i = Math.min(v.exitCum.length - 1, Math.max(0, Math.floor(t - v.t0))),
    at = (a: Float64Array) => (t < v.t0 ? 0 : a[i])
  return (
    <div class={`clock${busy.value ? ' is-old' : ''}`}>
      <time class="clock-time">{hm(t)}</time>
      <dl>
        <div>
          <dt class="k-exit">{small.value ? '已出场' : '坐地铁已出场'}</dt>
          <dd title="到这一刻，坐地铁的人里走出场馆的">{about(at(v.exitCum))}</dd>
        </div>
        <div>
          <dt class="k-wait">{small.value ? '在排队' : '排队或候车'}</dt>
          <dd>{about(at(v.waiting))}</dd>
        </div>
        <div>
          <dt class="k-lost">已赶不上</dt>
          {/* 分母就是标题里那个数：一眼看出到这一刻是几分之几 */}
          <dd class="c-lost" title="到这一刻，占整夜的多少">
            {about(at(v.strandedCum))}
            {!small.value && <small>/{about(sum?.now ?? v.totals.strandedAll)}</small>}
          </dd>
        </div>
      </dl>
    </div>
  )
}
