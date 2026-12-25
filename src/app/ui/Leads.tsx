/** 标题下面：一句怎么办、一个按钮，后面几个去处（为什么赶不上、返场、全城）。
 *  自己配了对策以后收起来，不和标题抢 */
import { useEffect } from 'preact/hooks'
import { showSongs } from '../state/home.ts'
import { BUSES, busesOf, EARLY, FEW, LEAST, type Moves } from '../analysis/moves.ts'
import { small } from '../state/layout.ts'
import { lead, readyOf } from '../state/ready.ts'
import { about, hasLevers, hm, movesNow, movesOf, scenario } from '../state/store.ts'
import { bringHome, easy, finale, going } from '../state/finale.ts'
import { toPage } from './Finale.tsx'
import { ahead, planKey } from '../live/recheck.ts'
import { seenOn, showSeen } from '../state/seen.ts'
import { elsewhere, fallsShort, findEnough } from './enough.ts'
import { adopt, mineText } from './Moves.tsx'

const SONGS = '还能听几首返场'

/** 手机上要一行写得下：「早 10 分钟加 20 辆车」 */
const tiny = (m: Moves): string =>
  [m.mine.includes('early') && `早 ${EARLY} 分钟`, m.mine.includes('bus') && `${busesOf(m)} 辆车`]
    .filter(Boolean)
    .join('加 ') || mineText(m)
/** 眼下这一场配好的几招 */
const now = () => movesOf.peek()?.m ?? readyOf(scenario.peek())?.moves
const helps = (m?: Moves | null) => !!m && m.mine.length > 0 && m.base >= FEW && m.base - m.own >= LEAST
/** 接了高德：同一套安排照此刻的路况剩多少人，和右边那张卡说的是同一个数 */
function roadNow(): string {
  const x = ahead.value,
    plan = easy.value
  if (!x?.r || !plan || x.of !== planKey(plan)) return ''
  const { r, up } = x
  // 不是散场时段查的，不拿来和标题比，只在右边那张卡里说
  if (r.far) return ''
  return `这是按平均车速估的。照高德 ${hm(r.at)} 的路况，约剩 ${about(r.left)} 人${up ? `；换去处后约 ${about(up.left)} 人` : ''}`
}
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
  // 看站口对照时只说对照这一件事
  if (hasLevers(s) || (showSeen.value && seenOn.value)) return null
  const can = helps(m),
    /** 做了还剩很多人：直说不够，按钮换成去配一套够的 */
    short = can && fallsShort(s, m!),
    /** 几个去处，各写一句短的；点进去才讲全 */
    road = roadNow(),
    /** 换 48 组假设也有八成压得住，同样早散要派几辆 */
    steady = r?.sure?.rows.find((x) => x.early === (m?.mine.includes('early') ? EARLY : 0)),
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
          <span class="bit">{small.value ? tiny(m!) : mineText(m!)}，</span>
          <span class="bit">
            {short ? '还剩约 ' : small.value ? '剩约 ' : '能降到约 '}
            <b>{about(m!.own)}</b> 人{short && '，不够'}
          </span>
          {!short && road && <span class="bit lead-road">{road}</span>}
        </p>
      )}
      {/* 手机上地图底下已经有同一个按钮，这里不再放一个 */}
      {!small.value && finale.value !== 'end' && (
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
            {going.value ? '正在派车' : short ? '找一套够的' : easy.value ? '让他们回家' : '排协调会单'}
          </button>
          {can && !short && !easy.value && steady?.buses && steady.buses > BUSES && (
            <button type="button" class="lead-sure" onClick={() => toPage('how')}>
              求稳要 {steady.buses} 辆，约 {Number((steady.yuan! / 1e4).toFixed(1))} 万元
            </button>
          )}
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
