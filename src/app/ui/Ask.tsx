import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { batch, computed, signal } from '@preact/signals'
import { answer, type Answer, type Step, type Turn } from '../../agent/agent.ts'
import { EXAMPLES } from '../../agent/local.ts'
import { stepText } from '../../agent/steps.ts'
import { newMemo, setting, type Ctx } from '../../agent/tools.ts'
import type { Scenario } from '../state/scenario.ts'
import type { Tiers } from '../analysis/tiers.ts'
import { ask } from '../state/client.ts'
import { about, base, clock, hm, model, movesOf, same, scenario, selected } from '../state/store.ts'
import { dateText } from '../text/text.ts'
import { amapFor, moreAll } from '../live/earlier.ts'
import { canLlm } from '../../amap/config.ts'
import { heldSay } from '../../amap/verify.ts'
import { down, open as sheet, small } from '../state/layout.ts'
import { playing } from '../state/playback.ts'
import log from '../../../data/app/talk.json'
import { endEarly } from '../state/scenario.ts'
import { showSeen } from '../state/seen.ts'
import { usualOf } from '../state/move.ts'
import { look } from './Gate.tsx'
import {
  amapRest,
  amapTools,
  check,
  checked,
  checkKey,
  config,
  exits,
  detourFor,
  refineFor,
  used,
} from '../live/live.ts'

interface Talk {
  id: number
  q: string
  a: Answer | null
  /** 答完是几点 */
  at?: string
  steps: Step[]
  error?: string
  /** 正在做什么 */
  doing?: string
  /** 推演途中用户自己改了设定：说明按什么算的，要不要套用由用户定 */
  late?: { say: string; event: Scenario | null }
  /** 答的是哪一场 */
  on?: { key: string; say: string }
  /** 重放的记录：谁查的、查到什么 */
  tale?: Tale[]
}
const talks = signal<Talk[]>([])
const open = signal(false)
/** 答案正摊开着 */
export const talking = computed(() => open.value && talks.value.length > 0)
/** 去看别的页了，答案收成一行 */
export const foldTalk = () => {
  open.value = false
}
const memo = newMemo()
/** 上一问点亮的片区。下一问说的不是哪个地方，就收掉，不然整张图一直暗着 */
let lit = -1
/** 行车时间更新会让 rev 变，那不算用户改了设定 */
const bare = (s: Scenario): Scenario => ({ ...s, rev: undefined })
/** 是不是同一场：场馆、哪天、几点散、多少人。派没派车、假设改没改，不算换了一场 */
const showOf = (s: Scenario) => ({
  key: JSON.stringify([s.venue, s.service, s.date ?? '', s.end, s.attendance]),
  // key 里有几样，这里就说几样，不然看着像同一场
  say: `「${[model.venue(s.venue).name, s.date ? dateText(s.date) : s.service === 'weekend' ? '周末' : '工作日', `${s.attendance.toLocaleString('zh-CN')} 人`, `${hm(s.end)} 散场`].join('，')}」`,
})

/** 把大模型接上高德官方 MCP 和胡不归 MCP 真问过的那一段，一步一步重放。轮到推演引擎的步骤，地图跟着当场重算。
 *  高德返回的内容不存，只写查到了哪一类东西 */
