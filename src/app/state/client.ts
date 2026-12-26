/** 把计算放到后台线程；环境不允许时退回主线程，界面照常能用 */
import type { Job } from './worker.ts'
import { handle } from './worker.ts'
import { AHEAD, type Tiers } from '../analysis/tiers.ts'
import type { Advice } from '../analysis/recommend.ts'
import EngineWorker from './worker.ts?worker&inline'

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; partial?: (v: any) => void }
const pending = new Map<number, Pending>()
let seq = 0
/** 每个 channel 上最近一次「比三档」 */
const newest = new Map<string, string>()
const sent: { job: Job; channel: string }[] = []
const jobs = new Map<number, { job: Job; channel: string; on: number }>()

/** 三条后台线程：主要结果和人流一条，曲线一条，误差、稳不稳一条，互不排队。核少的机器只开一条。
 *  人流只要一两百毫秒，跟着主要结果走；和误差推演排在一起，要等上好几秒 */
const LANES = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 2) >= 4 ? 3 : 1
const lane = (kind: Job['kind']): number =>
  LANES === 1
    ? 0
    : kind === 'curve' || kind === 'late' || kind === 'risks' || kind === 'ribbon' || kind === 'apart'
      ? 1
      : kind === 'spread' ||
          kind === 'sense' ||
          kind === 'steady' ||
          kind === 'unguided' ||
          kind === 'trials' ||
          kind === 'cutoff' ||
          kind === 'dense' ||
          kind === 'cars' ||
          kind === 'sure' ||
          kind === 'moves' ||
          kind === 'easy'
        ? 2
        : 0
const workers: (Worker | null | undefined)[] = Array(LANES).fill(undefined)
let main: Promise<void> | null = null
/** 改在主线程算：先把数据和行车时间补上，只补一次 */
const onMain = () =>
  (main ??= (async () => {
    for (const { job, channel } of sent) await handle(0, job, channel, () => {})
  })())

function start(k: number): Worker | null {
  if (workers[k] !== undefined) return workers[k]!
  try {
    const w = new EngineWorker()
    workers[k] = w
    w.onmessage = (e) => {
      const p = pending.get(e.data.id)
      if (!p) return
      if ('partial' in e.data) {
        p.partial?.(e.data.partial)
        return
      }
      pending.delete(e.data.id)
      if ('error' in e.data) p.reject(new Error(e.data.error))
      else p.resolve(e.data.value)
    }
    w.onerror = () => {
      // 后台线程起不来：改用主线程，把没算完的重发一遍
      workers[k] = null
      const again = [...pending.entries()].filter(([id]) => jobs.get(id)?.on === k)
      void onMain().then(() => {
        for (const [id, p] of again) {
          const j = jobs.get(id)
          if (j)
            handle(id, j.job, j.channel, (v) => p.partial?.(v))
              .then(p.resolve, p.reject)
              .finally(() => pending.delete(id))
        }
      })
    }
  } catch {
    workers[k] = null
  }
  return workers[k] ?? null
}

function send<T>(k: number, job: Job, channel: string, partial?: (v: any) => void): Promise<T> {
  const id = ++seq
  jobs.set(id, { job, channel, on: k })
  return new Promise<T>((resolve, reject) => {
    const done = (f: (v: any) => void) => (v: any) => {
      jobs.delete(id)
      f(v)
    }
    pending.set(id, { resolve: done(resolve), reject: done(reject), partial })
    const w = start(k)
    if (w) w.postMessage({ id, job, channel })
    else
      (job.kind === 'init' || job.kind === 'drive' ? Promise.resolve() : onMain())
        .then(() => handle(id, job, channel, (v) => partial?.(v)))
        .then(done(resolve), done(reject))
        .finally(() => pending.delete(id))
  })
}

/** channel 相同的任务，新的会取代旧的；被取代的返回 null */
export function ask<T>(job: Job, channel: string = job.kind, partial?: (v: any) => void): Promise<T> {
  // 数据和行车时间，每条线程都要有一份
  if (job.kind === 'init' || job.kind === 'drive') {
    sent.push({ job, channel })
    return Promise.all(workers.map((_, k) => send<T>(k, job, `${channel}#${k}`))).then((x) => x[0])
  }
  if (job.kind === 'tiers' && LANES > 1 && job.limits?.metro !== false && job.limits?.early == null)
    return together(job, channel, partial) as Promise<T>
  return send(lane(job.kind), job, channel, partial)
}

/** 比三档时，最费时的「能做的都做」要配两套。另两条线程各先配一套，主线程配前面几档，配完直接取来用。
 *  谁算都是同一段算法，结果一样；早早就达标、用不上的，叫它停下 */
async function together(
  job: Extract<Job, { kind: 'tiers' }>,
  channel: string,
  partial?: (v: Tiers) => void,
): Promise<Tiers | null> {
  let over = false,
    more = 0
  const asked = send<Tiers | null>(0, { ...job, ahead: AHEAD }, channel, (t) =>
      partial?.(t.doing ? { ...t, doing: { ...t.doing, tried: t.doing.tried + more } } : t),
    ),
    to = `${channel}/${seq}`
  newest.set(channel, to)
  AHEAD.forEach((early, i) => {
    const lend = (advice: Advice | null) => {
      if (!over) void send(0, { kind: 'lend', to, early, advice }, `${to}/${early}`).catch(() => {})
    }
    send<Advice | null>(
      i + 1,
      { kind: 'recommend', scenario: job.scenario, target: job.target, limits: { ...job.limits, early } },
      `${channel}/ahead`,
      () => more++,
    ).then(lend, () => lend(null))
  })
  try {
    return await asked
  } finally {
    over = true
    // 被新的一次顶掉时，那两条线程上已经是新的任务了，不能叫停
    if (newest.get(channel) === to) for (const i of AHEAD.keys()) void send(i + 1, { kind: 'stop' }, `${channel}/ahead`)
  }
}
