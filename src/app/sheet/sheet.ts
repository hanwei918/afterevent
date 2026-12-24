/** 一张 A4 纸：一页协调会单、各岗位的一页、后面的附件，都排成这个样子。
 *  屏幕上画的和打出来的是同一张：尺寸按毫米定死，放不放得下由 heightOf 先算，样式在 ui/doc.css。
 *  改了字号、行高、栏宽，两边要一起改 */

import { cardText, type Card } from './cards.ts'

export interface Block {
  title: string
  /** 表头；没有就不画 */
  head?: string[]
  /** 各栏宽几毫米，加起来正好一行 */
  cols: number[]
  /** 空的格子是留给人填的 */
  rows: string[][]
  /** 表下面的一句话 */
  note?: string
  /** 司机扫码导航，排在表格下面 */
  codes?: { name: string; url: string }[]
  /** 第几栏的字下面画一根条，每行画到多少人；和纸头那把尺子用同一个刻度 */
  bars?: {
    col: number
    to: (number | null)[]
    /** 最坏到多少人，浅色接着画 */ most?: (number | null)[]
  }
  /** 排在上一块的右边 */
  side?: true
  /** 发给观众的短信 */
  sms?: true
  /** 栏多字少的数字表：手机上也照表格摆，别的都改成一条一条往下排 */
  grid?: true
}
/** 纸头那把尺子的一行：多少人，八成情形在哪两个数之间 */
export interface Mark {
  name: string
  n: number
  range?: { low: number; high: number }
  /** 名字右边的小字；有范围的写范围 */
  note?: string
}
export interface Scale {
  none: Mark
  plan?: Mark
  /** 照单做，路上换成高德查来的路况 */
  check?: Mark
  /** 尺子画到多少人，几个人一格 */
  max: number
  step: number
}
export interface Sheet {
  title: string
  /** 岗位名，写最大的字；协调会单和附件没有 */
  post?: string
  /** 几点散场 */
  end: string
  /** 哪天、几点散、多少人：每一页的页眉都写 */
  facts: string
  /** 最要紧的一句，字大一号；附件没有 */
  lead: string
  /** 紧跟着的小字 */
  small?: string
  /** 定稿前还差哪几项：单独一条，框起来 */
  todo?: string
  scale?: Scale
  blocks: Block[]
  /** 纸底的说明 */
  foot: string
  /** 字放大几倍：贴墙的单子字少就写大一点 */
  size?: number
  /** 剪开用的小卡，一页四张；有它就不排别的 */
  cards?: Card[]
  /** 行和行挨紧一点，多放几行 */
  dense?: true
}

/** 一张纸能写字的宽和高，毫米。四边各留 12 */
export const PAPER = { w: 186, h: 273 }
/** 协调会单上，尺子那一栏从哪里开始、多宽 */
export const RULER = { x: 106, w: 58 }
/** 正文一个汉字多宽、一行多高，毫米：10.5 磅，行高 1.38 */
const EM = 3.704,
  LINE = 5.11
/** 说明、表头、纸底的小字是正文的几倍：9.5、9、8.5 磅 */
const NOTE = 9.5 / 10.5,
  THEAD = 9 / 10.5,
  FOOT = 8.5 / 10.5
/** 页眉 */
const TOP = 7
/** 一排放几个二维码、边长多少毫米：能排成一行就排一行，再小就不好扫了 */
export const codeGrid = (n: number): { row: number; side: number } =>
  n <= 4 ? { row: 4, side: 34 } : n === 6 ? { row: 6, side: 26 } : { row: 5, side: 28 }

/** 数和单位、几点和几号车、「剩约多少人」不拆到两行。只在画的时候换成不断行的空格，复制出去的文字不变 */
export const keep = (x: string): string =>
  x.replace(/(\d) (?=\d|[号列人辆班处点月日]|分钟|公里)/g, '$1\u00a0').replace(/剩约 (?=\d)/g, '剩\u2060约\u00a0')
/** 一个字有几个汉字宽。照单子用的那套字体量的，数字都一样宽 */
const wide = (c: string): number =>
  c === '\u2060'
    ? 0
    : /\d/.test(c)
      ? 0.616
      : /[:.,]/.test(c)
        ? 0.23
        : /\s/.test(c)
          ? 0.236
          : c.charCodeAt(0) < 256
            ? 0.7
            : 1
