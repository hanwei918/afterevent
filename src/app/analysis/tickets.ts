/** 贴进来的售票分布：每行一个区，写百分比、小数或张数。张数常从表格里复制，带千位逗号也认。
 *  say 是要给人看的一句。写法对不上、加起来超过 100% 的不猜，tickets 空着，原来的分布不动 */
export interface Parsed {
  tickets?: Record<string, number>
  miss: string[]
  say?: string
}
export function parseTickets(text: string, zones: string[]): Parsed {
  const out: Record<string, number> = {},
    miss: string[] = [],
    all: { x: number; unit: 'share' | 'count' | '' }[] = []
  // 全角的数字和符号先换成半角
  for (const raw of text.normalize('NFKC').split(/[\n;]/)) {
    // 从表格里连「合计」一起复制来的，那一行不算
    if (/^[\s"|]*(合计|总计|共计|小计|总数|总共)/.test(raw)) continue
    // 「38% 朝阳」这样数写在前面的，翻过来再认，免得错开一格
    const l = /^\s*[\d.]+\s*%/.test(raw) ? raw.replace(/([\d.]+)\s*%\s*([\u4e00-\u9fa5]+)/g, '$2 $1%,') : raw
    let any = false
    // 一行写几个区也认：「朝阳 38%，海淀 22%」
    for (const m of l.matchAll(/([\u4e00-\u9fa5]+)[\s,:]*(\d[\d.,]*|\.\d+)\s*(%|万|千|张)?/g)) {
      const x = Number(m[2].replace(/,/g, '')) * (m[3] === '万' ? 10000 : m[3] === '千' ? 1000 : 1)
      if (!Number.isFinite(x)) continue
      any = true
      all.push({ x, unit: m[3] === '%' ? 'share' : m[3] ? 'count' : '' })
      const d = zones.find((z) => z === m[1] || z === `${m[1]}区`)
      if (d) out[d] = (out[d] ?? 0) + x
      else miss.push(m[1])
    }
    if (!any && l.trim()) miss.push(l.trim())
  }
  const total = all.reduce((a, b) => a + b.x, 0),
    sum = Object.values(out).reduce((a, b) => a + b, 0),
    shares = all.filter((a) => a.unit === 'share').length,
    counts = all.some((a) => a.unit === 'count')
  const whole = (x: number) => +x.toFixed(1)
  if (!(sum > 0)) return { miss }
  if (shares && shares < all.length) return { miss, say: '有的带百分号，有的没带，请统一。' }
  /** 按 k 折算；加起来略多于 1 的是四舍五入，摊回 1 */
  const done = (k: number, say?: string): Parsed => ({
    tickets: Object.fromEntries(Object.entries(out).map(([d, y]) => [d, y * (sum * k > 1 ? 1 / sum : k)])),
    miss,
    ...(say && { say }),
  })
  const over = (percent: number): Parsed => ({ miss, say: `加起来是 ${whole(percent)}%，请检查。` })
  if (shares) return total > 101 ? over(total) : done(0.01)
  // 都不到 1 的是小数：0.38 就是 38%
  if (!counts && all.every((a) => a.x <= 1) && (total <= 1.05 || all.some((a) => a.x % 1)))
    return total > 1.05 ? over(total * 100) : done(1)
  // 没写单位：加起来不到 100 的是百分比，超过的是张数，按总数折算
  if (!counts && total <= 100.5) return done(0.01)
  // 几个数都不大，也可能是漏了百分号
  return done(
    1 / sum,
    !counts && all.every((a) => a.x <= 100) ? `没写百分号，按张数算的，一共 ${whole(total)} 张。` : '',
  )
}
