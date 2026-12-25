import { useEffect, useState } from 'preact/hooks'
import {
  about,
  askCars,
  base,
  carsNow,
  denseNow,
  hm,
  model,
  num,
  packs,
  scenario,
  set,
  shown,
  hasLevers,
} from '../state/store.ts'
import { lineText } from '../text/text.ts'
import { moreAll, moreAt, moreSay } from '../live/earlier.ts'
import { CARS_FIRST, CARS_SWAY, LESS_SWAY, short } from '../analysis/cars.ts'
import { lastOf } from '../analysis/last.ts'
import {
  alerts,
  extended,
  amapRest,
  askedSay,
  check,
  checked,
  checking,
  checkOne,
  checkTop,
  config,
  exits,
  link,
  redo,
  replanned,
  retryMap,
  routes,
  setConfig,
  stateOf,
  used,
  type Check,
} from '../live/live.ts'
import { asks, type Ask, type Kind } from '../live/amap.ts'
import { amapState } from '../map/amap.ts'
import { setTraffic, trafficOn } from '../state/traffic.ts'
import {
  canQuery,
  clearConfig,
  givenConfig,
  goodBase,
  llmMissing,
  loadConfig,
  savedConfig,
  type AppConfig,
} from '../../amap/config.ts'
import { needsReload } from '../../amap/jsapi.ts'
import { heldPass } from '../../amap/pass.ts'
import { shortLine, tally, verdictOf } from '../../amap/verify.ts'
import { WALKS } from '../live/walks.ts'
import { AMAP_COUNT, AMAP_GROUPS, AMAP_USED, type AmapUse } from '../live/amap-used.ts'
import { CHAIN } from '../live/chain.ts'
import { Recheck } from './Recheck.tsx'

const FIELDS: { key: 'webKey' | 'jsKey' | 'jsCode'; name: string; use: string }[] = [
  { key: 'jsKey', name: '「Web 端(JS API)」Key', use: '高德底图、路况，以及上面各项查询' },
  { key: 'jsCode', name: '安全密钥', use: '和上面的 Key 是一对' },
  { key: 'webKey', name: '「Web 服务」Key，可不填', use: '只想查数据、不要高德底图时填这个' },
]

/** 「依据」页的高德一节：先说用在哪、查出了什么，再是这一页现查的，填 Key 放最后 */
export function Connect() {
  const can = canQuery(config.value)
  return (
    <section id="amap">
      <h2>高德用在哪，查出了什么</h2>
      <p>
        高德用在 {AMAP_COUNT} 处，{AMAP_GROUPS[0].ids.length} 处接上就现查，{AMAP_GROUPS[1].ids.length} 处是 12 月 24
        日查过一次、拿来定标和核对的。下面的结论都是实测的。
        {can
          ? '每条后面写着这一页刚才又查了几次。现查的只留在这一页的内存里，关掉就没了。'
          : '这一页还没接高德。填上 Key，另外几处就会按此刻的路况和你选的日期现查。'}
      </p>
      {can && <Recheck />}
      <WrongCars />
      <Chain />
      <Without />
      <Log />
      <Uses />
      {can && amapState.value.on === 'on' && (
        <label class="tick">
          <input type="checkbox" checked={trafficOn.value} onChange={(e) => setTraffic(e.currentTarget.checked)} />
          在地图上显示此刻路况
        </label>
      )}
      <Checks />
      <Keys />
    </section>
  )
}