interface Tale {
  who: 'user' | 'tool' | 'assistant'
  by?: 'amap' | 'ours'
  tool?: string
  name?: string
  found?: string
  say?: string
}
let tape = 0
const taping = signal(false)
/** 重放前正看着的那一场。放完可以回去，收起时也回去；人自己动过设定就不管了 */
const before = signal<{ s: Scenario; at: number } | null>(null)
let staged: Scenario | null = null
function goBack() {
  const b = before.peek()
  before.value = null
  if (!b || !staged || !same(bare(scenario.peek()), bare(staged))) return
  batch(() => {
    scenario.value = { ...b.s, rev: scenario.peek().rev }
    clock.value = b.at
  })
}
export async function replay() {
  if (talks.peek().some((t) => !t.a && !t.error)) return
  taping.value = true
  const mine = ++tape,
    wait = async (ms: number) => {
      await new Promise((go) => setTimeout(go, ms))
      return mine === tape
    }
  /** 重放里摆出来的那一场。人自己动过设定，就不再替他改 */
  let mineIs = scenario.peek()
  const nest: Scenario = {
    ...usualOf(model.venue('birdnest')),
    venue: 'birdnest',
    service: 'weekend',
    attendance: 60000,
    end: 1320,
  }
  const put = (id: number, patch: Partial<Talk>) => {
      talks.value = talks.peek().map((t) => (t.id === id ? { ...t, ...patch } : t))
    },
    stage = (s: Scenario) => {
      if (!same(bare(scenario.peek()), bare(mineIs))) return
      mineIs = { ...s, rev: scenario.peek().rev }
      batch(() => {
        scenario.value = staged = mineIs
        clock.value = s.end
      })
    },
    STAGE: Record<string, () => void> = {
      last_exit: () => {
        const d = model.packs.networks.weekend.stations.findIndex((x) => x.n === '良乡')
        look(false)
        if (d >= 0) selected.value = lit = d
      },
      calibrate_gates: () => {
        selected.value = lit = -1
        look(true)
        showSeen.value = true
      },
      simulate_event: () => {
        showSeen.value = false
        stage({ ...nest, end: nest.end + 10 })
      },
      recommend: () => {
        look(false)
        stage({ ...nest, ...endEarly(nest, 10), buses: 20 })
      },
    }
  memo.past.push(scenario.peek())
  open.value = true
  before.value = same(bare(scenario.peek()), bare({ ...nest, rev: 0 }))
    ? null
    : { s: scenario.peek(), at: clock.peek() }
  stage(nest)
  let id = -1
  for (const x of log.turns as Tale[]) {
    if (x.who === 'user') {
      if (id >= 0 && !(await wait(3200))) return
      id = talks.peek().length
      talks.value = [...talks.peek(), { id, q: x.say!, a: null, steps: [], tale: [], doing: '大模型正在挑工具' }]
      if (!(await wait(1500))) return
    } else if (x.who === 'tool') {
      put(id, { tale: [...(talks.peek().find((t) => t.id === id)?.tale ?? []), x], doing: '大模型正在看结果' })
      STAGE[x.tool!]?.()
      if (!(await wait(1700))) return
    } else put(id, { a: { text: x.say!, steps: [], by: 'llm' }, on: showOf(scenario.peek()) })
  }
  // 镜头还在飞，过一会儿再放开，免得一落地就把答案收了
  if (await wait(4000)) taping.value = false
}
/** 收起来就不放了：没放完的那一句直接写上结论 */
function stopTale() {
  tape++
  taping.value = false
  showSeen.value = false
  const all = log.turns as Tale[]
  talks.value = talks.peek().map((t) => {
    if (!t.tale || t.a) return t
    const k = all.findIndex((x) => x.who === 'user' && x.say === t.q),
      a = all.findIndex((x, i) => i > k && x.who === 'assistant')
    return {
      ...t,
      tale: all.slice(k + 1, a),
      a: { text: all[a].say!, steps: [], by: 'llm' as const },
      on: showOf(scenario.peek()),
    }
  })
}

