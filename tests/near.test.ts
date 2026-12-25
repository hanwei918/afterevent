import { beforeAll, describe, expect, it } from 'vitest'
import { doors } from '../src/app/live/doors.ts'
import { gateAt } from '../src/app/analysis/flow.ts'
import { angleFor, hit, type Box } from '../src/app/map/angle.ts'
import { lens, type Camera } from '../src/app/map/camera.ts'
import { hallOf, lastsOf, metersOf, wayOf, type Last, type Scene } from '../src/app/map/gate.ts'
import type { Pt } from '../src/app/map/geo.ts'
import { fixedOn, hungAt, knobOf, signsAt, stayText, within } from '../src/app/map/near.ts'
import { about } from '../src/app/text/text.ts'
import { clock as hm } from '../src/engine/network.ts'
import { at, model, nightAt, sceneAt, type Night } from './crowd.ts'

/** 量字宽只要一个大概：一个字算 16 像素 */
const pen = { font: '', measureText: (t: string) => ({ width: t.length * 16 }) } as unknown as CanvasRenderingContext2D

describe('站牌上写什么', () => {
  let n: Night, s: Scene, lasts: Last[][]
  beforeAll(async () => {
    n = await nightAt('birdnest')
    s = sceneAt(n)
    lasts = n.f.gates.map((g) => lastsOf(model.network(n.s), n.f, g.station))
  }, 60000)
  const signs = (t: number, whole = false) => signsAt(s, n.f, n.v, model.network(n.s), lasts, t, whole)
  const texts = (x: { notes: { text: string }[] }) => x.notes.map((y) => y.text)

  it('排得最长的时候：写排队的人数、队伍多长、下一个要开走的末班', () => {
    const k = n.v.gates.reduce((m, g, i, a) => (g.peak > a[m].peak ? i : m), 0),
      t = n.v.gates[k].peakAt,
      x = signs(t)[k],
      { queue } = gateAt(n.f, n.f.gates[k], t)
    expect(x.name).toBe('奥林匹克公园')
    expect(x.count).toBe(`排队约 ${about(queue)} 人`)
    expect(x.tone).toBe('ink')
    expect(texts(x)).toContain(`队伍排出约 ${about(metersOf(s.doors[k], queue))} 米`)
    expect(texts(x).some((y) => /^本站往.+末班 \d\d?:\d\d$/.test(y))).toBe(true)
    expect(x.lines.length).toBeGreaterThan(1)
  })
  it('请高德找到了真站口，牌子写清是哪个口；没找到的站、别的场馆的口，还照原来的写', () => {
    const names = () => signs(n.s.end + 30).map((x) => x.name),
      plain = names(),
      // 口是编的
      of = { 奥林匹克公园: { main: 'A 东口', next: 'B 西口' } }
    doors.value = { venue: 'birdnest', at: 1200, of }
    expect(names()).toEqual(plain.map((x) => (x === '奥林匹克公园' ? '奥林匹克公园 A 东口' : x)))
    doors.value = { venue: 'guoti', at: 1200, of }
    expect(names()).toEqual(plain)
    doors.value = null
  })
  it('末班开走以后：写没走成的人数，变成红的，说清哪个方向几点开走的', () => {
    const t = n.f.t0 + n.f.noTrain.length - 1,
      xs = signs(t),
      k = n.f.gates.reduce((m, g, i, a) => (g.lost.at(-1)! > a[m].lost.at(-1)! ? i : m), 0),
      lost = n.f.gates[k].lost.at(-1)!,
      first = lasts[k][0]
    expect(xs[k].name).toBe('奥体中心')
    expect(xs[k].count).toBe(`约 ${about(lost)} 人没走成`)
    expect(xs[k].tone).toBe('lost')
    expect(texts(xs[k])).toContain(`本站往瀛海末班 ${hm(first.dep)} 已开走`)
    // 最该突出的就是它
    expect(Math.max(...xs.map((x) => x.size))).toBe(xs[k].size)
  })
  it('看整夜时只说没走成的，不说几点开走了', () => {
    const xs = signs(0, true)
    n.f.gates.forEach((g, k) => {
      const lost = g.lost.at(-1)!
      expect(xs[k].count).toBe(lost >= 10 ? `约 ${about(lost)} 人没走成` : '')
      expect(texts(xs[k]).join()).not.toContain('已开走')
    })
  })
  it('一整夜的牌子，人数都是流水里的那个数，没有一句带小数', () => {
    for (let t = n.s.end; t < n.f.t0 + n.f.noTrain.length; t += 7)
      signs(t).forEach((x, k) => {
        const g = gateAt(n.f, n.f.gates[k], t),
          all = [x.count, ...texts(x)].join('，')
        for (const m of all.matchAll(/(排队|站台上|路上)约 ([\d,]+) 人/g))
          expect(m[2]).toBe(about({ 排队: g.queue, 站台上: g.platform, 路上: g.coming }[m[1]]!))
        for (const m of all.matchAll(/约 ([\d,]+) 人没走成/g)) expect(m[1]).toBe(about(g.lost))
        expect(all).not.toMatch(/\d\.\d|NaN|undefined|Infinity/)
      })
  })
  it('接驳车：写等车的人和每趟坐多少人，整夜写一共送走多少', async () => {
    const p = await nightAt('birdnest', { buses: 30 }),
      c = sceneAt(p, {
        way: wayOf([
          [170, 0],
          [260, 0],
        ] as Pt[]),
        walk: 6,
      }),
      net = model.network(p.s),
      last = p.f.gates.map((g) => lastsOf(net, p.f, g.station)),
      runs = p.v.shuttle!.runs,
      each = Math.round(p.v.shuttle!.riders / runs.length),
      now = signsAt(c, p.f, p.v, net, last, runs[4].dep, false).at(-1)!,
      all = signsAt(c, p.f, p.v, net, last, 0, true).at(-1)!
    expect(now.name).toBe('接驳车')
    expect(now.tone).toBe('bus')
    expect(now.count).toMatch(/^(等车约 [\d,]+ 人|已开走 \d+ 趟)$/)
    expect(texts(now)).toEqual([`每趟约 ${each} 人`])
    expect(all.count).toBe(`送走约 ${about(p.v.shuttle!.riders)} 人`)
    expect(texts(all)).toEqual([`共 ${runs.length} 趟，每趟约 ${each} 人`])
  }, 60000)
  it('出来就没车的人，不到十个就不提', () => {
    expect(stayText(9.9)).toBe('')
    expect(stayText(1351)).toBe('约 1,350 人出来就没车了')
  })
})