/** 不照千舆定站口，会派错几辆车：同样的目标，两边各要几辆，少派的那几辆会落下多少人 */
function WrongCars() {
  const c = carsNow.value,
    s = scenario.value
  useEffect(askCars, [s])
  if (!c) return null
  const when = c.early ? `提前 ${c.early} 分钟散场，` : '照原定时刻散场，',
    rows = [
      {
        name: '不照千舆',
        buses: c.buses ? `派 ${c.buses} 辆就够` : '不用派车',
        left: `算出来剩约 ${about(c.told)} 人`,
      },
      {
        name: '照千舆',
        buses: c.need ? `要派 ${c.need.buses} 辆` : '派 60 辆也不够',
        left: c.need ? `剩约 ${about(c.need.left)} 人` : '',
      },
    ]
  return (
    <div class="wc" id="cars">
      <h3>
        不照高德千舆，会少派{c.need ? '' : '至少'} {short(c)} 辆接驳车
      </h3>
      <p>
        和首屏那套不是一个目标，这里只比站口算得对不对：{when}想把赶不上的压到 {about(c.target)} 人以内，要几辆车？
      </p>
      <dl>
        {rows.map((x, i) => (
          <div key={x.name} class={i ? '' : 'is-off'}>
            <dt>{x.name}</dt>
            <dd>
              <b>{x.buses}</b>
              {x.left}
            </dd>
          </div>
        ))}
      </dl>
      <p>
        当晚真只{c.buses ? `派 ${c.buses} 辆` : '照这样做'}，会剩约 {about(c.real)}{' '}
        人。千舆那晚的人数说明奥体中心站进得慢，不照它就只能当成一般车站。这是按默认假设算的
        {c === CARS_FIRST && `；换 ${CARS_SWAY.n} 组假设，会少派车的有 ${CARS_SWAY.less} 组，其余多半不变`}。
      </p>
    </div>
  )
}

/** 千舆的数怎么走到车队手里：四步，写明用什么、哪天 */
const Chain = () => (
  <div class="chain">
    <h3>千舆数到的人，怎么变成多派的车</h3>
    <ol>
      {CHAIN.map((x) => (
        <li key={x.tool}>
          <b>
            {x.who}
            <i>{x.tool}</i>
          </b>
          <span>{x.say}。</span>
          <small>{x.day}</small>
        </li>
      ))}
    </ol>
  </div>
)