export async function say(q: string) {
  const text = q.trim()
  if (!text || talks.peek().some((t) => !t.a && !t.error)) return
  const history: Turn[] = talks.peek().flatMap((t) =>
    t.a
      ? [
          { role: 'user' as const, text: t.q },
          { role: 'assistant' as const, text: t.a.text },
        ]
      : [],
  )
  const id = talks.peek().length
  const put = (patch: Partial<Talk>) => {
    talks.value = talks.peek().map((t) => (t.id === id ? { ...t, ...patch } : t))
  }
  talks.value = [...talks.peek(), { id, q: text, a: null, steps: [] }]
  open.value = true
  const before = scenario.peek(),
    rest = amapRest()
  let tried = 0
  const ctx: Ctx = {
    model,
    event: before,
    seen: true,
    memo,
    mcp: amapTools(),
    panel: () => movesOf.peek()?.m,
    rest,
    // 问到哪个片区，就请高德把哪个片区的末班倒推一遍；这一场核过的不重问
    heeded: (v) => {
      const ds = [...checked.value].filter(([, x]) => !x.error).map(([d]) => d)
      return ds.length
        ? { places: ds.length, early: ds.filter((d) => amapFor(v, d) != null).length, more: moreAll(v) ?? 0 }
        : null
    },
    earlier: async (d, v) => {
      if (rest && !checked.peek().has(d) && checkKey(v.scenario) === checkKey(scenario.peek())) {
        ctx.log?.('高德 Web 服务', 'direction/transit/integrated', {
          to: model.packs.networks[v.scenario.service].stations[d].n,
        })
        await check(d)
      }
      const at = amapFor(v, d),
        x = checked.peek().get(d)
      if (at != null || !x || x.error || checkKey(v.scenario) !== checkKey(scenario.peek())) return at
      const e = exits(x)
      return e.told != null ? null : heldSay(e.amap == null || e.ours < 0 ? null : e.amap - e.ours)
    },
    refine: rest
      ? async (s, c, full) => {
          const n = () => used.peek().drive?.n ?? 0,
            had = n(),
            note = await refineFor(s, full)
          if (n() > had) c.log?.('高德 Web 服务', 'direction/driving', { 查了几条线路: n() - had })
          return note
        }
      : undefined,
    detour: rest ? (s) => detourFor(s) : undefined,
    run: async (job, channel) => {
      const go = () =>
        ask<any>(
          job,
          channel,
          job.kind === 'recommend'
            ? () => put({ doing: `正在配方案，已经试了 ${++tried} 种……` })
            : job.kind === 'tiers'
              ? (t: Tiers) => put({ doing: soFar(t) })
              : undefined,
        )
      // 被别处的推演顶掉的，再算一次
      const r = (await go()) ?? (await go())
      if (r && job.kind === 'tiers') put({ doing: soFar(r, true) })
      if (r == null) throw new Error('算到一半被新的推演打断了，再问一次。')
      return r
    },
  }
  /** 把对话里改好的设定同步到地图和各页。途中用户自己动过设定，就不去覆盖 */
  const settle = (): Partial<Talk> => {
    if (same(bare(ctx.event), bare(before))) return {}
    const now = scenario.peek()
    // 没套用到地图的改动，不算一步
    if (!same(bare(now), bare(before))) {
      memo.past.pop()
      memo.left = now
    }
    if (!same(bare(now), bare(before)))
      return {
        late: {
          say: `这是按「${setting({ ...ctx, event: before })}」往下算的。你刚才自己改了设定，所以没有套用到地图。`,
          event: ctx.event,
        },
      }
    // 「要是下雨早散 20 分钟够不够」只是试算：答案照给，这一场不动，要用再点
    if (
      WHATIF.test(text) ||
      (MUCH.test(text) && ctx.event.venue === before.venue && ctx.event.attendance === before.attendance)
    ) {
      memo.past.pop()
      memo.left = now
      return { late: { say: '这只是试算，这一场的设定没有动。', event: ctx.event } }
    }
    batch(() => {
      scenario.value = { ...ctx.event, rev: now.rev }
      clock.value = ctx.event.end
    })
    return {}
  }
  try {
    const a = await answer(ctx, text, history, config.peek().llm, (steps) => put({ steps }))
    const late = settle()
    // 答的是某个地方：在全城图上点亮它、画出路线。正看着站口的话先回到全城。答案摊开时片区卡不出来，见样式
    if (a.station != null) {
      if (!late.late) {
        look(false)
        selected.value = lit = a.station
      }
    } else if (lit >= 0 && selected.peek() === lit) selected.value = lit = -1
    put({
      at: new Date().toLocaleTimeString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      a: late.late ? { ...a, text: a.text.replace(/已把/g, '先把') } : a,
      steps: a.steps,
      on: showOf(ctx.event),
      ...late,
    })
  } catch (e) {
    put({ error: (e as Error).message, on: showOf(ctx.event), ...settle() })
  }
}
/** 比三档要十几秒：哪一套先够用就先说出来，再写别的配到哪了 */
export function soFar(t: Tiers, all = false): string {
  const x = t.tiers.find((y) => y.reached),
    had = x ? `先看够用的一套：${x.what}，赶不上的从约 ${about(t.base)} 人降到约 ${about(x.left)} 人。\n` : ''
  return `${had}${all ? '几套都配好了，正在写回答……' : `正在配${x ? '另外几套做对照' : '方案'}${t.doing ? `，已经试了 ${t.doing.tried} 种` : ''}……`}`
}
/** 假设着问的：带「要是」「如果」，又是问句 */
const WHATIF = /(要是|如果|假如|假设|万一|倘若|若是).*([吗呢？?]|多少|够不够|会不会|能不能|行不行|怎么|怎样|如何|几)/
/** 「返场拖到 22:15 会多多少人」：没说「要是」，问的也是会怎样，不是让我改。换了场馆、人数的照改 */
const MUCH = /[多少](?:多少|几)个?人|多少人(?:回不了|回不去|赶不上|没车)|会怎么?样|会不会/
function adopt(t: Talk) {
  const e = t.late?.event
  if (!e) return
  memo.past.push(scenario.peek())
  memo.left = e
  batch(() => {
    scenario.value = { ...e, rev: scenario.peek().rev }
    clock.value = e.end
  })
  talks.value = talks.peek().map((x) => (x.id === t.id ? { ...x, late: { say: '已经套用到地图。', event: null } } : x))
}

