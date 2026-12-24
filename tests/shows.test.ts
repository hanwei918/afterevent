import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeContext } from '../src/node/context.ts'
import { fromHash, NAME_MAX, nameOf, toHash } from '../src/app/state/link.ts'
import { firstText, overOf, sorted, tableOf } from '../src/app/analysis/season.ts'
import { dayOf, readRows, timeOf } from '../src/app/state/paste.ts'
import type { Scenario } from '../src/app/state/scenario.ts'
import type { Show } from '../src/app/state/shows.ts'

const { packs } = makeContext({}).model
async function open() {
  vi.resetModules()
  const store = await import('../src/app/state/store.ts'),
    shows = await import('../src/app/state/shows.ts')
  store.packs.value = packs
  store.scenario.value = fromHash('#n=50000', packs) as Scenario
  return { ...store, ...shows }
}

describe('我的场次', () => {
  const box = new Map<string, string>()
  beforeEach(() => {
    box.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => box.get(k) ?? null,
      setItem: (k: string, x: string) => void box.set(k, x),
    })
  })
  it('名字写进网址再读回来，太长的截断，换行和控制字符去掉', () => {
    expect(nameOf('  春天\n巡演\u0000 ')).toBe('春天 巡演')
    expect([...nameOf('好'.repeat(50))!]).toHaveLength(NAME_MAX)
    expect(nameOf(' \n')).toBeUndefined()
    const s = { ...fromHash('#n=50000', packs), name: 'A&B=<巡演>' } as Scenario,
      h = toHash(s, packs.venues)
    expect(fromHash(`#${h}`, packs)!.name).toBe('A&B=<巡演>')
  })
  it('名字不算场次的条件：改名不用重算', async () => {
    const w = await open(),
      s = w.scenario.value
    expect(w.same(s, { ...s, name: '甲' })).toBe(true)
    expect(w.eventKey(s)).toBe(w.eventKey({ ...s, name: '甲' }))
  })
  it('同一场的几种安排并在一条里，重复存不多出来，改名一起改', async () => {
    const w = await open()
    w.keep()
    expect(w.keptNow.value).toBe(true)
    w.set({ buses: 20 })
    expect(w.keptNow.value).toBe(false)
    w.keep()
    w.keep()
    w.set({ buses: 40 })
    w.callIt('甲')
    w.keep()
    expect(w.shows.value).toHaveLength(1)
    const [x] = w.shows.value
    expect(x.plans.map((p) => p.say)).toEqual(['派 20 辆接驳车', '派 40 辆接驳车'])
    for (const p of [x.base, ...x.plans]) expect(fromHash(`#${p.hash}`, packs)!.name).toBe('甲')
    expect(fromHash(`#${x.base.hash}`, packs)!.buses).toBe(0)
    w.set({ attendance: 30000 })
    w.keep()
    expect(w.shows.value).toHaveLength(2)
    w.drop(x.id)
    expect(w.readShows(box.get('hubugui.shows')!)).toHaveLength(1)
  })
  it('存的东西坏了就当没有；不让存时说出来', async () => {
    const w = await open()
    for (const bad of ['', '{', '{}', '[1,null,{"id":"a"}]', null]) expect(w.readShows(bad)).toEqual([])
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('满了')
      },
    })
    w.keep()
    expect(w.refused.value).toBe(true)
    expect(w.shows.value).toHaveLength(1)
  })
  it('发给同事的链接是自己拼的，地址栏里带的 Key 不会跟着走', async () => {
    vi.stubGlobal('location', {
      origin: 'https://a.cn',
      protocol: 'https:',
      pathname: '/x/',
      search: '',
      hash: '#live=abc',
    })
    const w = await open()
    expect(w.linkTo(w.sceneNow(), 'tab=sheet')).toBe('https://a.cn/x/#n=50000&tab=sheet')
  })
})

