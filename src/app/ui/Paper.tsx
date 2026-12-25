/** 一张 A4 纸。屏幕上和打出来是同一份：排得下排不下由 sheet.ts 算，样子在 doc.css */
import qrcode from 'qrcode-generator'
import { about, gap } from '../text/text.ts'
import { codeGrid, keep, widthOf, type Block, type Mark, type Scale, type Sheet } from '../sheet/sheet.ts'

const kept = new Map<string, string>()
/** 二维码画成一条路径：打印时放多大都不糊 */
function qr(url: string): string {
  const had = kept.get(url)
  if (had) return had
  const q = qrcode(0, 'M')
  q.addData(url)
  q.make()
  const svg = q.createSvgTag({ scalable: true, margin: 0 })
  kept.set(url, svg)
  return svg
}

const pct = (n: number, s: Scale) => `${Math.min(100, (n / s.max) * 100)}%`

/** 纸头的尺子：空心的是不做安排，实心的是照单做，细一点的是照单做、路上换成高德的路况，细线是八成情形 */
function Ruler({ s }: { s: Scale }) {
  const row = (m: Mark, kind: 'none' | 'plan' | 'check') => (
    <div class={`sc is-${kind}`}>
      <p>
        <b>{m.name}</b>
        {m.range ? `八成情形 ${about(m.range.low)} 到 ${about(m.range.high)}` : m.note}
      </p>
      <div class="sc-bar">
        <i style={{ width: pct(m.n, s) }} />
        {(kind === 'plan' || !s.plan) && <hr style={{ left: pct(m.n, s) }} />}
        {m.range && (
          <u style={{ left: pct(m.range.low, s), right: `calc(100% - ${pct(Math.min(s.max, m.range.high), s)})` }} />
        )}
      </div>
    </div>
  )
  return (
    <div class="a4-scale" aria-hidden="true">
      {row(s.none, 'none')}
      {s.plan && row(s.plan, 'plan')}
      {s.check && row(s.check, 'check')}
      <div class="sc-axis">
        {Array.from({ length: Math.round(s.max / s.step) + 1 }, (_, i) => (
          <span key={i} style={{ left: pct(i * s.step, s) }}>
            {(i * s.step).toLocaleString('zh-CN')}
            {i ? '' : ' 人'}
          </span>
        ))}
      </div>
    </div>
  )
}

/** 不批多出来的那一截：从照单做的人数画到不批的人数；最坏的那一截浅色接着画。照单做的那条线只画在条上，不从字中间穿过去。
 *  手机上尺子不在旁边，另画一条底线，线下写照单做剩多少人，不然红条悬在半空 */
function Bar({ to, most, s }: { to: number; most?: number | null; s: Scale }) {
  const at = (s.plan ?? s.none).n,
    /** 条画到哪儿为止 */
    far = Math.max(to, most ?? 0)
  return (
    <span class="a4-bar">
      <hr style={{ left: pct(at, s) }} />
      {most != null && most > to && (
        <i class="is-most" style={{ left: pct(to, s), right: `calc(100% - ${pct(most, s)})` }} />
      )}
      <i
        class={to < at ? 'is-less' : ''}
        style={{ left: pct(Math.min(at, to), s), right: `calc(100% - ${pct(Math.max(at, to), s)})` }}
      />
      {/* 纸上：线左边写照单做剩多少，条尾写多出多少人，不用回头去找尺子 */}
      <em class="is-from" style={{ right: `calc(100% - ${pct(at, s)})` }}>
        {about(at)}
      </em>
      {to > at && (
        <em
          class={far > 0.76 * s.max ? 'is-in' : ''}
          style={far > 0.76 * s.max ? { right: `calc(100% - ${pct(to, s)})` } : { left: pct(far, s) }}
        >
          +{gap(at, to).toLocaleString('zh-CN')}
        </em>
      )}
      {/* 右边放不下就写到线的左边 */}
      <small style={at > s.max / 2 ? { right: `calc(100% - ${pct(at, s)})` } : { left: pct(at, s) }}>
        {s.plan ? '照单做' : '不做安排'}约 {about(at)} 人
      </small>
    </span>
  )
}