/** 折行时拆不开的一小段：左括号跟着后面的字，逗号句号跟着前面的字，数字连着单位 */
const BIT = /[（「《]*(?:[\w:.,%/+-]+|\S)(?:[\u00a0\u2060](?:[\w:.,%/+-]+|\S))*[，。、；：！？）」》]*|\s/g
/** 一段字在这么宽的地方要几行：照浏览器的规矩，一小段一小段往下放 */
function linesIn(x: string, w: number, size = 1): number {
  const room = w / (EM * size)
  let lines = 0
  // 最后一个换行后面没有字，不另起一行
  for (const y of keep(x).replace(/\n$/, '').split('\n')) {
    let at = 0
    lines++
    for (const bit of y.match(BIT) ?? []) {
      const need = [...bit].reduce((n, c) => n + wide(c), 0)
      // 落在行尾的空格不占地方
      if (at && at + need > room && bit.trim()) {
        lines++
        at = 0
      }
      // 一小段比一行还长，只好拆开
      for (at += need; at > room && bit.trim(); at -= room) lines++
    }
  }
  return lines
}
export const widthOf = (b: Block): number => b.cols.reduce((a, n) => a + n, 0)

/** 一行多高。字下面要画条的，多留 3 毫米 */
export function rowHeight(b: Block, i: number, k = 1, dense = false): number {
  const row = b.rows[i],
    bar = b.bars?.to[i] != null ? b.bars.col : -1
  return (
    Math.max(...row.map((x, j) => linesIn(x, b.cols[j] - 2, k) * LINE * k + (j === bar ? 3 : 0))) + (dense ? 0.95 : 1.9)
  )
}
/** 标题、表头、说明和二维码，不算表里的行 */
export function frameHeight(b: Block, k = 1, dense = false): number {
  const { row, side } = codeGrid(b.codes?.length ?? 0)
  return (
    (dense ? 2.2 : 3.6) +
    5.4 * k +
    1.2 +
    (b.head ? Math.max(...b.head.map((x, i) => linesIn(x, b.cols[i] - 2, THEAD * k))) * 4.4 * k + 1.2 : 0) +
    (b.note ? 0.9 + linesIn(b.note, widthOf(b), NOTE * k) * 4.75 * k : 0) +
    (b.codes?.length ? Math.ceil(b.codes.length / row) * (side + 9) : 0)
  )
}
export const blockHeight = (b: Block, k = 1, dense = false): number =>
  frameHeight(b, k, dense) + b.rows.reduce((n, _, i) => n + rowHeight(b, i, k, dense), 0)

/** 这一页大约多高，毫米 */
export function heightOf(x: Sheet): number {
  const k = x.size ?? 1,
    // 协调会单的结论写在尺子左边，窄一些
    w = x.scale ? RULER.x - 8 : PAPER.w,
    say =
      (x.lead ? linesIn(x.lead, w, (13 / 10.5) * k) * 6.5 * k + 1.2 : 0) +
      (x.small ? linesIn(x.small, w, NOTE * k) * 4.75 * k + 0.8 : 0),
    head = x.post ? 15.3 + say : x.scale ? Math.max(25 + say, x.scale.plan ? (x.scale.check ? 47 : 38) : 27) : say
  // 并排的两块，高的那块算数
  let all = x.todo ? 9 * k : 0,
    last = 0
  for (const b of x.blocks) {
    const h = blockHeight(b, k, x.dense)
    if (b.side) {
      all += Math.max(0, h - last)
      last = Math.max(h, last)
    } else {
      all += h
      last = h
    }
  }
  return TOP + head + all + (x.foot ? 2.5 + linesIn(x.foot, PAPER.w, FOOT) * 4.2 : 0)
}
export const fits = (x: Sheet): boolean => heightOf(x) <= PAPER.h
/** 放不下先把行挨紧，再不行字小一点；最小 9 磅，黑白打印机印出来也看得清 */
export const squeeze = (x: Sheet): Sheet =>
  fits(x)
    ? x
    : ([undefined, 0.96, 0.92].map((size): Sheet => ({ ...x, dense: true, ...(size && { size }) })).find(fits) ?? {
        ...x,
        dense: true,
        size: 0.86,
      })
/** 「12,600」「约 9,950 人」「次日 00:10」「12 月 24 日前」「现场指挥电话」这样的短格子都在一行里 */
const BRIEF = /^((约 )?[\d:,]+( 人)?|次日 [\d:]+|\d+ 月 \d+ 日前?|[\u4e00-\u9fa5]{2,6})$/
const whole = (x: Sheet): boolean =>
  x.blocks.every((b) =>
    b.rows.every((row) => row.every((y, i) => !BRIEF.test(y) || linesIn(y, b.cols[i] - 2, x.size) === 1)),
  )