describe('贴一整月的排期', () => {
  const read = (x: string) => readRows(x, packs, '2026-12-24')
  it('从表格贴来的、手打的都认，先后不论，表头跳过', () => {
    const { rows, bad } = read(
      '日期\t场馆\t人数\t散场\t名称\n2027-05-15\t国家体育场（鸟巢）\t60,000\t22:15\t某某巡演\n工体，5月22日，5.5万，十点半，联赛第十二轮\n',
    )
    expect(bad).toEqual([])
    expect(rows.map(({ s }) => [s.venue, s.date, s.attendance, s.end, s.name])).toEqual([
      ['birdnest', '2027-05-15', 60000, 1335, '某某巡演'],
      ['gongti', '2027-05-22', 55000, 1350, '联赛第十二轮'],
    ])
    expect(rows.every((x) => !x.notes.length)).toBe(true)
  })
  it('缺的、超出的先替他定，并写明；认不出场馆的退回来', () => {
    const { rows, bad } = read('鸟巢 99万人\n某某广场 3万 22:00')
    expect(rows[0].s.attendance).toBe(91000)
    expect(rows[0].notes.join()).toMatch(/最多坐 91,000 人.*没写几点散.*没写日期/)
    expect(bad).toEqual([{ line: '某某广场 3万 22:00', why: '没认出在哪个场馆' }])
  })
  it('排期表里有开演那一列，不当成散场', () => {
    const { rows, bad } = read(
      '日期\t场馆\t开演\t散场\t人数\n2026-12-29\t五棵松\t19:30\t23:00\t10000\n2027-05-15\t鸟巢\t19:00\t22:30\t60000',
    )
    expect(bad).toEqual([])
    expect(rows.map(({ s }) => [s.venue, s.end, s.attendance, s.name])).toEqual([
      ['wukesong', 1380, 10000, undefined],
      ['birdnest', 1350, 60000, undefined],
    ])
    // 散场那一格空着：不拿开演顶替，先按平常的钟点，并写明
    const blank = read('日期\t场馆\t开演\t散场\t人数\n2027-05-15\t鸟巢\t19:00\t\t60000').rows[0]
    expect(blank.s.end).toBeGreaterThanOrEqual(21 * 60)
    expect(blank.notes.join()).toMatch(/没写几点散/)
  })
  it('没有表头的，两个时刻取晚的；只有一个又很早，问他几点散，不给人数', () => {
    const { rows, bad } = read(
      '2027-05-15 鸟巢 19:00 22:30 6万\n5月16日，鸟巢，19:30-22:15，6万\n2027-05-17 鸟巢 19:30 6万\n2027-05-18 鸟巢 14:00 17:00 6万',
    )
    expect(rows.map(({ s }) => s.end)).toEqual([1350, 1335])
    expect(bad.map((x) => x.why)).toEqual(['19:30 像是开演时刻，补上几点散', '17:00 就散，离末班还早，不用算'])
  })
  it('跨年夜零点半散的照算；没有的日子说日期不对', () => {
    const { rows, bad } = read('2026-12-31 五棵松 0:30 1万\n2027-02-30 鸟巢 22:00 6万')
    expect(rows[0].s.end).toBe(1470)
    expect(rows[0].notes).toEqual([])
    expect(bad[0].why).toMatch(/没有「2027-02-30」这一天/)
  })
  const brief = (x: string) => read(x).rows.map(({ s }) => [s.venue, s.date, s.attendance, s.end, s.name])
  it('日期和时刻写在一格的拆开认，两格都带日期的取开演那天', () => {
    expect(
      brief(
        '场馆\t开演时间\t散场时间\t人数\n工体\t2027-05-15 19:30\t2027-05-15 22:15:00\t55000\n五棵松\t2026-12-31 22:00\t2027-01-01 00:30\t10000',
      ),
    ).toEqual([
      ['gongti', '2027-05-15', 55000, 1335, undefined],
      ['wukesong', '2026-12-31', 10000, 1470, undefined],
    ])
    expect(brief('场馆\t散场\n五棵松\t2027-01-01 00:30')[0].slice(1, 4)).toEqual([
      '2026-12-31',
      expect.any(Number),
      1470,
    ])
    expect(brief('2027/5/15 周六 19:30-22:30\t鸟巢\t6万')).toEqual([['birdnest', '2027-05-15', 60000, 1350, undefined]])
    expect(brief('5月15日 19:30开演 22:15散场\t鸟巢\t6万')[0][3]).toBe(1335)
  })
  it('连演几天的一天一场，平日周末各按各的；拆不了的退回来', () => {
    const days = (x: string) => read(`${x}\t鸟巢\t22:00\t6万`).rows.map(({ s }) => s.date)
    expect(days('5月15日-16日')).toEqual(['2027-05-15', '2027-05-16'])
    expect(days('5.15、5.16')).toEqual(['2027-05-15', '2027-05-16'])
    expect(days('5月15日、17日')).toEqual(['2027-05-15', '2027-05-17'])
    expect(days('12月29日至31日')).toEqual(['2026-12-29', '2026-12-30', '2026-12-31'])
    expect(days('12月31日-1月2日')).toEqual(['2026-12-31', '2027-01-01', '2027-01-02'])
    expect(days('2027-05-15 至 2027-05-17')).toHaveLength(3)
    expect(read('5月16日-15日\t鸟巢\t22:00').bad[0].why).toMatch(/哪几天/)
    expect(brief('场馆\t开始日期\t结束日期\t人数\n鸟巢\t2027-05-15\t2027-05-17\t60000')).toHaveLength(3)
  })
  it('表头上面的标题跳过，序号、票价不混进来，带引号的人数认得', () => {
    const { rows, bad } = read(
      '2027 年 5 月鸟巢排期表\t\t\t\t\t\t\n序号\t日期\t场馆\t名称\t票价\t散场\t人数\n1\t2027-05-15\t鸟巢\t乙演唱会 2027\t380-1280\t22:15\t"60,000"\n合计\t\t\t\t\t\t60000',
    )
    expect(bad).toEqual([])
    expect(rows.map(({ s }) => [s.date, s.name, s.attendance, s.end])).toEqual([
      ['2027-05-15', '乙演唱会 2027', 60000, 1335],
    ])
    expect(brief('日期\t场馆\t人数（万）\t散场\n5.15\t鸟巢\t5.5\t22:15')[0][2]).toBe(55000)
  })
  it('合并的单元格照上一行，并写明；上一行没认出来的不往下带', () => {
    const { rows } = read('场馆\t日期\t散场\t人数\n鸟巢\t5月15日\t22:15\t60000\n\t5月16日\t22:15\t60000')
    expect(rows.map(({ s }) => [s.venue, s.date])).toEqual([
      ['birdnest', '2027-05-15'],
      ['birdnest', '2027-05-16'],
    ])
    expect(rows[1].notes).toEqual(['场馆空着，照上一行'])
    const day = read('日期\t场馆\t散场\n5月15日\t鸟巢\t22:15\n\t五棵松\t23:00').rows[1]
    expect([day.s.venue, day.s.date, day.notes[0]]).toEqual(['wukesong', '2027-05-15', '日期空着，照上一行'])
    expect(read('场馆\t日期\t散场\n鸟巢\t5月14日\t22:15\n某某广场\t5月15日\t22:15\n\t5月16日\t22:15').bad).toHaveLength(
      2,
    )
  })
  it('像日期、时刻、人数却没认出来的，退回来，不拿平常的数顶', () => {
    const why = (x: string) => {
      const { rows, bad } = read(x)
      expect(rows).toEqual([])
      return bad[0].why
    }
    expect(why('2027年5月 鸟巢 22:00 6万')).toMatch(/没看懂「2027年5月」/)
    expect(why('5月15日 鸟巢 22:00 5-6万')).toMatch(/没看懂「5-6万」/)
    expect(why('日期\t场馆\t散场\n五月中旬\t鸟巢\t22:00')).toMatch(/没看懂「五月中旬」/)
    expect(['15-May', '15-May-27'].map((x) => dayOf(x, '2026-12-24'))).toEqual(['2027-05-15', '2027-05-15'])
    expect(why('日期\t场馆\t散场\n5月15日\t鸟巢\t10:15 PM')).toMatch(/没看懂/)
    expect(brief('2027 年 5 月 15 日 鸟巢 甲 2027 巡演 22:00 6万')[0]).toEqual([
      'birdnest',
      '2027-05-15',
      60000,
      1320,
      '甲 2027 巡演',
    ])
    expect(brief('5月15日 至 16日 鸟巢 22:00 6万')).toHaveLength(2)
    expect(brief('5月15日 鸟巢 22:00 6万 911音乐节')[0][4]).toBe('911音乐节')
    expect(read('日期\t场馆\t散场\n5月15日\t鸟巢\t待定').rows[0].notes.join()).toMatch(/没写几点散/)
  })
  it('日期没写年份取以后最近的一天，不存在的日子不认；零点以后算前一晚', () => {
    expect(['1月3日', '12/31', '2027-02-30', '13月1日'].map((x) => dayOf(x, '2026-12-24'))).toEqual([
      '2027-01-03',
      '2026-12-31',
      null,
      null,
    ])
    expect(['0:10', '22：30散场', '10点半', '晚9:30', '60000'].map(timeOf)).toEqual([1450, 1350, 1350, 1290, null])
  })
})

