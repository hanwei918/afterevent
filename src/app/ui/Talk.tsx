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

/** 第二句从哪儿开始：只摊开第一句，别的收着 */
const second = TURNS.findIndex((x, i) => i > 0 && x.who === 'user'),
  NEXT = second < 0 ? TURNS.length : second

const List = ({ xs }: { xs: Turn[] }) => (
  <ol>
    {xs.map((x, i) => (
      <li key={i} class={`is-${x.who}${x.by === 'ours' ? ' is-ours' : ''}`}>
        {x.who === 'tool' ? (
          <>
            <b>{x.by === 'amap' ? '高德' : '引擎'}</b>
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
)

export function Talk() {
  const asked = TURNS.filter((x) => x.who === 'user').length
  return (
    <section id="talk">
      <h2>AI 助手怎么用</h2>
      <dl class="talk-who">
        <div>
          <dt>大模型</dt>
          <dd>听懂问题，挑工具，把结果说成一句话</dd>
        </div>
        <div>
          <dt>高德官方 MCP</dt>
          <dd>地点在哪、怎么坐车、此刻路况</dd>
        </div>
        <div>
          <dt>胡不归 MCP</dt>
          <dd>18 个工具，人数、时刻、派几辆车都由推演引擎算</dd>
        </div>
      </dl>
      <p>
        两套 MCP 装进同一个助手，真问过 {asked} 句：高德官方的查了 {count('amap')} 次，我们的查了 {count('ours')} 次。
      </p>
      <div class="talk">
        <List xs={TURNS.slice(0, NEXT)} />
        <p class="note">
          两边差在哪，没有逐段查清，多半是换乘时间留得不一样。鸟巢 10 个片区这样倒推，高德最多早 12 分钟，一律照早的写。
        </p>
        {NEXT < TURNS.length && (
          <details>
            <summary>另外 {asked - 1} 句是怎么问、怎么查的</summary>
            <List xs={TURNS.slice(NEXT)} />
          </details>
        )}
      </div>
      <p class="note">
        {dateText(log.day)} {log.at}{' '}
        问的。人数和时刻是仿真估算；高德返回的内容不存，这里只写它答了什么、答不了什么。这一页右上角的提问框默认用内置的指令理解，没有调用大模型；在下面填上大模型接口就换成大模型，两种情况下数字都来自推演引擎。
      </p>
    </section>
  )
}
