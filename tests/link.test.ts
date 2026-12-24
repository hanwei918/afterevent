import { describe, expect, it } from 'vitest'
import { fromHash, toHash } from '../src/app/state/link.ts'
import { DEFAULTS, typical, withLine, type Scenario } from '../src/app/state/scenario.ts'
import { makeContext } from '../src/node/context.ts'

const { packs } = makeContext({}).model,
  nest = { ...DEFAULTS, venue: 'birdnest', ...typical(packs.venues[0]) } as Scenario,
  names = packs.networks[nest.service].lines.map((l) => l.n),
  all = (m: number): Scenario => ({ ...nest, extend: Object.fromEntries(names.map((n) => [n, m])) }),
  write = (s: Scenario) => decodeURIComponent(toHash(s, packs.venues, packs.networks)),
  read = (h: string) => fromHash(`#${h}`, packs)!

describe('网址里的「全线」', () => {
  it('每条线都延一样久，只写「全线」，读回来一条不少', () => {
    expect(names.length).toBeGreaterThan(20)
    expect(write(all(30))).toBe('extend=全线-30')
    expect(read('extend=全线-30').extend).toEqual(all(30).extend)
    expect(read('extend=全线-30').oneWay).toBeUndefined()
  })
  it('有几条不一样：延得更久的、只延一头的、不延的，都跟在后面', () => {
    const s = [
      ['8号线', 60],
      ['10号线', 30, 1],
      ['5号线', 0],
    ].reduce((x, [n, m, dir]) => ({ ...x, ...withLine(x, n as string, m as number, dir as number) }), all(30))
    const h = write(s)
    expect(h.startsWith('extend=全线-30,')).toBe(true)
    expect(h.split(',').slice(1).sort()).toEqual(['10号线-30-1', '5号线-0', '8号线-60'])
    expect(read(h)).toMatchObject({ extend: s.extend, oneWay: { '10号线': 1 } })
    expect(read(h).extend).not.toHaveProperty('5号线')
  })
  it('只延几条线，写法和以前一样', () => {
    const s = { ...nest, extend: { '8号线': 30, '10号线': 30 } }
    expect(write(s)).toBe('extend=8号线-30,10号线-30')
    expect(write(nest)).toBe('')
  })
  it('以前那种把每条线都写一遍的网址照样读得懂，再写出来就短了', () => {
    const old = `extend=${names.map((n) => `${n}-30`).join(',')}`
    // 不告诉它有哪些线，写出来就是以前的样子
    expect(decodeURIComponent(toHash(all(30), packs.venues))).toBe(old)
    expect(read(old).extend).toEqual(all(30).extend)
    expect(write({ ...nest, ...read(old) })).toBe('extend=全线-30')
  })
  it('平日那张表也认；分钟写得离谱就不要', () => {
    const s = { ...all(45), service: 'weekday' } as Scenario
    expect(read(write(s))).toMatchObject({ service: 'weekday', extend: s.extend })
    expect(read('extend=全线-999').extend).toEqual({})
    expect(read('extend=全线-0').extend).toEqual({})
  })
})