/** 答案里建议接着说的那几句，做成按钮，点了就问，不用照着打 */
export const nexts = (text: string): string[] =>
  [...new Set([...text.matchAll(/(?:说|问)「([^」…]{4,28})」/g)].map((x) => x[1]))].slice(0, 3)

/** 结论底下先露多少字；再长的收在「展开细节」里 */
const ROOM = 110
/** 自己算的答案分三层：头一句结论写大；接着露两三句；其余收着。换了场次的，「已换到哪里」放到结论后面。
 *  大模型写的话次序说不准，原样写出来 */
export function layers(text: string): { head: string; near: string[]; more: string[] } {
  const raw = text.split('\n').filter(Boolean),
    // 「一首歌按 5 分钟算……」是前提，放到结论后面
    ls = /^一首歌按/.test(raw[0] ?? '') && raw.length > 1 ? [...raw.slice(1), raw[0]] : raw,
    first = ls[0]?.match(/[^。]*。|[^。]+$/g) ?? [],
    at =
      /^已|」按.*站算。$|人。$/.test(first[0] ?? '') && !/赶不上/.test(first[0]!)
        ? first.findIndex((x, i) => i < 4 && /赶不上|最晚|稳妥|还剩|剩约|降到约/.test(x))
        : 0,
    k = Math.max(0, at),
    // 「周末，鸟巢 22:00 散场，去回龙观最晚……」：哪一场上面写着，从结论写起
    head = (first[k] ?? '').replace(/^(?:[^，。]{2,14}，)?[^，。]{2,12} \d\d:\d\d 散场(?:后)?，(?=去|最晚)/, ''),
    cut = head.search(/，其中|，坐到|；/),
    rest = [
      [...first.slice(0, k), cut > 0 ? head.slice(cut + 1) : '', ...first.slice(k + 1)].filter(Boolean),
      ...ls.slice(1).map((l) => l.match(/[^。]*。|[^。]+$/g) ?? [l]),
    ].filter((x) => x.length)
  const near: string[] = [],
    more: string[] = []
  let n = 0
  for (const line of rest) {
    let a = '',
      b = ''
    for (const x of line) {
      // 只剩一句短的，不值得收
      if (!b && (n === 0 || n + x.length <= ROOM)) a += x
      else b += x
      n += x.length
    }
    if (a) near.push(a)
    if (b) more.push(b)
  }
  const all = more.join('').length
  // 带链接的要点得着；剩得太少的，也直接写出来
  return all < 24 || more.some((l) => l.includes('http'))
    ? { head: cut > 0 ? `${head.slice(0, cut)}。` : head, near: rest.map((x) => x.join('')), more: [] }
    : { head: cut > 0 ? `${head.slice(0, cut)}。` : head, near, more }
}
function Said({ text, own }: { text: string; own: boolean }) {
  if (!own)
    return (
      <>
        {text
          .split('\n')
          .filter(Boolean)
          .map((l, k) => (
            <p key={k}>{links(l)}</p>
          ))}
      </>
    )
  const { head, near, more } = layers(text)
  return (
    <>
      <p class="ask-head">{links(head)}</p>
      {near.map((l, k) => (
        <p key={k}>{links(l)}</p>
      ))}
      {more.length > 0 && (
        <details>
          <summary>展开细节</summary>
          {more.map((l, k) => (
            <p key={k}>{links(l)}</p>
          ))}
        </details>
      )}
    </>
  )
}