/** 拿掉高德，这一场的人数会变成多少：同一把尺两条，差的那一截就是高德给的 */
function Without() {
  const d = denseNow.value,
    v = shown.value,
    more = v && moreAll(v)
  if (d?.loose == null || Math.abs(d.now - d.loose) < 50) return null
  // 已经按高德的路况重排过：比的是同一晚，看不看高德排车，各剩多少人
  const re = replanned.value
  if (re) {
    const now = v?.totals.strandedAll
    if (re.was == null || now == null || re.was - now < 50) return null
    return (
      <div class="wo">
        <h3>不看高德排车，当晚会多落下约 {about(re.was - now)} 人</h3>
        <dl>
          <div>
            <dt>看高德排车</dt>
            <dd style={{ '--at': now / re.was }}>
              当晚剩 <b>约 {about(now)} 人</b>
            </dd>
          </div>
          <div class="is-off">
            <dt>不看高德</dt>
            <dd style={{ '--at': 1 }}>
              当晚剩 <b>约 {about(re.was)} 人</b>
            </dd>
          </div>
        </dl>
        <p>
          两条都按高德 {hm(re.at)} 的路况、同样 {v!.scenario.buses} 辆车算，只差去哪几站、几点发车。
        </p>
      </div>
    )
  }
  /** 量法表是按默认那一场算的，别的场次不拿它比 */
  const s = v?.scenario,
    walk =
      !!s &&
      s.venue === 'birdnest' &&
      s.service === 'weekend' &&
      s.attendance === 60000 &&
      s.end === 22 * 60 &&
      !hasLevers(s) &&
      about(d.now) === about(WALKS.rows[0].people),
    top = Math.max(d.now, d.loose, walk ? WALKS.again : 0),
    gap = d.now - d.loose
  return (
    <details class="bs-knobs wo">
      <summary>
        {hasLevers(v?.scenario ?? scenario.value) && Math.abs(gap) >= 10
          ? `照现在这套安排做完以后，拿掉高德会${gap > 0 ? '少算' : '多算'}约 ${about(Math.abs(gap))} 人`
          : gap > 0
            ? `换成人数：眼前这一场，拿掉高德会漏掉约 ${about(gap)} 人`
            : '拿掉高德，眼前这一场会算成多少'}
      </summary>
      <dl>
        <div>
          <dt>用上高德</dt>
          <dd style={{ '--at': d.now / top }}>
            算得出 <b>约 {about(d.now)} 人</b>赶不上
          </dd>
        </div>
        <div class="is-off">
          <dt>拿掉高德</dt>
          <dd style={{ '--at': d.loose / top }}>
            {gap > 0 ? '只算得出 ' : '会算成 '}
            <b>约 {about(d.loose)} 人</b>
          </dd>
        </div>
        {walk && (
          <div>
            <dt>走路也用高德量</dt>
            <dd style={{ '--at': WALKS.again / top }}>
              <b>约 {about(WALKS.again)} 人</b>
            </dd>
          </div>
        )}
      </dl>
      <p>
        {gap > 0
          ? `会少算约 ${about(gap)} 人，约 ${Math.ceil(gap / 50)} 辆大巴。站口放人的快慢是照高德千舆那晚的客流定的，不照它就只能当成一般车站。${carsNow.value === CARS_FIRST ? `这是默认假设；换 ${LESS_SWAY.n} 组假设，${LESS_SWAY.less} 组会少算，最多少算约 ${about(LESS_SWAY.most)} 人，其余差不多。` : ''}`
          : `会多算约 ${about(-gap)} 人。站口放人的快慢是照高德千舆那晚的客流定的。`}
        {more != null && more >= 10 && `末班也不请高德核，还会再漏掉约 ${about(more)} 人。`}
      </p>
      {walk && (
        <p>
          {`走到站口的路也换成高德量的，再照千舆把站口定一遍，和千舆那晚一样合得上，人数却是约 ${about(WALKS.again)}。早 10 分钟散、压到 1,200 人以内，标题的算法派 ${WALKS.cars[0]} 辆就够，这一种要 ${WALKS.cars[1]} 辆。哪个更准，要等当晚的进站数；怕出事，就按多的备车。`}
        </p>
      )}
    </details>
  )
}

const ASKED: Record<Kind, string> = {
  drive: '驾车路径规划',
  walk: '步行路径规划',
  transit: '公交路径规划',
  around: '周边搜索',
  search: '关键字搜索',
  geocode: '地理编码',
  mcp: '官方 MCP',
  still: '静态地图',
}
/** 这一页问过高德的每一次，新的在上面。能对着表看：是不是现查的 */
function Log() {
  const all = asks.value
  if (!all.length) return null
  const ok = all.filter((x) => x.what === 'ok').length,
    row = (x: Ask) => (
      <tr key={x.id} class={x.what === 'bad' ? 'is-bad' : undefined}>
        <td>{x.at}</td>
        <td>{ASKED[x.kind]}</td>
        <td>{x.ms} 毫秒</td>
        <td>{x.what === 'ok' ? '查成' : x.what === 'none' ? '高德没给' : '没查成'}</td>
      </tr>
    )
  return (
    <div class="log">
      <h3>
        这一页刚才问了高德 {all.length} 次，{ok === all.length ? '都查成了' : `查成 ${ok} 次`}
      </h3>
      <table>
        <tbody>{all.slice(0, 5).map(row)}</tbody>
      </table>
      {all.length > 5 && (
        <details>
          <summary>前面的 {all.length - 5} 次</summary>
          <table>
            <tbody>{all.slice(5).map(row)}</tbody>
          </table>
        </details>
      )}
      <p class="note">北京时间。只记查了哪一项、用了多久，不留高德返回的内容，关掉就没了。</p>
    </div>
  )
}

