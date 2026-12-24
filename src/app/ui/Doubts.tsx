import { useEffect } from 'preact/hooks'
import { about, band, model, scenario, sense, senseNow, shown, spread, same } from '../state/store.ts'
import { Fold } from './Fold.tsx'
import { DOUBTS, doubtsOf, spanOf } from '../analysis/doubt.ts'

/** 误差有多大，哪条假设最要紧：上面一排是一起变 48 次，下面一次只动一项，同一把尺子 */
export function Doubts() {
  const s = scenario.value,
    x = sense.value,
    r = band.value,
    all = spread.value
  const ok = x && JSON.stringify(x.of) === JSON.stringify(s)
  useEffect(() => {
    const t = setTimeout(() => void senseNow(), 600)
    return () => clearTimeout(t)
  }, [s])
  if (!ok)
    return (
      <Fold title="误差有多大" say="正在逐项试……">
        <p class="note">正在逐项试……</p>
      </Fold>
    )
  const now = shown.value?.totals.strandedAll ?? 0,
    draws = r && all && same(all.of, s) ? all.xs.map((y) => y.stranded) : []
  const rows = [...x.rows].sort((a, b) => Math.abs(b.high - b.low) - Math.abs(a.high - a.low)),
    name = (key: string) => spanOf(DOUBTS.find((y) => y.key === key)!, s, model)
  const hi = Math.max(1, now, ...draws, ...rows.flatMap((q) => [q.low, q.high])),
    at = (v: number) => `${(v / hi) * 100}%`
  const table = (xs: typeof rows) => (
    <table class="areas doubt">
      <tbody>
        {xs.map((q) => {
          const d = name(q.key),
            [a, b] = [Math.min(q.low, q.high), Math.max(q.low, q.high)]
          return (
            <tr key={q.key}>
              <th scope="row">
                {d.name}
                <small>{d.span}</small>
              </th>
              <td class="doubt-bar">
                <i style={{ left: at(a), right: `calc(100% - ${at(b)})` }} />
                <u style={{ left: at(now) }} />
              </td>
              <td class="n">{about(a) === about(b) ? '几乎不变' : `${about(a)} 到 ${about(b)}`}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
  return (
    <Fold
      title="误差有多大"
      say={
        r
          ? `换 48 组假设，八成落在约 ${about(r.low)} 到 ${about(r.high)} 人。最要紧的是「${name(rows[0].key).name}」。`
          : `最要紧的是「${name(rows[0].key).name}」。`
      }
    >
      {r && (
        <p>
          {doubtsOf(s).length} 项假设在各自的上下限里一起变，算 48 次：
          <b>
            八成落在约 {about(r.low)} 到 {about(r.high)} 人之间
          </b>
          。
        </p>
      )}
      <p>最要紧的是「{name(rows[0].key).name}」。先把它问准、量准，误差收得最快。</p>
      {draws.length > 0 && (
        <div class="bs-draws">
          <span>
            一起变 48 次<small>一条细线是一次</small>
          </span>
          <div class="doubt-bar">
            {r && <i style={{ left: at(r.low), right: `calc(100% - ${at(r.high)})` }} />}
            {draws.map((v, i) => (
              <s key={i} style={{ left: at(v) }} />
            ))}
          </div>
          <span class="n">
            {about(r!.low)} 到 {about(r!.high)}
          </span>
        </div>
      )}
      {table(rows.slice(0, 5))}
      {rows.length > 5 && (
        <details class="bs-knobs">
          <summary>其余 {rows.length - 5} 项</summary>
          {table(rows.slice(5))}
        </details>
      )}
      <p class="note">表里一次只动一项，从低到高，看赶不上的人变成多少。竖线是现在的约 {about(now)} 人。仿真估算。</p>
    </Fold>
  )
}
