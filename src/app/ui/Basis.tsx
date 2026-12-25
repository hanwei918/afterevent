/** 「依据」页：先说为什么要算这笔账，再说核对过什么、说明不了什么、误差多大，最后才是可以改的假设。
 *  字尽量少：每条一句结果、一句局限，怎么比的点开看 */
import { useState } from 'preact/hooks'
import { about, carsNow, denseNow, hm, model, num, packs, scenario, set, shown } from '../state/store.ts'
import { dateText } from '../text/text.ts'
import { short as shortOf } from '../analysis/cars.ts'
import { bareOf, DEFAULTS, typical, type Scenario } from '../state/scenario.ts'
import { lineText } from '../text/text.ts'
import { FIT, parseGates, tune, type Tuned as Fit } from '../analysis/tune.ts'
import { ask } from '../state/client.ts'
import type { View } from '../state/view.ts'
import { parseTickets } from '../analysis/tickets.ts'
import { slowExtra, SLOW_PACE } from '../state/view.ts'
import { GAPS, LAYERS, proofsOf, RULE, TUNED, type Proof } from '../analysis/proof.ts'
import { KNOBS, type Knob } from '../state/knobs.ts'
import { Apart } from './Apart.tsx'
import { Ahead } from './Ahead.tsx'
import { Connect } from './Connect.tsx'
import { Fold } from './Fold.tsx'
import { toBasis } from './NeedKey.tsx'
import { AMAP_COUNT, LINES_SAY, ORIGIN_SAY } from '../live/amap-used.ts'
import { Doubts } from './Doubts.tsx'
import { Far, WalkAsk } from './Far.tsx'
import { Others } from './Others.tsx'
import { Talk } from './Talk.tsx'

const Links = ({ xs }: { xs: [string, string][] }) => (
  <p class="bs-src">
    {xs.map(([name, url]) => (
      <a key={url} href={url} target="_blank" rel="noreferrer">
        {name}
      </a>
    ))}
  </p>
)