describe('场馆的牌子和按钮', () => {
  const W = 1384,
    H = 632,
    hall = hallOf('birdnest'),
    where = at('birdnest'),
    look = (busy: Box[]) => {
      const { cam } = angleFor({
        at: where,
        hall,
        doors: [
          {
            way: wayOf([
              [0, 165],
              [0, 900],
            ] as Pt[]),
            weight: 1000,
          },
        ],
        w: W,
        h: H,
        busy,
        curb: null,
      })
      return { cam, f: fixedOn(pen, cam, where, hall, '鸟巢', '', busy) }
    },
    inside = ([l, t, r, b]: Box) => l >= 0 && t >= 0 && r <= W && b <= H

  it('写在看台上方；上方有标题就写在下面；都不出画面', () => {
    const { cam, f } = look([])
    expect(f.tag[3]).toBeLessThanOrEqual(f.hall[1])
    expect(inside(f.tag)).toBe(true)
    const low = fixedOn(pen, cam, where, hall, '鸟巢', '', [f.tag])
    expect(low.tag[1]).toBeGreaterThan(f.hall[1])
    expect(inside(low.tag)).toBe(true)
  })
  it('有人出来就没车时多一行，牌子跟着高一截', () => {
    const { cam, f } = look([]),
      more = fixedOn(pen, cam, where, hall, '鸟巢', '约 1,350 人出来就没车了', [])
    expect(more.tag[3] - more.tag[1]).toBeGreaterThan(f.tag[3] - f.tag[1])
    expect(more.tag[2] - more.tag[0]).toBeGreaterThan(f.tag[2] - f.tag[0])
    expect(more.name).toBe(f.name)
  })
  it('指北针不压标题、问答框和看台', () => {
    const { cam } = look([]),
      busy: Box[] = [[1040, 20, 1360, 60]],
      f = fixedOn(pen, cam, where, hall, '鸟巢', '', busy),
      [x, y] = f.north
    for (const q of [...busy, f.tag, f.hall]) expect(hit([x - 14, y - 20, x + 14, y + 20], q)).toBe(false)
  })
  it('整块挪过去，按钮正好落在说好的地方，大小不变', () => {
    const { f } = look([]),
      g = hungAt(f, [500, 200])
    expect(knobOf(g)).toEqual([500, 200])
    expect(g.tag[2] - g.tag[0]).toBeCloseTo(f.tag[2] - f.tag[0], 9)
    expect(g.tag[3] - g.tag[1]).toBeCloseTo(f.tag[3] - f.tag[1], 9)
    expect(hungAt(f, knobOf(f))).toEqual(f)
  })
})

describe('在不在轮廓里面', () => {
  it('和挨个算的一样，边上一像素不较真', () => {
    const c: Camera = { x: 0, y: 0, k: 1, pitch: 0, rot: 0, dist: 1, w: 400, h: 300 },
      shape = Array.from({ length: 40 }, (_, i): Pt => {
        const a = (i / 40) * Math.PI * 2
        return [200 + 120 * Math.cos(a), 150 + 60 * Math.sin(a)]
      }),
      has = within(shape)
    expect(lens(c)(0, 0).slice(0, 2)).toEqual([200, 150])
    for (let x = 60; x < 340; x += 7)
      for (let y = 70; y < 230; y += 5) {
        const r = Math.hypot((x - 200) / 120, (y - 150) / 60)
        if (r < 0.95) expect(has(x, y), `${x},${y}`).toBe(true)
        if (r > 1.03) expect(has(x, y), `${x},${y}`).toBe(false)
      }
  })
  it('没有轮廓时谁都不在里面', () => {
    expect(within([])(10, 10)).toBe(false)
  })
})