/** 还在算：已经找到的那一套写成正文，配到哪了用小字跟在下面 */
function Waiting({ doing }: { doing: string }) {
  const [now, had] = doing.split('\n').reverse()
  return (
    <>
      {had && (
        <div class="ask-a">
          <p class="ask-head">{had}</p>
        </div>
      )}
      <p class="ask-a is-wait">{now}</p>
    </>
  )
}

export function Ask() {
  const [draft, setDraft] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const T = talks.value,
    busy = T.some((t) => !t.a && !t.error),
    done = T.filter((t) => t.a || t.error).length,
    now = showOf(scenario.value).key,
    old = (t: Talk) => !!t.on && t.on.key !== now,
    gone = T.length > 0 && !busy && old(T[T.length - 1])
  const send = (q: string) => {
    // 正在重放时问自己的：马上停下，把没放完的写上结论，回到自己那一场再答
    if (taping.peek()) (stopTale(), goBack())
    else if (busy) return
    if (!q.trim()) return
    void say(q)
    setDraft('')
  }
  // 场次一变，旧问答收成一行，把地方让出来。刚答完、答的不是现在这一场的，不收：那句话还没看
  const was = useRef(now)
  useEffect(() => {
    if (was.current === now) return
    was.current = now
    if (gone && !taping.peek()) open.value = false
  }, [now, gone])
  // 开始播放、去看站口时收成一行，别盖住站口的牌子
  useEffect(() => {
    if ((playing.value || down.value) && !taping.peek()) open.value = false
  }, [playing.value, down.value])
  // 问出去时滚到这一句，答完后把答案的开头露出来：长答案从头读起
  useEffect(() => {
    const box = list.current,
      last = box?.lastElementChild as HTMLElement | null
    if (box && last) box.scrollTo({ top: last.offsetTop - box.offsetTop })
  }, [T.length, done, open.value])
  // 重放时一步步往下长，新的一步要看得见
  const steps = T[T.length - 1]?.tale?.length ?? 0
  useEffect(() => {
    if (steps) list.current?.scrollTo({ top: 1e6, behavior: 'smooth' })
  }, [steps, done])
  // 电脑上答案从右上角往下长，长到图例跟前为止，再多就在框里滚
  useLayoutEffect(() => {
    const el = list.current,
      legend = document.querySelector('.legend')
    if (!el || !legend || small.value || sheet.value) return
    const fit = () => {
      // 重放的那一段要连问题带步骤同屏看全，可以盖过图例和时间轴的右端
      const top = el.getBoundingClientRect().top,
        room = before.value ? innerHeight - top - 24 : legend.getBoundingClientRect().top - top - 16
      // 图例可以盖住，时间轴不盖
      el.style.maxHeight = `${before.value ? room : Math.max(260, Math.min(460, document.querySelector('.map')!.getBoundingClientRect().bottom - top - 8))}px`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(legend)
    ro.observe(document.querySelector('.map')!)
    return () => {
      ro.disconnect()
      el.style.maxHeight = ''
    }
  }, [talking.value, small.value, sheet.value, !!before.value])
  return (
    <section class={`ask${talking.value ? ' has-talk' : ''}${before.value ? ' is-tale' : ''}`} aria-label="问一句">
      {!open.value && T.length > 0 && (
        <button
          type="button"
          class="ask-fold"
          aria-expanded={false}
          // 按下时焦点别动：例子跟着焦点出没，一挪位置就点不着了
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (open.value = true)}
        >
          <span>{gone ? `${T.length} 条旧问答，按${T[T.length - 1].on!.say}算` : `问答 ${T.length} 条`}</span>
          <u>点开看</u>
        </button>
      )}
      {open.value && T.length > 0 && (
        <>
          <div class="ask-top">
            <b>问答</b>
            {before.value && <span class="ask-from">重放鸟巢周末那场</span>}
            {before.value && !taping.value && <button onClick={goBack}>回到我那场</button>}
            <button onClick={() => (stopTale(), goBack(), (open.value = false))}>收起</button>
          </div>
          <div class="ask-list" ref={list} aria-live="polite">
            {T.map((t) => (
              <article key={t.id} class={old(t) ? 'is-old' : undefined}>
                {old(t) && !t.late && (
                  <p class="ask-was">
                    <span>按{t.on!.say}算的，不是现在这一场</span>
                    <button type="button" disabled={busy} onClick={() => send(t.q)}>
                      按现在这一场再问
                    </button>
                  </p>
                )}
                <p class="ask-q">{t.q}</p>
                {!!t.tale?.length && (
                  <ul class="ask-steps is-tale">
                    {t.tale.map((x) => (
                      <li key={x.tool} class={x.by === 'amap' ? 'by-amap' : ''}>
                        <b>{x.by === 'amap' ? '高德官方 MCP' : '胡不归 MCP'}</b>
                        {x.name}
                        <code>{x.found}</code>
                      </li>
                    ))}
                  </ul>
                )}
                {t.steps.length > 0 && (
                  <ul class="ask-steps">
                    {t.steps.map((s, k) => (
                      <StepLine key={k} s={s} />
                    ))}
                  </ul>
                )}
                {t.a ? (
                  <div class="ask-a">
                    <Said text={t.a.text} own={t.a.by !== 'llm'} />
                    {nexts(t.a.text).length > 0 && (
                      <p class="ask-next">
                        {nexts(t.a.text).map((x) => (
                          <button key={x} type="button" disabled={busy} onClick={() => send(x)}>
                            {x}
                          </button>
                        ))}
                      </p>
                    )}
                    <p>
                      {/* 答话里一个数都没有的，不提推演 */}
                      <small style={SMALL} hidden={t.a.by !== 'llm' && !t.a.fell && !/\d/.test(t.a.text)}>
                        {t.tale
                          ? `大模型 ${dateText(log.day)}真答的，这里重放；地图上的数是现在重算的，高德返回的内容不存`
                          : t.a.by === 'llm'
                            ? llmBy(t.steps)
                            : `${t.a.fell ? `${t.a.fell}，这一句由内置问答回答。` : ''}${localBy(t.steps, t.a.text, t.at)}`}
                      </small>
                    </p>
                  </div>
                ) : t.error ? (
                  <p class="ask-a is-bad">{t.error}</p>
                ) : (
                  <Waiting doing={t.doing ?? '正在推演……'} />
                )}
                {t.late && (
                  <p class="ask-a is-wait">
                    {t.late.say}
                    {t.late.event && (
                      <>
                        {' '}
                        <button style={LINK} onClick={() => adopt(t)}>
                          套用到地图
                        </button>
                      </>
                    )}
                  </p>
                )}
              </article>
            ))}
          </div>
        </>
      )}
      {(!T.length || (gone && !open.value)) && (
        <div class="ask-eg">
          {examples().map((x) => (
            <button key={x} onClick={() => send(x)}>
              {x}
            </button>
          ))}
          <button class="ask-real" onClick={(e) => (e.currentTarget.blur(), void replay())}>
            看大模型怎么用高德和胡不归答一段
          </button>
        </div>
      )}
      {!T.length && !small.value && (
        <button
          type="button"
          class="ask-play"
          // 一按下焦点就进了提问框这一块，例子会弹出来把它顶走，这一下就点空了
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => (e.currentTarget.blur(), void replay())}
        >
          看大模型怎么用高德和胡不归
        </button>
      )}
      <form
        class="ask-bar"
        onSubmit={(e) => {
          e.preventDefault()
          send(draft)
        }}
      >
        <input
          aria-label="用一句话提问或下指令"
          placeholder={taping.value ? '正在重放，想问随时问' : '返场多唱两首，多少人回不了家？'}
          value={draft}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onFocus={() => {
            if (T.length && !gone) open.value = true
          }}
        />
        <button disabled={!taping.value && (busy || !draft.trim())}>
          {taping.value ? (draft.trim() ? '问' : '跳过') : busy ? '推演中' : '问'}
        </button>
      </form>
    </section>
  )
}
/** 第一个例子的目标跟着这一场的人数走：本来就没几个人赶不上的，不劝人压到 2,000 */
/** 接了大模型的，第一句换成指令听不懂、要自己拆开几步的 */
const FREE = '只批了 5 万块，又不想提前散场，怎么排最划算？'
function examples(): string[] {
  if (canLlm(config.value)) return [FREE, ...EXAMPLES.slice(1, 4)]
  const [first, ...rest] = EXAMPLES.slice(0, 5),
    n = base.value?.totals.strandedAll ?? 9999
  return n > 2000
    ? [first, ...rest.slice(0, 3)]
    : n >= 100
      ? [first.replace('2,000', about(n / 2)), ...rest.slice(0, 3)]
      : rest
}
const SMALL = { color: 'var(--ink-2)', fontSize: '14px' }
const LINK = {
  border: 0,
  background: 'none',
  padding: 0,
  color: 'var(--metro)',
  textDecoration: 'underline',
  cursor: 'pointer',
  font: 'inherit',
}

