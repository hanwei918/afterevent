/** 「怎么办」：先比三招，再看要不要求地铁，再配几档方案；想自己一项项调的，都收在最后 */
import { useEffect } from 'preact/hooks'
import { config, driveSay } from '../live/live.ts'
import { canQuery } from '../../amap/config.ts'
import { Moves } from './Moves.tsx'
import { Ride } from './Ride.tsx'
import { Easy } from './Easy.tsx'
import { Tiers } from './Tiers.tsx'
import { Worth } from './Worth.tsx'
import { Skips } from './Skips.tsx'
import { Recheck } from './Recheck.tsx'
import { Skirt } from './Road.tsx'
import { NeedKey } from './NeedKey.tsx'
import { BUS_LOAD, busFee, endEarly, gainNote, planned, sooner, withLine } from '../state/scenario.ts'
import { afterText, lineText, placeText, worse } from '../text/text.ts'
import { MAX_BUSES, type Steady } from '../state/worker.ts'
import { extMax } from '../analysis/recommend.ts'
import {
  about,
  after,
  base,
  clock,
  curveNow,
  eventKey,
  hm,
  hover,
  model,
  num,
  ranking,
  rankNow,
  ranks,
  same,
  scenario,
  set,
  shown,
  steady,
  unguided,
  unguidedNow,
  valueAt,
} from '../state/store.ts'

export function How() {
  const s = scenario.value,
    v = shown.value,
    b = base.value
  if (!v || !b) return <p class="wait">正在推算第一场散场……</p>
  return (
    <>
      <Moves>
        <Worth />
        <Tiers />
      </Moves>
      <Ride />
      <Easy />
      {s.buses > 0 && <Shuttle />}
      <details class="hand">
        <summary>自己一项项调</summary>
        <Early />
        <Metro />
        <Fleet />
      </details>
    </>
  )
}