describe('一季的场次摆在一起', () => {
  const plan = (left: number, say = '不做安排', yuan = 0) => ({ hash: say, left, say, yuan }),
    show = (id: string, date: string, people: number, left: number, best?: number) =>
      ({
        id,
        of: id,
        venue: '鸟巢',
        venueId: 'birdnest',
        date,
        service: 'weekend',
        people,
        end: 1320,
        base: plan(left),
        plans: best == null ? [] : [plan(best, '早 10 分钟散，派 20 辆接驳车', 36000)],
      }) as Show,
    xs = [show('a', '2027-05-02', 55000, 3400, 740), show('b', '2027-05-16', 60000, 7350, 2600)]
  it('先谈人最多的那一场，日期照样能排', () => {
    expect(firstText(xs)).toBe(
      '这 2 场里先谈 5 月 16 日鸟巢：约 7,350 人赶不上，早 10 分钟散，派 20 辆接驳车，还剩约 2,600 人',
    )
    expect(sorted(xs, 'people').map((x) => x.id)).toEqual(['b', 'a'])
    expect(sorted(xs, 'date').map((x) => x.id)).toEqual(['a', 'b'])
    expect(firstText([show('c', '2027-05-03', 9000, 3)])).toBe('这 1 场都不用大动，写清最晚几点走就行')
  })
  it('做完还超过坐地铁的 5%，标出来；表格一行一场', () => {
    expect(xs.map(overOf)).toEqual([false, true])
    const rows = tableOf(sorted(xs, 'people')).split('\n')
    expect(rows).toHaveLength(4)
    expect(rows[1].split('\t')).toEqual([
      '2027-05-16',
      '鸟巢',
      '',
      '60,000',
      '22:00',
      '7,350',
      '早 10 分钟散，派 20 辆接驳车',
      '2,600',
      '3.6 万元',
      '是',
    ])
  })
})