/** 只是替人去问高德的工具：答话里没有推演的数 */
const PASS = ['weather']
/** 不接大模型时，答话的数从哪来：全是高德给的、高德给一部分、全是推演的 */
function localBy(steps: Step[], text: string, at?: string) {
  const amap = steps.some((s) => s.who.startsWith('高德')),
    own = steps.some((s) => !s.who.startsWith('高德') && !PASS.includes(s.what))
  if (amap && !own) return `高德 ${at ?? ''} 现查`
  if (/这是照高德的末班倒推的/.test(text)) return '末班照高德现查的，其余由推演引擎现算'
  return amap ? `高德 ${at ?? ''} 现查的路程和班次，其余由推演引擎现算` : '数字由推演引擎现算'
}
/** 大模型的话是它自己写的。它写的数和时刻都拿工具结果对过一遍，对不上的已经在答话里注明 */
function llmBy(steps: Step[]) {
  const amap = steps.some((s) => s.who.startsWith('高德')),
    own = steps.some((s) => !s.who.startsWith('高德'))
  return own || amap
    ? `大模型回答，这次${own ? `用了推演引擎${amap ? '和高德' : ''}` : '查了高德'}`
    : '大模型回答，这次没有调用推演引擎，说到的数取自当前设定和前面的回答'
}

/** 推演引擎的步骤写人话，点开看原始参数；高德的步骤照接口名写 */
function StepLine({ s }: { s: Step }) {
  const x = stepText(s)
  if (x.amap || !x.raw)
    return (
      <li class={x.amap ? 'by-amap' : ''}>
        <b>{x.who}</b>
        {x.title}
        <code>{x.say}</code>
      </li>
    )
  return (
    <li>
      <details>
        <summary style={{ cursor: 'pointer' }}>
          <b>{x.who}</b>
          {x.title}
          {x.say && `：${x.say}`}
        </summary>
        <code>{x.raw}</code>
      </details>
    </li>
  )
}
/** 高德的导航链接很长，写成能点的「在高德地图打开」；别的网址原样写出来，不替它起名字 */
function links(l: string) {
  const m = /^(.*?)(https:\/\/\S+)$/.exec(l)
  return m && /^https:\/\/([\w-]+\.)*amap\.com\//.test(m[2]) ? (
    <>
      {m[1]}
      <a href={m[2]} target="_blank" rel="noreferrer" style={{ color: 'var(--metro)' }}>
        在高德地图打开
      </a>
    </>
  ) : (
    l
  )
}
