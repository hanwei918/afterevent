/** 标题下面：一句怎么办、一个按钮，后面几个去处（为什么赶不上、返场、全城）。
 *  自己配了对策以后收起来，不和标题抢 */
import { useEffect } from 'preact/hooks'
import { showSongs } from '../state/home.ts'
import { FEW, LEAST, type Moves } from '../analysis/moves.ts'
import { small } from '../state/layout.ts'
import { lead, readyOf } from '../state/ready.ts'
import { about, hasLevers, hm, movesNow, movesOf, scenario } from '../state/store.ts'
import { bringHome, easy } from '../state/finale.ts'
import { toPage } from './Finale.tsx'
import { elsewhere, fallsShort, findEnough } from './enough.ts'
import { adopt, mineText } from './Moves.tsx'

const SONGS = '还能听几首返场'

/** 眼下这一场配好的几招 */
const now = () => movesOf.peek()?.m ?? readyOf(scenario.peek())?.moves
const helps = (m?: Moves | null) => !!m && m.mine.length > 0 && m.base >= FEW && m.base - m.own >= LEAST
/** 先把自己能定的排进去，再翻到协调会单；一套不够的，不替他采用 */
export function goSheet() {
  const m = now()
  if (helps(m) && !fallsShort(scenario.peek(), m!)) adopt(m!, 'both')
  toPage('sheet')
}
export function Leads() {
  const s = scenario.value,
    r = readyOf(s),
    m = movesOf.value?.m ?? r?.moves
  // 改了人数、时刻、场馆，停稳了就在后台配一套：第一句永远说得出怎么办
  useEffect(() => {
    if (hasLevers(s) || m) return
    const t = setTimeout(() => void movesNow(), 700)
    return () => clearTimeout(t)
  }, [s, !m])
  if (hasLevers(s)) return null
  const can = helps(m),
    /** 做了还剩很多人：直说不够，按钮换成去配一套够的 */
    short = can && fallsShort(s, m!),
    /** 几个去处，各写一句短的；点进去才讲全 */
    more: [string, string, () => void][] = []
  more.push([SONGS, '住在哪一站，稳妥还能听几首返场', () => showSongs()])
  more.push(['全城哪里还来得及', `1 万人的场，过了 ${hm(lead.top)} 散，全城哪个站都来不及`, elsewhere])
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
            {short ? '还剩约 ' : '能降到约 '}
            <b>{about(m!.own)}</b> 人{short && '，不够'}
          </span>
        </p>
      )}
      {/* 手机上地图底下已经有同一个按钮，这里不再放一个 */}
      {(short || !small.value) && (
        <p class="lead-act">
          <button
            type="button"
            class="lead-main"
            disabled={!m}
            onClick={() => {
              if (short) findEnough()
              else if (easy.peek()) void bringHome()
              else goSheet()
            }}
          >
            {short ? '找一套够的' : easy.value ? '让他们回家' : '排协调会单'}
          </button>
        </p>
      )}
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