/** 字少的单子把字放大，贴在墙上站远一点也看得见。放大到数字要折行就不好看了 */
export const enlarge = (x: Sheet): Sheet =>
  [1.35, 1.25, 1.15, 1.08].map((size): Sheet => ({ ...x, size })).find((y) => fits(y) && whole(y)) ?? x

/** 这一行剩下的地方放不下，又高得不值得整行挪走：从段落、顿号后面断成两截。
 *  后一截到下一页接着写，前两格（几点、谁）重写一遍。断不好就不断 */
function halve(b: Block, i: number, room: number, dense: boolean): [string[], string[]] | null {
  const row = b.rows[i],
    tall = row.map((x, k) => linesIn(x, b.cols[k] - 2)),
    all = Math.max(...tall),
    j = tall.indexOf(all),
    max = Math.min(Math.floor((room - (dense ? 0.95 : 1.9)) / LINE), all - 3)
  if (b.sms || max < 3 || tall.some((n, k) => k !== j && n > max)) return null
  let to = 0,
    para = 0
  for (const m of row[j].matchAll(/\n|[、；。](?![）」\n])/g)) {
    const end = m.index! + 1,
      n = linesIn(row[j].slice(0, end), b.cols[j] - 2)
    if (n > max) break
    if (n >= 3) to = end
    if (n >= Math.max(3, max / 2) && m[0] === '\n') para = end
  }
  // 能断在一句话说完的地方就断在那里
  to = para || to
  return to
    ? [
        row.map((x, k) => (k === j ? x.slice(0, to).trimEnd() : x)),
        row.map((x, k) => (k === j ? x.slice(to) : k < 2 ? x : '')),
      ]
    : null
}

/** 几块排成几页。太高的一行才拆开；标题至少带着两行走，接到下一页的表重写标题和表头 */
export function paginate(blocks: Block[], page: Omit<Sheet, 'blocks'>): Sheet[] {
  const room = PAPER.h - heightOf({ ...page, blocks: [] }),
    dense = !!page.dense,
    out: Block[][] = [[]]
  let left = room
  const next = () => {
    out.push([])
    left = room
  }
  for (const x of blocks) {
    const b = { ...x, rows: [...x.rows] },
      foot = frameHeight(b, 1, dense) - frameHeight({ ...b, note: undefined, codes: undefined }, 1, dense)
    let from = 0,
      head = { ...b, note: undefined, codes: undefined }
    while (from < b.rows.length) {
      const top = frameHeight(head, 1, dense)
      let to = from,
        h = top,
        cut = false
      while (to < b.rows.length) {
        // 最后一行要连同下面的说明、二维码一起放得下
        const more = rowHeight(b, to, 1, dense) + (to === b.rows.length - 1 ? foot : 0)
        if (h + more > left) {
          const two = halve(b, to, left - h, dense)
          if (two) {
            b.rows.splice(to, 1, ...two)
            h += rowHeight(b, to, 1, dense)
            to++
            cut = true
          }
          break
        }
        h += more
        to++
      }
      const rest = b.rows.length - to
      // 只放得下一行、或者只剩一行孤零零到下一页，都往后挪
      if (rest && !cut && to - from < Math.min(2, b.rows.length - from) && out[out.length - 1].length) {
        next()
        continue
      }
      if (rest === 1 && !cut && to - from > 2) to--
      to = Math.max(to, from + 1)
      const done = to === b.rows.length
      out[out.length - 1].push({
        ...(done ? { ...head, note: b.note, codes: b.codes } : head),
        rows: b.rows.slice(from, to),
      })
      left -= h
      from = to
      head = { ...head, title: `${b.title}（接上页）` }
      if (!done) next()
    }
  }
  return out.filter((x) => x.length).map((x) => ({ ...page, blocks: x }))
}

/** 复制到微信群里的文字版 */
export const sheetText = (x: Sheet): string =>
  [
    x.title,
    x.facts,
    ...(x.lead ? [x.lead] : []),
    ...(x.small ? [x.small] : []),
    ...(x.todo ? [x.todo] : []),
    ...(x.cards ?? []).flatMap((c) => ['', cardText(c)]),
    ...x.blocks.flatMap((b) => [
      '',
      b.title,
      ...(b.grid && b.head ? [b.head.join('　')] : []),
      ...b.rows.map((row) => row.filter(Boolean).join('　')),
      ...(b.note ? [b.note] : []),
      // 纸上是码，发到群里是能点开的链接
      ...(b.codes ?? []).map((y) => `${y.name}　${y.url}`),
    ]),
    ...(x.foot ? ['', x.foot] : []),
  ].join('\n')
