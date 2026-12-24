/** 标题下面：一句怎么办、一个按钮，后面几个去处（为什么赶不上、返场、最近要办的一场、全城）。
 *  自己配了对策以后收起来，不和标题抢 */
import { useEffect } from 'preact/hooks'
import { asStep } from '../state/address.ts'
import { CASES, caseScenario } from '../analysis/cases.ts'
import { showSongs } from '../state/home.ts'
import { open } from '../state/layout.ts'
import { moveTo } from '../state/move.ts'
import { FEW, LEAST } from '../analysis/moves.ts'
import { page } from '../state/page.ts'
import { lead, readyOf } from '../state/ready.ts'
import {
  about,
  hasLevers,
  hm,
  model,
  movesNow,
  movesOf,
  play,
  same,
  scenario,
  shown,
  tab,
  type Tab,
} from '../state/store.ts'
import { dateText, lineText } from '../text/text.ts'
import { tightest } from '../analysis/tight.ts'
import { toPage } from './Finale.tsx'
import { adopt, mineText } from './Moves.tsx'
import { landOn } from './PageSwitch.tsx'

/** 占坐地铁的人不到这么多，就算不上「都卡在一趟车上」 */
const MANY = 0.3
const SONGS = '还能听几首返场'
const go = (t: Tab) => {
  tab.value = t
  open.value = true
}

export function Leads() {
  const s = scenario.value,
    v = shown.value,
    r = readyOf(s),
    m = movesOf.value?.m ?? r?.moves
  // 改了人数、时刻、场馆，停稳了就在后台配一套：第一句永远说得出怎么办
  useEffect(() => {
    if (hasLevers(s) || m) return
    const t = setTimeout(() => void movesNow(), 700)
    return () => clearTimeout(t)
  }, [s, !m])
  if (hasLevers(s)) return null
  const k = v && same(v.scenario, s) ? tightest(model, v) : null,
    c = CASES.find((x) => x.id === lead.case)!,
    [name] = c.name.split('，'),
    can = !!m && m.mine.length > 0 && m.base >= FEW && m.base - m.own >= LEAST,
    /** 几个去处，各写一句短的；点进去才讲全 */
    more: [string, string, () => void][] = []
  if (k && k.share >= MANY)
    more.push([
      `${about(k.n)} 人挤同一趟末班`,
      `约 ${about(k.n)} 人最晚都得坐同一趟车，点开看为什么赶不上`,
      () => go('who'),
    ])
  more.push([SONGS, '住在哪一站，稳妥还能听几首返场', () => showSongs()])
  if (s.date !== c.date || s.venue !== c.set.venue)
    more.push([
      `${name}五棵松`,
      `${dateText(c.date).replace(/ 周.$/, '')}${c.name}：${lineText(c.set.notice![0].line)}延到 ${hm(c.set.notice![0].until).replace(/^0/, '')}，仍有约 ${about(lead.left)} 人要另想办法`,
      () => asStep(() => moveTo(c.set.venue!, caseScenario(c))),
    ])
  more.push([
    '全城哪里还来得及',
    `1 万人的场，过了 ${hm(lead.top)} 散，全城哪个站都来不及`,
    () => {
      play(false)
      page.value = 'city'
      landOn('city')
    },
  ])
  return (
    <div class="leads">
      {!can && (
        <p class="lead-do">
          {!m
            ? '正在配怎么办……'
            : m.base < FEW
              ? '这一场不用大动，写清最晚几点走就行'
              : '早散、派车都少不了多少人，先排单子备车'}
        </p>
      )}
      {can && (
        <p class="lead-do">
          <span class="bit">{mineText(m!)}，</span>
          <span class="bit">
            能降到约 <b>{about(m!.own)}</b> 人
          </span>
        </p>
      )}
      {
        <p class="lead-act">
          <button
            type="button"
            class="lead-main"
            disabled={!m}
            onClick={() => {
              if (can) adopt(m!, 'both')
              toPage('sheet')
            }}
          >
            排协调会单
          </button>
          {can && r?.own && (
            <small>
              八成情形 {about(r.own.low)} 到 {about(r.own.high)} 人，正中间 {about(r.own.mid)}
            </small>
          )}
        </p>
      }
      <div class="lead-go">
        {more.map(([what, say, act]) => (
          <button type="button" key={what} title={say} data-id={what === SONGS ? 'songs' : undefined} onClick={act}>
            {what}
          </button>
        ))}
      </div>
    </div>
  )
}
