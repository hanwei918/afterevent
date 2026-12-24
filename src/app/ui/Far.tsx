import { canQuery } from '../../amap/config.ts'
import { config, measureWalks, useWalks, walked, walkNote, walkSwap } from '../live/live.ts'
import { about, hm, num, scenario, set } from '../state/store.ts'
import { Fold } from './Fold.tsx'
import { swapSay, WALKS } from '../live/walks.ts'

/** 走到车站的路，换一种量法差多少，和千舆那晚对不对得上 */
export function Far() {
  return (
    <Fold
      title={WALKS.title}
      say={`${WALKS.rows.length} 种量法，赶不上的人从约 ${about(Math.min(...WALKS.rows.map((x) => x.people)))} 到 ${about(Math.max(...WALKS.rows.map((x) => x.people)))} 人。`}
    >
      <table class="areas bs-far">
        <thead>
          <tr>
            {WALKS.heads.map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WALKS.rows.map((x) => (
            <tr key={x.by + x.from}>
              <th scope="row">
                {x.by}
                <small>{x.from}</small>
              </th>
              <td class="n">约 {about(x.people)} 人</td>
              <td class="n">{x.off} 个百分点</td>
            </tr>
          ))}
        </tbody>
      </table>
      {WALKS.text.map((x) => (
        <p key={x}>{x}</p>
      ))}
      <p class="note">{WALKS.note}</p>
    </Fold>
  )
}

/** 放在「走到车站多久」的表下面：点了才量，量得多少先摆出来，用不用由人定 */
export function WalkAsk() {
  const s = scenario.value,
    x = walked.value.get(s.venue),
    note = walkNote.value
  if (!canQuery(config.value)) return null
  const list = Object.entries(x?.meters ?? {}),
    swaps = !!x && Object.keys(walkSwap(s.venue, x.meters)).length > 0
  return (
    <>
      {x && list.length > 0 && (
        <p class="note">
          高德步行规划从{x.starts > 1 ? ` ${x.starts} 处` : ''}
          {x.from}量到站口{x.starts > 1 ? '，取平均' : ''}：{list.map(([n, m]) => `${n} ${num(m)} 米`).join('，')}。
          {x.centre.length > 0 && `${x.centre.join('、')}没有带编号的口，量到车站正中。`}查询于 {hm(x.at)}。
        </p>
      )}
      {s.walks ? (
        <p>
          <button class="quiet" onClick={() => set({ walks: undefined })}>
            改回原来的路程
          </button>
        </p>
      ) : !x ? (
        <p>
          <button class="quiet" disabled={note?.startsWith('正在')} onClick={() => void measureWalks()}>
            请高德量步行路程
          </button>
        </p>
      ) : (
        swaps && (
          <p>
            <button class="quiet" onClick={useWalks}>
              没公布路程的站，换成高德的
            </button>
          </p>
        )
      )}
      {note && (
        <p class="note" role="status">
          {note}
          {/[^。]$/.test(note) && '。'}
        </p>
      )}
      {swaps && <p class="note">{swapSay(s.venue)}</p>}
      {x && !swaps && list.length > 0 && <p class="note">各站都有公布的路程，不用换。</p>}
    </>
  )
}
