/** 「前面是某几个字的不算」。
 *  正则自带的后行断言，iOS 16.4 以前的 iPhone 不认，源码里只要有一处，整个网页就打不开，所以统一走这里：
 *  从左到右一个位置一个位置地试，效果和后行断言一样 */

/** 看过这个位置前面的话，给出这里该用哪个式子（要带 y 标记）；null 是这个位置不算 */
export type Pick = (before: string) => RegExp | null

const sticky = (re: RegExp) => new RegExp(re.source, re.flags.replace(/[gy]/g, '') + 'y')

/** 前面的话要是以 ban 结尾，就改用 other，没有 other 就跳过。ban 要以 $ 收尾 */
export function unless(ban: RegExp, re: RegExp, other?: RegExp): Pick {
  const a = sticky(re),
    b = other ? sticky(other) : null
  return (before) => (ban.test(before) ? b : a)
}

/** 第一处对得上的 */
export function seek(s: string, pick: Pick, from = 0): RegExpExecArray | null {
  for (let i = from; i <= s.length; i++) {
    const re = pick(s.slice(0, i))
    if (!re) continue
    re.lastIndex = i
    const m = re.exec(s)
    if (m) return m
  }
  return null
}

/** 所有对得上的，互不重叠 */
export function seekAll(s: string, pick: Pick): RegExpExecArray[] {
  const out: RegExpExecArray[] = []
  for (let m = seek(s, pick); m; m = seek(s, pick, m.index + Math.max(1, m[0].length))) out.push(m)
  return out
}

/** 每一处都换掉 */
export function swapAll(s: string, pick: Pick, to: (m: RegExpExecArray) => string): string {
  let out = '',
    done = 0
  for (const m of seekAll(s, pick)) {
    out += s.slice(done, m.index) + to(m)
    done = m.index + m[0].length
  }
  return out + s.slice(done)
}
