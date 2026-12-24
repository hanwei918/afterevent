/** 剩下的人半夜怎么回：先一句话，再每个片区一行。
 *  接上高德、采用方案以后自己会查；没采用方案时点一下就查。「怎么办」和协调会单用的是同一份 */
import { about, hasLevers, hm, packs, shown } from '../state/store.ts'
import { canQuery } from '../../amap/config.ts'
import { dayText } from '../../amap/date.ts'
import { config, findNight, nightNow } from '../live/live.ts'
import { rideHome } from '../live/after.ts'
import { at as clockText, placeText } from '../text/text.ts'

/** 查到的结论、几点查的、每个片区一行 */
export function RideRows() {
  const v = shown.value,
    x = nightNow.value,
    say = rideHome.value?.say
  if (!v || !x) return null
  const S = packs.value!.networks[v.scenario.service].stations,
    taxi = x.rows.some((r) => r.taxi > 0),
    people = x.rows.reduce((a, r) => a + r.people, 0),
    bus = x.rows.some((r) => r.plan)
  return (
    <>
      <p class="ride-say" aria-live="polite">
        {x.busy ? '正在请高德逐个片区查夜班公交和打车费……' : say ? `${say}。` : '高德这次没查成。'}
      </p>
      {x.rows.length > 0 && (
        <table class="areas ride-rows">
          <thead>
            <tr>
              <th scope="col">片区</th>
              <th scope="col">还剩</th>
              <th scope="col" class="l">
                {clockText(x.at)} 以后坐什么
              </th>
              {taxi && <th scope="col">打车约</th>}
            </tr>
          </thead>
          <tbody>
            {x.rows.map((r) => (
              <tr key={r.station}>
                <th scope="row">{placeText(S[r.station].n)}</th>
                <td class="n">{about(r.people)} 人</td>
                <td>
                  {r.error ??
                    (r.plan ? (
                      <>
                        {r.plan.lines}
                        <small>全程{r.plan.minutes > 0 ? `约 ${r.plan.minutes} 分钟` : '时间高德没给'}</small>
                      </>
                    ) : (
                      '没有走得成的公交'
                    ))}
                </td>
                {taxi && <td class="n">{r.taxi > 0 ? `${about(r.taxi)} 元` : ''}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!x.busy && (
        <p class="note">
          高德 {hm(x.asked)} 查的，{x.note ? `${x.note}，` : `按 ${dayText(x.date)} `}
          {clockText(x.at)} 从场馆出发算。只查了人最多的 {x.rows.length} 个片区，共约 {about(people)} 人。
          {bus && '夜班车坐不坐得下，要先问公交集团。'}
          <button class="link no-print" onClick={() => void findNight()}>
            重新查
          </button>
        </p>
      )}
    </>
  )
}

/** 「怎么办」的结果下面。没接高德时不占地方：协调会单那一页写着接上以后能查 */
export function Ride() {
  const v = shown.value,
    left = v?.totals.strandedAll ?? 0
  if (!v || left < 20 || !canQuery(config.value)) return null
  return (
    <section class="ride">
      <h2>
        {hasLevers(v.scenario) ? '剩下' : '赶不上的'}约 {about(left)} 人，半夜怎么回
      </h2>
      {nightNow.value ? (
        <RideRows />
      ) : (
        <button class="quiet" onClick={() => void findNight()}>
          请高德查夜班公交和打车费
        </button>
      )}
    </section>
  )
}