/** 每种能力一条：干什么，查出了什么，这一页查了几次、成没成 */
function Uses() {
  const can = canQuery(config.value),
    st = amapState.value,
    u = used.value
  /** 四种状态：没查，查成，查了没给，没查成 */
  const now = (x: AmapUse): { is: 'idle' | 'ok' | 'none' | 'bad'; say: string } | null => {
    if (x.id === 'map')
      return st.on === 'on'
        ? { is: 'ok', say: '正在用' }
        : st.on === 'loading'
          ? { is: 'idle', say: '正在加载' }
          : st.on === 'error'
            ? { is: 'bad', say: `没加载成：${st.why}。先用自带的线网图` }
            : can
              ? { is: 'idle', say: '没填 JS API 的 Key，用自带的线网图' }
              : null
    if (!can || !x.kind) return null
    const t = u[x.kind],
      is = stateOf(t)
    // 浏览器不许网页直接连官方 MCP，这一页没用过就不写「还没查」
    if (x.id === 'mcp' && !t) return null
    // 没填「Web 服务」Key 取不了静态图：同一条路画在大地图上，画出来了才算
    if (x.id === 'still' && !t && !amapRest()?.canStill)
      return st.on === 'on' && routes.value.size
        ? { is: 'ok', say: `${routes.value.size} 条接驳路线画在大地图上，协调会单里点一下就飞过去。没取静态图` }
        : { is: 'idle', say: '派了接驳车，路线就画在大地图上' }
    if (!t) return { is, say: `还没查${x.when ? `，${x.when}` : ''}` }
    const ok = t.n - t.none - t.bad,
      part = [ok && `查成 ${ok} 次`, t.none && `${t.none} 次高德没给`, t.bad && `${t.bad} 次没查成`].filter(Boolean)
    return { is, say: `${part.join('，')}，最近一次 ${hm(t.at)}` }
  }
  return (
    <>
      <Pair />
      {[...AMAP_GROUPS, { name: '我们自己的，和官方 MCP 配着用', ids: ['own'] }].map((g) => (
        <section key={g.name} class="caps-of">
          <h3>
            {g.name}
            <i>{g.ids.length > 1 ? `${g.ids.length} 处` : ''}</i>
          </h3>
          <ul class="caps">
            {g.ids
              .map((id) => AMAP_USED.find((x) => x.id === id)!)
              .map((x) => {
                const n = now(x)
                return (
                  <li
                    key={x.id}
                    class={x.helper ? 'is-help' : x.local || n?.is === 'ok' ? 'is-on' : n?.is === 'bad' ? 'is-bad' : ''}
                  >
                    <details>
                      <summary>
                        <b>{x.name}</b>
                        <span>{x.use}</span>
                      </summary>
                      <span>
                        {x.found}
                        {x.doc && (
                          <a href={x.doc[1]} target="_blank" rel="noreferrer">
                            {x.doc[0]}
                          </a>
                        )}
                      </span>
                      <span class="caps-not">去掉它，{x.without}。</span>
                    </details>
                    {n && <small>这一页：{n.say}。</small>}
                  </li>
                )
              })}
          </ul>
        </section>
      ))}
    </>
  )
}