function Early() {
  // 都从原定时刻往前数，减的是照现在这套安排、只把时刻挪回原定的人数
  const s = scenario.value,
    end = planned(s),
    now = sooner(s),
    c = curveNow.value,
    was = valueAt(c, end)
  const cut = (n: number) => {
    const e = valueAt(c, end - n)
    return e != null && was != null ? was - e : null
  }
  return (
    <section>
      <h2>提前散场</h2>
      <div class="chips">
        {[10, 20, 30].map((n) => {
          const g = cut(n)
          return (
            <button
              key={n}
              aria-pressed={now === n}
              disabled={g == null || end - n < 21 * 60}
              onClick={() => {
                const x = endEarly(s, now === n ? 0 : n)
                set(x)
                clock.value = x.end
              }}
            >
              <b>早 {n} 分钟</b>
              <span>{g == null ? '计算中' : g < 10 ? '几乎没变化' : `少 ${about(g)} 人`}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function Metro() {
  const s = scenario.value,
    of = eventKey(s),
    most = extMax(s),
    long = most > 60 ? most : 30
  const list = ranks.value?.of === of ? ranks.value.rows : [],
    st = steady.value?.of === of ? steady.value.r : null,
    trying = ranking.value && ranks.value?.of === of
  const top = list.filter((x) => x.saved > 5 || (s.extend[x.line] ?? 0) > 0).slice(0, 8)
  const max = Math.max(1, ...top.map((x) => x.saved))
  const pack = model.packs.networks[s.service]
  const color = (n: string) => pack.lines.find((l) => l.n === n)!.c
  const near = new Set(
    model
      .venue(s.venue)
      .access.flatMap((a) =>
        pack.lines.filter((l) => l.seq.includes(model.stationId(s.service, a.station))).map((l) => l.n),
      ),
  )
  const best = top[0],
    sp = model.specialAt(s),
    only = !s.buses && !Object.keys(s.extend).length
  const rows = [...new Set([...top.map((x) => x.line), ...Object.keys(s.extend)])]
  return (
    <section>
      <h2>地铁延时</h2>
      {!list.length && !trying && <p>逐条线试一遍：只把这条线的末班往后延 {long} 分钟，能多送多少人到家。</p>}
      {!trying && (
        <button class="quiet" onClick={() => rankNow(long)}>
          {list.length ? '按当前设定重新比较' : '比较每条线'}
        </button>
      )}
      {trying && <p class="note">正在比较，已试 {list.length} 条线。</p>}
      {list.length > 0 && rows.length > 0 && (
        <p class="note">
          只把这一条线的末班延 {long} 分钟，能多送多少人到家。{long > 30 && '这一场散得晚，只延半小时多半还接不上。'}
        </p>
      )}
      {rows.length > 0 && (
        <ul class="lines">
          {rows.map((n) => {
            const r = list.find((x) => x.line === n)
            return (
              <li key={n}>
                <span class="line-name">
                  <i style={{ background: color(n) }} />
                  {lineText(n)}
                </span>
                <span class="line-gain">
                  {r && (
                    <>
                      {r.saved >= 10 && <span class="bar b-metro" style={{ '--k': (r.saved / max).toFixed(3) }} />}
                      {r.saved >= 10 ? `${about(r.saved)} 人` : s.extend[n] ? `已延 ${s.extend[n]} 分` : '没用'}
                    </>
                  )}
                </span>
                <span class="seg" role="group" aria-label={`${n}延时`}>
                  {[...new Set([0, 30, 60, ...(most > 60 ? [most] : []), s.extend[n] ?? 0])]
                    .sort((x, y) => x - y)
                    .map((m) => (
                      <button
                        key={m}
                        aria-pressed={(s.extend[n] ?? 0) === m}
                        // 只有一头管用的线，第一次点就只延那一头
                        onClick={() => set(withLine(s, n, m, s.extend[n] ? s.oneWay?.[n] : r?.only))}
                      >
                        {m ? `${m} 分` : '不延'}
                      </button>
                    ))}
                </span>
                {s.extend[n] > 0 && (
                  <span class="line-way">
                    <span class="seg" role="group" aria-label={`${n}往哪个方向延`}>
                      {[{ dir: undefined, text: '两个方向' }, ...model.ways(s.service, n)].map((w) => (
                        <button
                          key={w.dir ?? -1}
                          aria-pressed={s.oneWay?.[n] === w.dir}
                          onClick={() => set(withLine(s, n, s.extend[n], w.dir))}
                        >
                          {w.text}
                        </button>
                      ))}
                    </span>
                    {r?.ways && <small>{gainNote(r)}</small>}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {!trying && best && best.saved > 50 && <Stable r={st} best={best.line} />}
      {!trying && best && best.saved > 50 && !near.has(best.line) && (
        <p class="note strong">
          {Object.keys(s.extend).length ? '在已延的线之外，下一条最该延的' : '最该延时的'}
          {afterText(best.line)}并不经过场馆：很多人是在换乘时断掉的。
        </p>
      )}
      <Stepper label="加开空车" unit="列" value={s.specials} max={8} step={1} onChange={(n) => set({ specials: n })} />
      <p class="note">
        从{sp.station}站空车始发，{sp.lines.map(lineText).join('、')}每个方向各加这么多列。
      </p>
      {s.specials > 0 &&
        only &&
        after.value &&
        base.value &&
        same(after.value.scenario, s) &&
        worse(base.value.totals.strandedAll, after.value.totals.strandedAll) && (
          <p class="note strong">
            按现在的设定，加 {s.specials} 列反而多约{' '}
            {about(after.value.totals.strandedAll - base.value.totals.strandedAll)} 人赶不上。换个列数再试。
          </p>
        )}
    </section>
  )
}
/** 第一名稳不稳：换了假设，还照它延，会差多少 */
function Stable({ r, best }: { r: Steady | null; best: string }) {
  if (!r) return null
  if (r.n < 48)
    return (
      <p class="note">
        正在换 48 组假设，看先延{afterText(best)}稳不稳，已试 {r.n} 组。
      </p>
    )
  const others = r.first
    .filter(([l, n]) => n > 0 && l !== best)
    .sort((a, b) => b[1] - a[1])
    .map(([l]) => lineText(l))
  return (
    <p class="note">
      {r.lose < 10
        ? `把假设换 ${r.n} 组重算，先延${afterText(best)}，平均下来和最好的选择几乎没有差别。`
        : `把假设换 ${r.n} 组重算：不管哪一组都先延${afterText(best)}，平均只比当组最好的选择少送约 ${about(r.lose)} 人。${others.length ? `有些假设下，${others.slice(0, 3).join('、')}更管用。` : ''}`}
    </p>
  )
}

function Shuttle() {
  const s = scenario.value,
    v = shown.value!
  const S = model.packs.networks[s.service].stations
  const sh = v.shuttle,
    fresh = sh && same(v.scenario, s)
  useEffect(() => {
    if (!fresh) return
    const t = setTimeout(() => void unguidedNow(), 800)
    return () => clearTimeout(t)
  }, [fresh, s])
  const alone = unguided.value && same(unguided.value.of, s) ? unguided.value.riders : null
  const rush = sh
    ? Math.max(0, ...sh.runs.map((r) => sh.runs.filter((q) => q.dep >= r.dep && q.dep < r.dep + 5).length))
    : 0
  return (
    <section>
      <h2>接驳车开往哪里</h2>
      {!sh && after.value && same(after.value.scenario, s) && (
        <p class="note strong">
          {after.value.totals.strandedAll < 1
            ? '这一场没有人赶不上，不用派车。'
            : '赶不上的人太少、太散，凑不满一车。不用派车，请他们约车。'}
        </p>
      )}
      {sh && (
        <>
          <table class="areas">
            <thead>
              <tr>
                <th scope="col">开往</th>
                <th scope="col">班次</th>
                <th scope="col">单程</th>
                <th scope="col">送走</th>
              </tr>
            </thead>
            <tbody>
              {sh.stops.map((x) => (
                <tr
                  key={x.stop}
                  onPointerEnter={() => (hover.value = x.stop)}
                  onPointerLeave={() => (hover.value = -1)}
                >
                  <th scope="row">
                    {placeText(S[x.stop].n)}
                    <small>{x.first === x.last ? hm(x.first) : `${hm(x.first)} 到 ${hm(x.last)}`}</small>
                  </th>
                  <td class="n">{x.runs}</td>
                  <td class="n">{Math.round(x.driveMin)} 分</td>
                  <td class="n">{about(x.riders)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p class="note strong">{explain(sh, s.buses)}</p>
          <Skips />
          {alone != null && alone < sh.riders * 0.8 && (
            <p class="note strong">
              这个数的前提，是现场有人告诉观众哪些方向直接去坐车。没人引导、只有走出场馆就没车的人来坐，约送走{' '}
              {about(alone)} 人。
            </p>
          )}
          <p class="note">
            最忙的 5 分钟里要发 {rush}{' '}
            班车，上客区要容得下。换一组假设，最好的去处可能换成相邻的站，挑好停车的那个就行。
          </p>
          <p class="note">
            包车约 {num(s.buses * busFee(s))} 元，平均每送走一人{' '}
            {Math.round((s.buses * busFee(s)) / Math.max(1, sh.riders))} 元。
            {s.busYuan != null
              ? `每辆按你填的 ${num(s.busYuan)} 元算`
              : `按每辆 ${num(busFee(s))} 元估，这是北京经开区 2025 年一次包车的成交价，公告没写车型和座位数，也没说含不含夜间`}
            。每辆按坐 {BUS_LOAD} 人算。单价在协调会单那一页改。
          </p>
          {canQuery(config.value) ? (
            <>
              <Recheck />
              <Skirt />
            </>
          ) : (
            <p class="note">
              {driveSay(
                v.scenario,
                sh.stops.map((x) => x.stop),
              )}
              。
            </p>
          )}
          <NeedKey what="实时行车时间" />
        </>
      )}
    </section>
  )
}

/** 派几辆、最多开往几个地方 */
function Fleet() {
  const s = scenario.value
  return (
    <section>
      <h2>接驳车</h2>
      <Stepper
        label="投入车辆"
        unit="辆 49 座大巴"
        value={s.buses}
        max={MAX_BUSES}
        step={5}
        typed
        onChange={(n) => set({ buses: n })}
      />
      {s.buses > 0 && (
        <Stepper
          label="最多开往"
          unit="个地方"
          value={s.busStops}
          max={8}
          min={1}
          step={1}
          onChange={(n) => set({ busStops: n })}
        />
      )}
      {s.buses > 0 && (
        <label class="tick">
          <input
            type="checkbox"
            checked={!s.noStop}
            onChange={(e) => set({ noStop: e.currentTarget.checked ? undefined : [] })}
          />
          长安街一带不停车（停大巴要另外审批）
        </label>
      )}
    </section>
  )
}

function explain(sh: NonNullable<ReturnType<typeof shown.peek>>['shuttle'] & {}, buses: number): string {
  const on = sh.stops.reduce((a, x) => a + x.onward, 0),
    all = Math.max(1, sh.riders),
    runs = sh.runs.length,
    used = new Set(sh.runs.map((r) => r.bus)).size
  const avg = Math.round(sh.stops.reduce((a, x) => a + x.driveMin * x.runs, 0) / Math.max(1, runs)),
    each = runs / Math.max(1, used)
  const trips = `${used} 辆车共跑 ${runs} 趟，单程平均 ${avg} 分钟，每辆平均跑 ${each.toFixed(1)} 趟。${used < buses ? `填了 ${buses} 辆，另外 ${buses - used} 辆排不上班次，可以减掉，或留作机动。` : ''}`
  return on / all > 0.4
    ? `${trips}约 ${Math.round((on / all) * 100)}% 的人到站后还要换末班地铁，其余的人下车后走路、骑车或短途打车就能到家。`
    : `${trips}多数人下车后走路、骑车或短途打车就能到家。`
}

/** typed：中间的数字能直接改 */
function Stepper({
  label,
  unit,
  value,
  onChange,
  max,
  min = 0,
  step,
  typed,
}: {
  label: string
  unit: string
  value: number
  onChange: (n: number) => void
  max: number
  min?: number
  step: number
  typed?: boolean
}) {
  const go = (n: number) => onChange(Math.min(max, Math.max(min, n)))
  return (
    <div class="step">
      <span>{label}</span>
      <span class="step-c">
        <button aria-label={`${label}，减`} disabled={value <= min} onClick={() => go(value - step)}>
          −
        </button>
        {typed ? (
          <input
            type="number"
            inputMode="numeric"
            aria-label={label}
            min={min}
            max={max}
            value={value}
            onChange={(e) => {
              go(Math.round(Number(e.currentTarget.value) || 0))
              e.currentTarget.value = String(
                Math.min(max, Math.max(min, Math.round(Number(e.currentTarget.value) || 0))),
              )
            }}
          />
        ) : (
          <output>{value}</output>
        )}
        <button aria-label={`${label}，加`} disabled={value >= max} onClick={() => go(value + step)}>
          +
        </button>
      </span>
      <span class="unit">{unit}</span>
    </div>
  )
}
export { Stepper }