export function Basis() {
  return (
    <div class="bs">
      <Gist />
      <section>
        <h2>为什么要算这笔账</h2>
        <blockquote class="bs-rule">{RULE.quote}</blockquote>
        <p class="note">
          {RULE.from}。
          <a href={RULE.src[1]} target="_blank" rel="noreferrer">
            {RULE.src[0]}
          </a>
        </p>
        <p class="bs-gap">{RULE.gap}</p>
      </section>
      <Connect />
      <Talk />
      <Fold
        id="checked"
        title="核对过什么"
        say={`${ALL} 条，分 ${LAYERS.length} 层：${LAYERS.map((x) => x.title).join('、')}。还没做到的也写在里面。`}
      >
        <p>粗字是结果，灰字是它说明不了的。点开看怎么比的。</p>
        {LAYERS.map((x) => (
          <div key={x.id} class="bs-layer">
            <h3>{x.title}</h3>
            <p class="note">{x.lead}</p>
            {proofsOf(x.id).map((y) => (
              <Item key={y.id} x={y} />
            ))}
          </div>
        ))}
        <div class="bs-layer">
          <h3>还没做到的</h3>
          <dl class="src">
            {GAPS.map((x) => (
              <div key={x.name}>
                <dt>{x.name}</dt>
                <dd>{x.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Fold>
      <Tuned />
      <Ahead />
      <Doubts />
      <Apart />
      <Far />
      <Assume />
      <Others />
      <Sources />
    </div>
  )
}

const ALL = LAYERS.reduce((n, x) => n + proofsOf(x.id).length, 0)
/** 页首三行：每行一个结论，点了翻到那一节 */
function Gist() {
  const d = denseNow.value,
    gap = d?.loose != null ? d.now - d.loose : 0,
    c = carsNow.value,
    less = c ? shortOf(c) : 0,
    list: [string, string, string][] = [
      [
        'amap',
        `高德用在 ${AMAP_COUNT} 处`,
        less > 0
          ? `不照千舆定站口，这一场会少派 ${less} 辆接驳车`
          : gap >= 50
            ? `拿掉它，这一场少算约 ${about(gap)} 人`
            : LINES_SAY,
      ],
      ['checked', `核对过 ${ALL} 条`, gap >= 50 ? LINES_SAY : '每条都写明说明不了什么'],
      ['ahead', '三场预测已经写下', '还没开演，写下以后不改，过了那一晚再对'],
    ]
  return (
    <nav class="bs-gist" aria-label="这一页的三个结论">
      {list.map(([id, head, say]) => (
        <button key={id} onClick={() => toBasis(id)}>
          <b>{head}</b>
          <span>{say}</span>
        </button>
      ))}
    </nav>
  )
}

/** 一条核对：整行都能点开 */
function Item({ x }: { x: Proof }) {
  return (
    <details class="bs-item">
      <summary>
        <b>{x.short}</b>
        <span>{x.limit}</span>
      </summary>
      <p>{x.what}</p>
      <p>{x.result}</p>
      {x.src && <Links xs={x.src} />}
      {x.day && <p class="bs-day">{x.day} 核对</p>}
    </details>
  )
}

/** 千舆定标：拿来定过数的数据，不能再拿来证明自己 */
function Tuned() {
  const top = Math.max(...TUNED.rows.flatMap((x) => [x.seen, x.ours]))
  return (
    <Fold title={TUNED.title} say={TUNED.text[0]}>
      <ul class="bs-says">
        {TUNED.text.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <table class="areas bs-pair">
        <thead>
          <tr>
            <th scope="col">站口</th>
            <th scope="col">
              <span class="is-seen">千舆</span>
              <span class="is-ours">我们</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {TUNED.rows.map((x) => (
            <tr key={x.station}>
              <th scope="row">{x.station}</th>
              <td>
                {(['seen', 'ours'] as const).map((k) => (
                  <span key={k} class={`is-${k}`}>
                    <i style={{ width: `${(x[k] / top) * 100}%` }} />
                    {x[k]}%
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="note">{TUNED.note}</p>
      <TuneOwn />
    </Fold>
  )
}

/** 别的场馆照自己那场的客流定：贴上各站口占比，当场反推站口放多快 */
function TuneOwn() {
  const s = scenario.value,
    gates = model.gates(s),
    [text, setText] = useState<Record<string, string>>({}),
    [copied, setCopied] = useState(false),
    /** 在千舆里照着问的那一句 */
    ask1 = `${model.venue(s.venue).name}${s.date ? dateText(s.date) : '某一场'}散场，${hm(s.end)} 到次日 0 点，${gates.map((g) => g.station).join('、')}这几个地铁站，站口周围 200 米内各有多少到访设备？按设备去重，列出每个站的数量和占比。`,
    [say, setSay] = useState(''),
    [fit, setFit] = useState<Fit | null>(null),
    pct = (x: number) => `${Math.round(x * 100)}%`
  const go = async () => {
    const all = model.gates({ ...s, gateAs: undefined }),
      got = new Map(all.flatMap((g) => (Number(text[g.station]) > 0 ? [[g.station, Number(text[g.station])]] : []))),
      on = all.filter((g) => got.has(g.station))
    setFit(null)
    if (on.length < 2) return setSay('至少填两个站。')
    setSay('正在一遍一遍推演，要几秒钟。')
    try {
      const bare = { ...bareOf(s), gateAs: undefined },
        r = await tune(
          on.map((g) => ({ station: g.station, rate: g.gatePerMin })),
          on.map((g) => got.get(g.station)!),
          async (gateAs) => {
            const v = await ask<View>({ kind: 'solve', scenario: { ...bare, gateAs } }, 'tune')
            return on.map((g) => v.gates[all.indexOf(g)].people)
          },
        )
      setFit(r)
      if (r.before <= FIT || !r.gateAs)
        return setSay(
          r.before <= FIT
            ? '本来就对得上，差得最多的站也不到 3 个百分点，不用改。'
            : '怎么调站口都不会更像，没有改。多半是走路远近或观众去向的事。',
        )
      const left = async (x: Scenario) => (await ask<View>({ kind: 'solve', scenario: x }, 'tune')).totals.strandedAll,
        was = await left(bare),
        to = await left({ ...bare, gateAs: r.gateAs })
      set({ gateAs: r.gateAs })
      setSay(
        `已经照它算：差得最多的站，从差 ${pct(r.before)} 降到 ${pct(r.after)}；不做安排时赶不上的人，从约 ${about(was)} 变成约 ${about(to)}。`,
      )
    } catch {
      setSay('没算完，再点一次。')
    }
  }
  return (
    <details id="tune-own">
      <summary>换成自己那一场的千舆数据</summary>
      <p class="note">先把上面的人数和散场时刻改成那一场的，再到高德千舆里问下面这一句，把各站的占比或设备数填进来。</p>
      <p class="tune-ask">
        {ask1}
        <button
          class="quiet"
          onClick={() =>
            void navigator.clipboard?.writeText(ask1).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          {copied ? '已复制' : '复制这一句'}
        </button>
      </p>
      <div class="tune-in">
        {gates.map((g) => (
          <label key={g.station}>
            <span>{g.station}</span>
            <input
              inputMode="decimal"
              aria-label={`${g.station}的占比`}
              value={text[g.station] ?? ''}
              onInput={(e) => setText({ ...text, [g.station]: e.currentTarget.value })}
              // 整段贴进哪一格都行，按站名分到各格
              onPaste={(e) => {
                const { got } = parseGates(
                  e.clipboardData?.getData('text') ?? '',
                  gates.map((x) => x.station),
                )
                if (got.size < 2) return
                e.preventDefault()
                setText(Object.fromEntries([...got].map(([k, n]) => [k, String(n)])))
              }}
            />
          </label>
        ))}
      </div>
      <div class="row">
        <button class="quiet" onClick={() => void go()}>
          照它定站口
        </button>
        {s.gateAs && (
          <button
            class="quiet"
            onClick={() => {
              set({ gateAs: undefined })
              setFit(null)
              setSay('')
            }}
          >
            不用了
          </button>
        )}
      </div>
      {say && (
        <p class="note" role="status">
          {say}
        </p>
      )}
      {fit && (
        <table class="areas">
          <thead>
            <tr>
              <th scope="col">站口</th>
              <th class="n">给的</th>
              <th class="n">推演</th>
              <th class="n">每分钟放</th>
            </tr>
          </thead>
          <tbody>
            {fit.rows.map((x) => (
              <tr key={x.station}>
                <th scope="row">{x.station}</th>
                <td class="n">{pct(x.seen)}</td>
                <td class="n">{pct(x.now)}</td>
                <td class="n">{x.to === x.from ? num(x.to) : `${num(x.from)} 改成 ${num(x.to)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p class="note">占比只说得出站口之间谁快谁慢，所以放得最快的站不动。这是校准，不能再拿来验证。</p>
    </details>
  )
}

/** 可以改的假设：平时收着；改过哪几项，不展开也看得见 */
function Assume() {
  const s = scenario.value,
    mine = typical(model.venue(s.venue)),
    all = { ...DEFAULTS, ...mine },
    usual = Object.fromEntries(KNOBS.map((k) => [k.key, all[k.key as keyof typeof all]])) as Partial<Scenario>
  const list = KNOBS.filter((k) => !k.when || k.when(s, model)),
    nameOf = (k: Knob) => (typeof k.name === 'string' ? k.name : k.name(s, model)),
    say = (k: Knob, x: unknown) => k.show(x as number, s, model),
    moved = list.filter((k) => s[k.key] !== usual[k.key]),
    sold = JSON.stringify(s.tickets) !== JSON.stringify(mine.tickets),
    near = s.near !== DEFAULTS.near,
    shut = s.closed ?? [],
    changed: { name: string; now: string; back: Partial<Scenario> }[] = [
      ...moved.map((k) => ({
        name: nameOf(k),
        now: `${say(k, usual[k.key])} 改成 ${say(k, s[k.key])}`,
        back: { [k.key]: usual[k.key] } as Partial<Scenario>,
      })),
      ...(shut.length ? [{ name: '当晚进不去的站', now: shut.join('、'), back: { closed: undefined } }] : []),
      ...(sold
        ? [{ name: '观众从哪来', now: s.tickets ? '换成你填的' : '改按常住人口', back: { tickets: mine.tickets } }]
        : []),
      ...(near ? [{ name: '观众偏向住得近', now: '已勾上', back: { near: DEFAULTS.near } }] : []),
    ]
  return (
    <Fold
      title="可以改的假设"
      say={
        changed.length
          ? `已经改了 ${changed.length} 项：${changed.map((x) => x.name).join('、')}。`
          : `${list.length} 项，换成你场馆的数，结果马上重算。`
      }
    >
      <p>有公开依据的写了出处，查不到的写明是假设。换成你场馆的数，结果马上重算。</p>
      {changed.length > 0 && (
        <div class="bs-moved">
          <ul>
            {changed.map((x) => (
              <li key={x.name}>
                <b>{x.name}</b>
                <span>{x.now}</span>
                <button class="quiet" aria-label={`${x.name}，改回默认`} onClick={() => set(x.back)}>
                  改回
                </button>
              </li>
            ))}
          </ul>
          <button class="quiet" onClick={() => set(Object.assign({}, ...changed.map((x) => x.back)))}>
            {changed.length} 项全部改回默认
          </button>
        </div>
      )}
      <details class="bs-knobs">
        <summary>{list.length} 项假设，逐项改</summary>
        {list.map((k) => (
          <Slider key={k.key} k={k} s={s} name={nameOf(k)} was={moved.includes(k) ? say(k, usual[k.key]) : ''} />
        ))}
      </details>
      <details class="bs-knobs">
        <summary>走到各站多久，哪个站进不去</summary>
        <Walks />
      </details>
      <details class="bs-knobs">
        <summary>观众从哪来</summary>
        <Tickets />
      </details>
    </Fold>
  )
}

function Slider({ k, s, name, was }: { k: Knob; s: Scenario; name: string; was: string }) {
  const x = Math.max(k.min, s[k.key] as number)
  return (
    <div class={was ? 'knob is-moved' : 'knob'}>
      <label for={`knob-${k.key}`}>{name}</label>
      <output>
        {k.show(s[k.key] as number, s, model)}
        {was && <small>默认 {was}</small>}
      </output>
      <input
        id={`knob-${k.key}`}
        type="range"
        min={k.min}
        max={k.max}
        step={k.step}
        value={x}
        style={{ '--lo': k.min, '--hi': k.max, '--v': x }}
        onInput={(e) => e.currentTarget.style.setProperty('--v', e.currentTarget.value)}
        onChange={(e) => {
          const y = Number(e.currentTarget.value)
          set({ [k.key]: k.none && y === k.min ? 0 : y } as Partial<Scenario>)
        }}
      />
      {k.more || k.src ? (
        <details>
          <summary>{k.why}</summary>
          {k.more && <p>{k.more}</p>}
          {k.src && <Links xs={k.src} />}
        </details>
      ) : (
        <p class="knob-why">{k.why}</p>
      )}
    </div>
  )
}

/** 数据从哪来、怎么算的：要查证的人点开看 */
function Sources() {
  const s = scenario.value,
    net = packs.value!.networks[s.service],
    slow = slowExtra(model, s).map((x) => Math.round(x))
  return (
    <Fold title="数据从哪来，怎么算的" say="时刻表逐班逐站；人口、酒店、道路都用公开数据。">
      <details class="bs-knobs">
        <summary>数据从哪来</summary>
        <dl class="src">
          <div>
            <dt>地铁时刻</dt>
            <dd>
              {net.lines.length} 条线、{net.stations.length} 个站、{num(net.trips.length)} 趟夜间列车，逐班逐站。
              {net.meta.source}。
            </dd>
          </div>
          <div>
            <dt>车站、线路和道路</dt>
            <dd>
              车站位置、线路走向、道路和水系：
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                © OpenStreetMap 贡献者
              </a>
              ，按 ODbL 1.0 使用。
            </dd>
          </div>
          <div>
            <dt>常住人口</dt>
            <dd>Kontur Population（CC BY 4.0），按第七次人口普查的分区数校正，再按最近的地铁站归到片区。</dd>
          </div>
          <div>
            <dt>酒店</dt>
            <dd>
              © OpenStreetMap contributors，Overture Maps Foundation；各区总量按 2023
              年住宿接待人次校正。外地观众照这个分布回酒店。
            </dd>
          </div>
          <div>
            <dt>高德千舆</dt>
            <dd>
              鸟巢、工体各一场活动的到访设备常住地占比。按设备统计，不等于观众人数。占比存在网页里，只在本届大赛作品内展示。
            </dd>
          </div>
          <div>
            <dt>高德开放平台</dt>
            <dd>
              底图、行车时间、步行路程、上客点、末班核对和夜班公交，都是打开网页时实时查询，不留存。没接高德时，看到的是用
              OpenStreetMap、Overture Maps 公开数据画的点云示意图，不是正式地图，不能拿来导航。
            </dd>
          </div>
          <div>
            <dt>代码和字体</dt>
            <dd>
              网页用到 Preact 和 qrcode-generator（MIT）。字体由 IBM Plex 和 Overpass 裁出用到的字，改名 AE Sans、AE
              Num（SIL OFL 1.1）。许可全文见随附的 NOTICE.md。
            </dd>
          </div>
        </dl>
      </details>
      <details class="bs-knobs">
        <summary>每条线的时刻表版本</summary>
        <table class="areas">
          <tbody>
            {net.lines.map((l) => (
              <tr key={l.n}>
                <th scope="row">
                  <i class="dot-line" style={{ background: l.c }} />
                  {lineText(l.n)}
                </th>
                <td>{l.edition ?? ''}</td>
                <td class="n">{l.asOf ?? '未注明'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details class="bs-knobs">
        <summary>怎么算的</summary>
        <ol class="how">
          <li>从场馆周边每个站、每一分钟出发，逐班接驳，得到每个片区最晚几点还能到。</li>
          <li>
            让观众按离场曲线走出场馆，走到车站，排队进站，一趟一趟上车。车满了就等下一趟；下一趟不存在，就是赶不上。
          </li>
          <li>改动任何对策，都把整场重新走一遍。接驳车载走的人会从地铁队伍里去掉，后面的人也因此受益。</li>
        </ol>
        <p class="note">
          每个片区的「车次极限」只由时刻表、走路速度和最后几公里决定，跟人数、排队无关。
          {slow[1] >= 0.5 &&
            `走得慢的，每分钟 ${SLOW_PACE} 米，要再早 ${slow[0] === slow[1] ? slow[0] : `${slow[0]} 到 ${slow[1]}`} 分钟。`}
        </p>
        <p class="note">
          地图上的灯、看台上的座位、路上的点，都是一个点代表几个人，总数和每个片区的人数照推演结果取整。灯落在车站周围哪一格、路上的点坐哪趟车，是按最快的坐法画的示意，不能拿来认某一户、某一个人。
        </p>
        <p class="note">接驳车送走多少人，前提是现场告诉了大家该去哪个上客点，到站后要换地铁的人也上得去车。</p>
      </details>
    </Fold>
  )
}

/** 走到各站多远：默认按直线估，有 Key 时换成高德步行规划的路程 */
function Walks() {
  const s = scenario.value,
    v = model.venue(s.venue),
    live = s.walks
  const toggle = (n: string) => {
    const c = s.closed ?? [],
      x = c.includes(n) ? c.filter((y) => y !== n) : [...c, n]
    set({ closed: x.length ? x : undefined })
  }
  return (
    <>
      <p>
        {live ? '没公布路程的站，用的是高德步行规划量得的路程。' : '没有公布路程的站，按直线距离的 1.3 倍估。'}每分钟按{' '}
        {s.pace} 米算。要是当晚哪个站进不去，就把它勾掉。
      </p>
      <table class="areas">
        <tbody>
          {v.access.map((x) => {
            const m = live?.[x.station] ?? x.meters,
              off = !!s.closed?.includes(x.station)
            return (
              <tr key={x.station} class={off ? 'off' : ''}>
                <th scope="row">
                  <label class="tick">
                    <input
                      type="checkbox"
                      checked={!off}
                      disabled={!off && (s.closed?.length ?? 0) >= v.access.length - 1}
                      onChange={() => toggle(x.station)}
                    />
                    {x.station}
                  </label>
                </th>
                <td class="n">
                  {num(m)} 米
                  {live && Math.abs(m - x.meters) > 20 ? (
                    <small>原先估 {num(x.meters)} 米</small>
                  ) : !live && x.measured ? (
                    <small>公布的路程</small>
                  ) : null}
                </td>
                <td class="n">{off ? '进不去' : `${Math.round(m / s.pace)} 分钟`}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <WalkAsk />
      {!!s.closed?.length && (
        <p class="note">
          这里只是假设那个站当晚进不去，不是建议封站。人数偶尔会变少，是因为挤在近处的人分到了别的站；路上拥挤没有算。
        </p>
      )}
      {s.venue === 'gongti' && <p class="note">工人体育场站散场时只开两个口，按每小时放 6,300 人算，是假设。</p>}
    </>
  )
}

/** 主办方有售票数据时，换掉「按人口推」 */
function Tickets() {
  const s = scenario.value,
    zones = packs.value!.district
  const [text, setText] = useState('')
  const [bad, setBad] = useState('')
  if (!zones) return null
  const all = [...new Set(Object.values(zones))]
  const apply = () => {
    const { tickets, miss, say = '' } = parseTickets(text, all)
    const odd = say + (miss.length ? `没认出：${miss.slice(0, 5).join('、')}。没有地铁站的区不用填。` : '')
    // 一个区也没认出来，就留着原来的分布
    if (tickets) set({ tickets })
    setBad(tickets ? odd : `${odd || '还没有填。'}分布没有改。`)
  }
  const seen = model.venue(s.venue).origin,
    asSeen = seen && JSON.stringify(s.tickets) === JSON.stringify(seen.districts)
  const on = !asSeen && s.tickets && Object.keys(s.tickets).length > 0
  const list = Object.entries(s.tickets ?? {}).sort((a, b) => b[1] - a[1])
  return (
    <>
      <p>
        {asSeen
          ? `本地观众按${seen.label}的常住地分布推：${list
              .slice(0, 5)
              .map(([d, x]) => `${d} ${Math.round(x * 100)}%`)
              .join('，')}。区内按人口摊到站，外地观众按酒店分布推。`
          : on
            ? `正在用你填的分布：${list.map(([d, x]) => `${d} ${Math.round(x * 100)}%`).join('，')}。`
            : '默认按各站 3 公里内的常住人口推，外地观众按酒店分布推。这是最粗的一条假设。有售票地址或会员数据，就贴在这里。'}
      </p>
      {asSeen && (
        <p class="note">
          来源：{seen.source}。{seen.scope}。常住地不等于当晚去的地方，300 米内也包括路人和居民。
          {s.venue === 'birdnest' && ORIGIN_SAY}
        </p>
      )}
      {seen && (
        <div class="seg" role="group" aria-label="观众分布来源">
          <button aria-pressed={!!asSeen} onClick={() => set({ tickets: seen.districts, visitorShare: seen.visitors })}>
            千舆客流画像
          </button>
          <button aria-pressed={!asSeen && !on} onClick={() => set({ tickets: undefined })}>
            按常住人口
          </button>
        </div>
      )}
      <details>
        <summary>贴上售票分布</summary>
        <textarea
          class="tickets"
          rows={6}
          aria-label="售票分布，每行一个区"
          placeholder={'朝阳区 38%\n海淀区 22%\n昌平区 12%\n也可以写张数：通州区 4200'}
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
        />
        <div class="row">
          <button class="quiet" onClick={apply}>
            用这个分布
          </button>
          {on && (
            <button
              class="quiet"
              onClick={() => {
                setText('')
                set({ tickets: seen?.districts })
              }}
            >
              不用了
            </button>
          )}
        </div>
        {bad && <p class="note">{bad}</p>}
        <p class="note">写百分比或张数都行，张数带逗号也行。写百分比时，没写到的区分剩下的份额。区内按人口摊到站。</p>
      </details>
      <label class="tick">
        <input type="checkbox" checked={s.near > 0} onChange={(e) => set({ near: e.currentTarget.checked ? 15 : 0 })} />
        观众偏向住得近（每远 15 公里，来的人少三分之二）
      </label>
    </>
  )
}