/** 同一句话，只装高德官方 MCP 和两套一起装，答得有什么不一样。左边是 12 月 24 日凌晨实测的结论，右边当场算 */
function Pair() {
  const v = shown.value
  if (!v) return null
  const d = model.packs.networks[v.scenario.service].stations.findIndex((x) => x.n === '天通苑'),
    own = d < 0 ? null : lastOf(model, v, d),
    at = own?.at ?? -1,
    got = checked.value.get(d),
    pairs = got && !got.error && got.told == null ? exits(got) : null,
    amap = pairs?.amap ?? null,
    /** 核对表里比的是和高德同一个走法，和我们最晚的那一条可能不是一条，要说清 */
    mineAt = pairs && pairs.ours >= 0 ? pairs.ours : null,
    early = amap != null && at >= 0 && amap < at,
    live = canQuery(config.value)
  // 接了高德，这一处也现查一遍：卡片上写的和问答里答的是同一个时刻
  useEffect(() => {
    if (live && d >= 0 && at >= 0 && !checked.peek().has(d)) void check(d)
  }, [live, d, at])
  return (
    <div class="pair">
      <p>同一句话：散场以后去天通苑，怎么走？</p>
      <div>
        <b>只装高德官方 MCP</b>
        <p>凌晨 1:29 问，它给了坐地铁的方案。没有出发时刻可填，不返回末班，也没有停运提示。</p>
      </div>
      <div class="is-ours">
        <b>加上我们的 MCP</b>
        <p>
          {at < 0
            ? '眼前这一场，散场时已经没有地铁。'
            : early
              ? `眼前这一场，最晚 ${hm(amap)} 走出场馆。${mineAt != null && mineAt !== at ? `和高德从同一站进，我们算 ${hm(mineAt)}；换近处别的走法最晚 ${hm(at)}，高德没有给这条，不敢照写。` : `按时刻表是 ${hm(at)}，`}高德给的更早，照早的写。`
              : `眼前这一场，${live ? '' : '按时刻表'}最晚 ${hm(at)} 走出场馆${live ? '' : '，接上高德再核一遍'}。`}
          末班过了，再请高德查夜班公交和打车费。
        </p>
      </div>
      <p class="note">官方工具管地点、路线和路况，我们补上它没有的那一格：末班。</p>
    </div>
  )
}