/** 手机上表头收起来，这两格前面写一个短名字 */
const SHORT: Record<string, string> = { 最晚: '最晚', 不批会怎样: '不批' }
function Part({ b, s, wait }: { b: Block; s?: Scale; wait?: string }) {
  const w = widthOf(b),
    to = b.bars?.to ?? [],
    most = b.bars?.most ?? [],
    /** 列太多，手机上一行摆不下：一个去处一块，每格自己带上名字 */
    wide = !!b.grid && b.cols.length >= 6
  return (
    <section
      class={`a4-b${b.grid ? ' is-grid' : ''}${wide ? ' is-wide' : ''}${b.side ? ' is-side' : ''}${b.sms ? ' sms' : ''}`}
      style={{ width: `${w}mm` }}
    >
      <h3>{b.title}</h3>
      <table>
        <colgroup>
          {b.cols.map((x, i) => (
            <col key={i} style={{ width: `${(x / w) * 100}%` }} />
          ))}
        </colgroup>
        {b.head && (
          <thead>
            <tr>
              {b.head.map((x, i) => (
                <th key={i} scope="col">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {b.rows.map((row, i) => (
            <tr key={i}>
              {row.map((x, j) => (
                <td
                  key={j}
                  data-say={x ? SHORT[b.head?.[j] ?? ''] : undefined}
                  data-th={wide && x ? b.head?.[j] : undefined}
                  class={
                    b.head?.[j] === '签字'
                      ? 'is-sign'
                      : // 期限和上一行一样的，纸上写「同上」
                        b.head?.[j] === '最晚' && x === b.rows[i - 1]?.[j]
                        ? 'is-again'
                        : /^[\d:, 约]*( 分钟| 人)?$/.test(x)
                          ? 'is-short'
                          : undefined
                  }
                >
                  <span>{keep(x)}</span>
                  {!x && wait && b.head?.[j] === '不批会怎样' && <em class="a4-due no-print">正在算</em>}
                  {s && b.bars?.col === j && to[i] != null && <Bar to={to[i]!} most={most[i]} s={s} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {b.note && <p class="a4-note note">{keep(b.note)}</p>}
      {b.codes && (
        <div
          class="a4-codes codes"
          style={{ '--row': codeGrid(b.codes.length).row, '--qr': `${codeGrid(b.codes.length).side}mm` }}
        >
          {b.codes.map((x) => (
            // 纸上扫，手机上直接点
            <a key={x.url} href={x.url} target="_blank" rel="noreferrer">
              <span role="img" aria-label={`去${x.name}的导航码`} dangerouslySetInnerHTML={{ __html: qr(x.url) }} />
              {x.name}
            </a>
          ))}
        </div>
      )}
    </section>
  )
}

/** 句子里的人数写大一号 */
const loud = (x: string) => x.split(/(约 [\d,]+ 人)/).map((y, i) => (i % 2 ? <b key={i}>{y}</b> : y))

export function Paper({ x, no, of, wait }: { x: Sheet; no: number; of: number; wait?: string }) {
  /** 并排的两块装在一行里 */
  const rows = x.blocks.reduce<Block[][]>(
    (a, b) => (b.side ? [...a.slice(0, -1), [...a[a.length - 1], b]] : [...a, [b]]),
    [],
  )
  if (x.cards)
    return (
      <div class="a4 a4-cards">
        {x.cards.map((c) => (
          <section key={c.at} class="card">
            <p class="card-top">
              <span>{x.facts}</span>
              <span>{c.crew}</span>
            </p>
            <h3>
              <i>{c.id}</i>
              {c.at}
            </h3>
            {/* 夜里举着看：最大的是要说的话 */}
            <div class="card-say">
              {c.say.map((y) => (
                <p key={y}>{keep(y)}</p>
              ))}
            </div>
            <dl>
              {c.rows.map(([k, y], i) => (
                <div key={i} class={/末班$|最后一班/.test(y) ? 'is-last' : undefined}>
                  <dt>{k}</dt>
                  <dd>{keep(y)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    )
  return (
    <div class={`a4${x.dense ? ' is-dense' : ''}`} style={{ '--k': x.size ?? 1 }}>
      <p class="a4-top">
        <span>{x.facts}</span>
        <span>
          第 {no} 页，共 {of} 页
        </span>
      </p>
      {wait && <p class="a4-wait print-only">打印时{wait}还没算完，请重印这一页。</p>}
      {x.scale ? (
        <div class="a4-head">
          <div>
            <h2>{x.title}</h2>
            <p class="a4-end">{x.end} 散场</p>
            <p class="a4-lead">{loud(x.lead)}</p>
            {x.small && <p class="a4-small">{x.small}</p>}
          </div>
          <Ruler s={x.scale} />
        </div>
      ) : (
        x.post && (
          <div class="a4-post">
            <h2>{x.post}</h2>
            <p class="a4-end">{x.end} 散场</p>
            <p class="a4-lead">{x.lead}</p>
            {x.small && <p class="a4-small">{x.small}</p>}
          </div>
        )
      )}
      {x.todo && <p class="a4-todo">{x.todo}</p>}
      {rows.map((bs) =>
        bs.length > 1 ? (
          <div key={bs[0].title} class="a4-pair">
            {bs.map((b) => (
              <Part key={b.title} b={b} s={x.scale} wait={wait} />
            ))}
          </div>
        ) : (
          <Part key={bs[0].title} b={bs[0]} s={x.scale} wait={wait} />
        ),
      )}
      {x.foot && <p class="a4-foot">{x.foot}</p>}
    </div>
  )
}
