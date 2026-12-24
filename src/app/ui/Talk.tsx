/** 高德官方 MCP 和我们的 MCP 装进同一个助手里，真问过一遍的记录。
 *  谁查的、查到什么、助手怎么答，按先后排成一份记录。高德返回的原话和数不存，只写查到了哪一类东西 */
import log from '../../../data/app/talk.json'
import { dateText } from '../text/text.ts'

interface Turn {
  who: 'user' | 'tool' | 'assistant'
  by?: 'amap' | 'ours'
  tool?: string
  name?: string
  found?: string
  say?: string
}
const TURNS = log.turns as Turn[]
const count = (by: Turn['by']) => TURNS.filter((x) => x.by === by).length

export function Talk() {
  const asked = TURNS.filter((x) => x.who === 'user').length
  return (
    <details class="talk">
      <summary>
        <b>两套 MCP 装进同一个助手，真问过 {asked} 句</b>
        <span>
          高德官方的查了 {count('amap')} 次，我们的查了 {count('ours')} 次。点开看每一步是谁答的。
        </span>
      </summary>
      <ol>
        {TURNS.map((x, i) => (
          <li key={i} class={`is-${x.who}${x.by === 'ours' ? ' is-ours' : ''}`}>
            {x.who === 'tool' ? (
              <>
                <b>{x.by === 'amap' ? '高德' : '散场'}</b>
                <p>
                  {x.name}
                  <small>{x.tool}</small>
                  <span>{x.found}</span>
                </p>
              </>
            ) : (
              <>
                <b>{x.who === 'user' ? '问' : '答'}</b>
                <p>{x.say}</p>
              </>
            )}
          </li>
        ))}
      </ol>
      <p class="note">
        {dateText(log.day)} {log.at} 问的。人数和时刻是仿真估算；高德返回的内容不存，这里只写它答了什么、答不了什么。
      </p>
    </details>
  )
}