/** 填 Key，和填完以后通没通 */
function Keys() {
  const c = config.value,
    given = givenConfig()
  const [draft, setDraft] = useState<AppConfig>(savedConfig)
  const [said, setSaid] = useState<'ok' | 'lost' | 'url' | null>(null)
  const st = amapState.value,
    l = link.value,
    stale = needsReload(c),
    lack = llmMissing(c),
    pass = heldPass()
  const save = (e: Event) => {
    e.preventDefault()
    if (draft.llm?.baseUrl && !goodBase(draft.llm.baseUrl)) return setSaid('url')
    const old = c.jsKey,
      kept = setConfig(draft)
    setSaid(kept ? 'ok' : 'lost')
    // 同一把 Key 刚才没加载成功：再试一次
    if (st.on === 'error' && config.peek().jsKey === old && !needsReload(config.peek())) retryMap()
    if (l.on === 'bad') redo()
  }
  const drop = () => {
    clearConfig()
    setDraft({})
    setSaid(null)
    config.value = loadConfig()
  }
  const has = (v: unknown) =>
    !v
      ? ''
      : v === pass?.jsKey || v === pass?.jsCode || Object.values(pass?.llm ?? {}).includes(v as string)
        ? '已由链接带来'
        : '打开网页的人已经填好'
  const mapBad = st.on === 'error' && !stale
  return (
    <>
      <h3>接入高德</h3>
      {pass && <p>你打开的是专用链接，它带着一把只许本站用的高德 Key，已从地址栏抹掉，关掉标签页就没了。</p>}
      {pass?.llm && c.llm?.key === pass.llm.key && (
        <p>
          链接里还带着大模型（通义千问）。提问由它听懂、挑工具，数字仍由推演引擎算；答话里的数会和推演结果逐个比对。你问的话、推演结果和问答里查到的高德结果会发给阿里云百炼。连不上或免费额度用完时，自动改由内置问答回答。
        </p>
      )}
      {l.on !== 'off' && !stale && (
        <p class="keys-say" role="status">
          {l.on === 'trying'
            ? '正在试着连高德……'
            : l.on === 'ok'
              ? `已接通。${mapBad ? `查数据没问题，只是底图没加载成：${st.why}。` : ''}`
              : `没接通：${l.why}。${l.fix ? `${l.fix}。` : ''}推演照常能用，数字不变。`}
          {l.on === 'bad' && (
            <button type="button" class="quiet" onClick={redo}>
              再查一次
            </button>
          )}
        </p>
      )}
      <details>
        <summary>填写或更换 Key</summary>
        <form class="keys" onSubmit={save}>
          <p class="note">
            不填也能推演。Key 只存在这个浏览器里。还没有的话，先到
            <a href="https://console.amap.com/dev/key/app" target="_blank" rel="noreferrer">
              高德开放平台
            </a>
            申请。
          </p>
          {FIELDS.map((f) => (
            <label key={f.key}>
              <span>
                {f.name}
                <small>{f.use}</small>
              </span>
              <input
                type="password"
                autocomplete="off"
                value={draft[f.key] ?? ''}
                placeholder={has(
                  given[f.key] ?? (f.key === 'jsCode' ? given.serviceHost : f.key === 'webKey' ? given.api : ''),
                )}
                onInput={(e) => setDraft({ ...draft, [f.key]: e.currentTarget.value.trim() })}
              />
            </label>
          ))}
          <p class="note">
            想让问答用大模型来理解，再填下面三项。任何兼容 OpenAI
            格式的接口都行；不填就用内置的指令理解。填了以后，你问的话、推演结果和问答里查到的高德结果，会发给这个接口。
          </p>
          {(['baseUrl', 'key', 'model'] as const).map((k) => (
            <label key={k}>
              <span>{{ baseUrl: '大模型接口地址', key: '大模型 Key', model: '模型名' }[k]}</span>
              <input
                {...({ type: k === 'key' ? 'password' : 'text' } as {})}
                autocomplete="off"
                value={draft.llm?.[k] ?? ''}
                placeholder={has(given.llm?.[k])}
                onInput={(e) => setDraft({ ...draft, llm: { ...draft.llm, [k]: e.currentTarget.value.trim() } })}
              />
            </label>
          ))}
          <div>
            <button class="primary">保存</button>
            {(c.webKey || Object.keys(savedConfig()).length > 0) && (
              <button type="button" class="quiet" onClick={drop}>
                从这个浏览器删掉
              </button>
            )}
          </div>
        </form>
      </details>
      {said === 'url' ? (
        <p class="keys-say">没有保存：大模型接口地址要以 https:// 开头，本机的用 http://。</p>
      ) : said === 'lost' ? (
        <p class="keys-say">这个浏览器存不了 Key，关掉网页就没了。</p>
      ) : stale ? (
        <p class="keys-say">
          已保存，刷新后生效
          <button class="quiet" onClick={() => location.reload()}>
            刷新
          </button>
        </p>
      ) : (
        said === 'ok' && !canQuery(c) && <p class="keys-say">已保存。</p>
      )}
      {lack.length > 0 && <p class="keys-say">大模型还没启用，缺{lack.join('、')}。问答先用内置的指令理解。</p>}
    </>
  )
}

/** 逐个片区把我们算的和高德的放在一起 */
function Checks() {
  const c = config.value,
    b = base.value,
    busy = checking.value
  if (!canQuery(c) || !b) return null
  const S = packs.value!.networks[scenario.value.service].stations,
    list = [...checked.value.values()],
    good = list.filter((x) => !x.error)
  const t = tally(good),
    bad = list.length - good.length,
    name = (x: Check) => S[x.station].n
  /** 高德减我们，几分钟；没法比的不在里面 */
  const off = good.flatMap((x) => {
      const e = exits(x)
      return e.amap != null && e.ours >= 0 ? [e.amap - e.ours] : []
    }),
    most = Math.max(0, ...off.map((x) => -x)),
    count = (f: (x: number) => boolean) => off.filter(f).length,
    early = good.filter((x) => verdictOf(x) === 'earlier'),
    only = good.filter((x) => x.ours < 0 && verdictOf(x) === 'later'),
    told = good.some((x) => x.told != null),
    v0 = shown.value,
    more = v0 && moreAll(v0)
  const parts = [
    most && `${count((x) => x < 0)} 个高德更早，最多早 ${most} 分钟`,
    count((x) => x > 0) && `${count((x) => x > 0)} 个高德更晚`,
    count((x) => x === 0) && `${count((x) => x === 0)} 个一分钟不差`,
    t.same && `相差不超过 5 分钟的有 ${t.same} 个`,
  ].filter(Boolean)
  return (
    <div class="checks" id="amap-checks">
      <h3>末班核对</h3>
      <button class="quiet" disabled={busy != null} onClick={() => void checkTop(10)}>
        {busy === 'batch'
          ? `正在核对，已查 ${list.length} 个`
          : list.length >= 10 && !bad
            ? `查了 10 个，${t.compared} 个能对照`
            : list.length
              ? `已查 ${list.length} 个，接着查满 10 个`
              : '核对受影响最大的 10 个片区'}
      </button>
      {list.length > 0 && (
        <>
          <table class="areas">
            <thead>
              <tr>
                <th scope="col">片区</th>
                <th scope="col">我们</th>
                <th scope="col">高德</th>
                <th scope="col">高德早晚</th>
              </tr>
            </thead>
            <tbody>
              {list.map((x) => {
                const e = exits(x),
                  v = verdictOf(x),
                  d = e.amap != null && e.ours >= 0 ? e.amap - e.ours : null
                return (
                  <tr key={x.station} class={v === 'earlier' ? 'is-earlier' : ''}>
                    <th scope="row">
                      {name(x)}
                      <small>
                        {x.error ??
                          (x.via
                            ? `从${x.via}进站`
                            : x.amap != null
                              ? '两边走的站不同'
                              : (x.note ?? '高德没给全程坐轨道的走法'))}
                      </small>
                    </th>
                    <td class="n">
                      {x.error ? '' : e.ours < 0 ? '已没车' : hm(e.ours)}
                      {e.told != null && <small>按公告 {hm(e.told)}</small>}
                    </td>
                    <td class="n">{x.error ? '没查成' : e.amap == null ? '无' : hm(e.amap)}</td>
                    <td class="n">
                      {d == null ? '' : d === 0 ? '一样' : `${d < 0 ? '早' : '晚'} ${Math.abs(d)} 分`}
                      {v0 && moreAt(v0, x.station) >= 10 && <small>再多约 {about(moreAt(v0, x.station))} 人</small>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p class="note">
            {t.compared > 0 && `能对照的 ${t.compared} 个片区里，${parts.join('，')}。`}
            {t.none > 0 && `${t.none} 个没法对照。`}
            {bad > 0 && `${bad} 个没查成。`}
            {askedSay(Math.max(...list.map((x) => x.at)))}。
          </p>
          {most > 0 && (
            <p class="note strong">
              高德更早的，片区卡和「谁赶不上」里的时刻照它写。
              {more != null &&
                `${moreSay(more)}${more >= 10 ? `，${more < 0.01 * v0!.totals.strandedAll ? '不到总数的 1%，标题不用改' : '标题的人数里没有加'}` : ''}。`}
              {early.length > 0 && `${early.map(name).join('、')}早了 5 分钟以上，执行前请向车站核实。`}
            </p>
          )}
          {only.length > 0 && (
            <p class="note strong">{only.map(name).join('、')}：我们算已经没车，高德还给得出走法，请一并向车站核实。</p>
          )}
          {told && (
            <p class="note">
              {extended.value
                ? `高德也收到了延时公告：「${extended.value.text}」。它的末班那一格仍写平常的，所以两边按平常的时刻比。`
                : '高德给的仍是平常的末班，没算公告的延时，所以按平常的时刻比。'}
            </p>
          )}
          <p class="note">
            表里是一直坐地铁到这一站，最晚几点走出场馆。差几分钟，多半是两边留的换乘时间不一样：我们按每一班车实际到站的时刻接换乘，高德这边是用它给的各站末班，减去它估的坐车和换乘时间。
          </p>
          <Raw list={good} />
          <Alerts />
        </>
      )}
    </div>
  )
}
/** 高德返回的那几格，照原样列出来，只在内存里，关掉就没了 */
function Raw({ list }: { list: Check[] }) {
  const at = packs.value!.networks[scenario.value.service].stations,
    got = list.filter((x) => x.plan?.legs.length)
  if (!got.length) return null
  return (
    <details class="raw">
      <summary>看高德返回的原文</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">线路 name</th>
            <th scope="col">从哪站到哪站</th>
            <th scope="col">末班 station_end_time</th>
          </tr>
        </thead>
        {got.map((x) => (
          <tbody key={x.station}>
            {got.length > 1 && (
              <tr>
                <th scope="rowgroup" colSpan={3}>
                  去{at[x.station].n}
                </th>
              </tr>
            )}
            {x.plan!.legs.map((l, i) => (
              <tr key={i}>
                <td>{l.line}</td>
                <td>
                  {l.from}到{l.to}
                </td>
                <td>{l.lastAt == null ? '空' : hm(l.lastAt)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <p class="note">「公交路径规划」这几格，照高德给的写，没有改。只在这一页的内存里，关掉就没了。</p>
    </details>
  )
}
function Alerts() {
  const list = alerts.value
  return list.length ? (
    <>
      {list.map((n) => (
        <p key={n.line + n.text} class="notice is-serious">
          高德提示：{[n.line, n.tag, n.text].filter(Boolean).join('，')}
        </p>
      ))}
    </>
  ) : null
}

/** 片区卡里的单个核对。没接高德时不占地方 */
export function CheckOne({ d }: { d: number }) {
  const x = checked.value.get(d),
    busy = checking.value
  if (!canQuery(config.value)) return null
  if (!x)
    return (
      <button class="quiet" disabled={busy != null} onClick={() => void checkOne(d)}>
        {busy === d ? '正在问高德……' : busy === 'batch' ? '正在核对别的片区' : '请高德核对'}
      </button>
    )
  if (x.error)
    return (
      <p class="note">
        {x.error}。
        <button class="quiet" disabled={busy != null} onClick={() => void checkOne(d)}>
          再试一次
        </button>
      </p>
    )
  const e = exits(x),
    gap = e.amap != null && e.ours >= 0 ? e.amap - e.ours : 0
  return (
    <>
      <p class="note">
        {!x.plan || e.amap == null ? (
          '高德没有给出全程坐轨道的走法，没法对照'
        ) : (
          <>
            高德算最晚 {hm(e.amap)} 走出场馆，我们算{e.ours < 0 ? '已经没车' : ` ${hm(e.ours)}`}
            {gap
              ? `，高德${gap < 0 ? '早' : '晚'} ${Math.abs(gap)} 分钟`
              : e.ours >= 0
                ? '，一样'
                : ''}。高德的走法是 {x.plan.legs.map((l) => lineText(shortLine(l.line))).join('转 ')}
            {x.gate && x.via
              ? `，平时从${x.via}${/口$/.test(x.gate) ? x.gate : `${x.gate}口`}进，当晚以现场引导为准`
              : ''}
          </>
        )}
        。
        {e.told != null &&
          `按公告延时，我们算 ${hm(e.told)}；高德${x.heard ? '把延时写在提示里，' : ''}末班仍是平常的。`}
        {verdictOf(x) === 'earlier' && '执行前请以车站公告为准。'}
        {x.taxi > 0 && `打车约 ${about(x.taxi)} 元。`}
      </p>
      <Raw list={[x]} />
      {x.notices.map((n) => (
        <p key={n.line + n.text} class={`notice${n.serious ? ' is-serious' : ''}`}>
          高德提示：{[n.line, n.tag, n.text].filter(Boolean).join('，')}
        </p>
      ))}
      <p class="note">{askedSay(x.at)}。</p>
    </>
  )
}
