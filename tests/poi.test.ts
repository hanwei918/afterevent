import { afterEach, describe, expect, it, vi } from 'vitest'
import { geocode, seekPlaces } from '../src/agent/places.ts'
import { jsTransport } from '../src/amap/jsapi.ts'
import { choose, findPoi, isDoor, saidOf } from '../src/amap/poi.ts'
import { AmapRest, type Outcome, type Poi, type Transport } from '../src/amap/rest.ts'

/** 都是编的：名字、地址、点 */
const poi = (name: string, type = '080101', at: [number, number] = [116.4, 39.9], more: Partial<Poi> = {}): Poi => ({
  name,
  alias: [],
  at,
  area: '朝阳区',
  address: '甲路1号',
  type,
  ...more,
})
/** 高德回来的样子 */
const raw = (name: string, more: object = {}) => ({
  id: 'B0',
  name,
  location: '116.4,39.9',
  adname: '朝阳区',
  address: '甲路1号',
  typecode: '080101',
  ...more,
})
const no = (infocode: string, info = 'X') => ({ status: '0', infocode, info })
type Ask = { path: string; q: Record<string, string> }
const api = (answer: (path: string, q: Record<string, string>) => unknown, seen?: (p: string, w: Outcome) => void) => {
  const asks: Ask[] = [],
    send: Transport = async (path, q) => {
      asks.push({ path, q })
      return answer(path, q)
    }
  return { asks, rest: new AmapRest(send, { perSecond: 1000, seen }) }
}
afterEach(() => vi.unstubAllGlobals())

describe('高德关键词搜索', () => {
  it('新版：只在北京找，一页 25 个；只留要用的几样，空数组当没有', async () => {
    const { rest, asks } = api(() => ({
      status: '1',
      pois: [
        raw('某某体育馆', { business: { alias: '甲馆|乙馆', tel: '010' }, tel: [] }),
        raw('没有地址的', { address: [], business: {} }),
        raw('没有点的', { location: [] }),
      ],
    }))
    const xs = await rest.search(' 某某体育馆 ')
    expect(asks).toEqual([
      {
        path: '/v5/place/text',
        q: {
          keywords: '某某体育馆',
          region: '110000',
          city_limit: 'true',
          page_size: '25',
          page_num: '1',
          show_fields: 'business',
        },
      },
    ])
    expect(xs).toEqual([
      {
        name: '某某体育馆',
        alias: ['甲馆', '乙馆'],
        at: [116.4, 39.9],
        area: '朝阳区',
        address: '甲路1号',
        type: '080101',
      },
      { name: '没有地址的', alias: [], at: [116.4, 39.9], area: '朝阳区', address: '', type: '080101' },
    ])
  })
  it('这把 Key 没开通新版的，改问老版，之后直接问老版；不当成 Key 的错', async () => {
    const seen: string[] = [],
      { rest, asks } = api(
        (path) =>
          path.startsWith('/v5') ? no('10012') : { status: '1', pois: [raw('某某体育馆', { alias: '甲馆' })] },
        (p, w) => seen.push(`${p} ${w}`),
      )
    expect((await rest.search('某某体育馆'))[0]).toMatchObject({ name: '某某体育馆', alias: ['甲馆'] })
    await rest.search('另一个')
    expect(asks.map((x) => x.path)).toEqual(['/v5/place/text', '/v3/place/text', '/v3/place/text'])
    expect(asks[1].q).toMatchObject({ keywords: '某某体育馆', city: '110000', citylimit: 'true', offset: '25' })
    expect(seen).toEqual(['/v3/place/text ok', '/v3/place/text ok'])
  })
  it('只有 JS API Key 时，两版都从 JS API 走', async () => {
    const urls: string[] = []
    vi.stubGlobal('window', {
      AMap: {
        Map: {},
        plugin: (_: string, f: () => void) => f(),
        WebService: {
          get: (url: string, _q: object, back: (s: string, r: unknown) => void) => {
            urls.push(url)
            back('complete', url.includes('/v5/') ? no('10002') : { status: '1', pois: [raw('某某体育馆')] })
          },
        },
      },
    })
    const rest = new AmapRest(jsTransport({ jsKey: 'A', jsCode: 'B' }), { perSecond: 1000, via: 'js' })
    expect((await rest.search('某某体育馆')).map((x) => x.name)).toEqual(['某某体育馆'])
    expect(urls).toEqual(['https://restapi.amap.com/v5/place/text', 'https://restapi.amap.com/v3/place/text'])
  })
  it('30001 这一类是「没找到」，不是出错；地理编码也一样', async () => {
    const seen: Outcome[] = [],
      { rest } = api(
        () => no('30001', 'ENGINE_RESPONSE_DATA_ERROR'),
        (_, w) => seen.push(w),
      )
    expect(await rest.search('某某')).toEqual([])
    expect(await rest.geocode('某某')).toBeNull()
    expect(seen).toEqual(['none', 'none'])
    // 步行路线答不上来，也说中文
    await expect(rest.walk([116, 40], [116.1, 40])).rejects.toThrow('高德没有给出结果')
  })
  it('额度用完、写法不对、查得太快，都说中文', async () => {
    const say = async (code: string) =>
      api(() => no(code, 'SOME_ENGLISH'))
        .rest.search('某某')
        .catch((e) => (e as Error).message)
    expect(await say('10003')).toBe('高德 Key 今天的额度用完了')
    for (const c of ['20000', '20003', '20012', '10017']) expect(await say(c), c).toMatch(/^高德[^A-Za-z]+$/)
  })
})

describe('挑哪几处、怎么排', () => {
  const names = (q: string, xs: Poi[], max?: number) => choose(q, xs, max).map((x) => x.name)
  it('场馆在前；停车场、车站、路、售票处不要；子楼、子厅并进主楼', () => {
    expect(
      names('某某中心', [
        poi('某某中心地下停车场', '150904'),
        poi('某某中心(地铁站)', '150500'),
        poi('某某中心路', '190301'),
        poi('某某中心售票处', '070300'),
        poi('某某中心商场', '060101', [116.45, 39.9]),
        poi('某某中心', '080101'),
        poi('某某中心-小剧场', '080603', [116.401, 39.901]),
        poi('某某中心大会堂', '140300', [116.41, 39.9]),
      ]),
    ).toEqual(['某某中心'])
  })
  it('名字不沾边的不要：胡乱写的词，高德也会给一串', () => {
    expect(names('没有这个地方', [poi('某某体育馆'), poi('甲乙丙剧场')])).toEqual([])
    expect(names('DDD', [poi('电动车特约维修处', '071200'), poi('DDD某某俱乐部', '080304')])).toEqual(['DDD某某俱乐部'])
    // 店名括号里带着它的，不是它
    expect(names('某某剧院', [poi('甲茶苑(某某剧院店)', '050305'), poi('某某剧院(某某大厦店)', '080603')])).toEqual([
      '某某剧院',
    ])
  })
  it('按别名、按点后面那一段也认', () => {
    expect(names('某某影城', [poi('北京某某度假区', '080501', undefined, { alias: ['北京某某影城'] })])).toEqual([
      '北京某某度假区（朝阳区）',
    ])
    expect(names('某园Station', [poi('甲创·某园Station-橙色空间'), poi('甲创·某园Station', '120100')])).toEqual([
      '甲创·某园Station',
    ])
  })
  it('没有同名的，给几处像的，标明只是像', () => {
    const xs = choose('某某大学城体育馆', [
      poi('某某大学城篮球场'),
      poi('甲大学某某校区体育馆', '080101', [116.42, 39.9]),
      poi('乙饭店', '100100'),
    ])
    expect(xs.map((x) => [x.name, x.alike])).toEqual([
      ['某某大学城篮球场（朝阳区）', true],
      ['甲大学某某校区体育馆（朝阳区）', true],
    ])
  })
  it('最多给几处', () => {
    const far = Array.from({ length: 9 }, (_, i) => poi(`某某剧场${i}厅`, '080603', [116.2 + i * 0.05, 39.9]))
    expect(names('某某剧场', far)).toHaveLength(5)
    expect(names('某某剧场', far, 3)).toHaveLength(3)
  })
})

describe('名字写进网址，凭名字找得回来', () => {
  const list = [
      poi('某某中心', '141100', [116.48, 39.93]),
      poi('某某中心', '120201', [116.29, 40.08], { area: '昌平区', address: '乙路38号' }),
      poi('某某中心', '120201', [116.2, 40.2], { area: '昌平区', address: '丙大街9号' }),
      poi('某某影城(甲店)', '080601', [116.3, 39.8]),
      poi('某某影城(乙店)', '080601', [116.5, 39.8]),
    ],
    region = { '110105': '朝阳区', '110114': '昌平区' } as Record<string, string>,
    /** 照着区和字找的假高德 */
    { rest, asks } = api((_, q) => ({
      status: '1',
      pois: list
        .filter((x) => !region[q.region] || x.area === region[q.region])
        .map((x) => raw(x.name, { location: x.at.join(','), adname: x.area, address: x.address, typecode: x.type })),
    }))
  it('同名的有几处：带上区；同一个区还有，再带上路名；连锁的带上分店名', async () => {
    expect((await findPoi('某某中心', rest)).map((x) => x.name)).toEqual([
      '某某中心（朝阳区）',
      '某某中心（昌平区乙路）',
      '某某中心（昌平区丙大街）',
    ])
    expect((await findPoi('某某影城', rest)).map((x) => x.name)).toEqual(['某某影城（甲店）', '某某影城（乙店）'])
  })
  it('每一个名字单独拿去再找一次，都落回同一处；写着区的只在那个区里找', async () => {
    for (const q of ['某某中心', '某某影城'])
      for (const x of await findPoi(q, rest)) {
        const [y] = await findPoi(x.name, rest)
        expect(y.at, x.name).toEqual(x.at)
        // 名字里没有坐标，也没有高德的编号
        expect(x.name).not.toMatch(/\d{3}|B0/)
      }
    expect(asks.some((x) => x.q.region === '110114' && x.q.keywords === '某某中心')).toBe(true)
  })
  it('人把区名说在前面，也落在那个区', async () => {
    expect((await findPoi('昌平某某中心', rest))[0]).toMatchObject({ area: '昌平区', at: [116.29, 40.08] })
    expect(saidOf('某某中心（昌平区乙路）')).toEqual({ words: '某某中心', area: '昌平', road: '乙路' })
    expect(saidOf('某某影城（甲店）')).toEqual({ words: '某某影城（甲店）', area: '', road: '' })
  })
})

describe('先搜名字，还是先认地址', () => {
  const geo = (name: string, level: string, location = '116.4,39.9') => ({
    status: '1',
    geocodes: [{ formatted_address: name, level, location, district: '朝阳区' }],
  })
  const both = (pois: unknown[], g: unknown = { status: '1', geocodes: [] }) =>
    api((path) => (path.includes('geocode') ? g : { status: '1', pois }))
  const order = (asks: Ask[]) => asks.map((x) => (x.path.includes('geocode') ? '地址' : '名字'))
  it('门牌和路口是地址，航站楼、线路、几号馆不是', () => {
    for (const q of ['甲路53号', '甲街道乙路甲22号院', '某某小区12号楼', '甲路与乙街交叉口', '甲路和乙路路口'])
      expect(isDoor(q), q).toBe(true)
    for (const q of ['某某体育馆', '3号航站楼', '13号线', '某某中心5号馆', '某某1号门', '某某LIVE'])
      expect(isDoor(q), q).toBe(false)
  })
  it('名字：先搜，搜到就不再问地址', async () => {
    const { rest, asks } = both([raw('某某体育馆')])
    expect(await geocode('某某体育馆', { rest })).toMatchObject({ name: '某某体育馆', via: 'rest', twins: [] })
    expect(order(asks)).toEqual(['名字'])
  })
  it('名字搜不到，再按地址认；地址认成了别的地方，不要', async () => {
    const a = both([], geo('北京市朝阳区某某小区(东门)', '兴趣点'))
    expect((await geocode('某某小区', { rest: a.rest }))?.at).toEqual([116.4, 39.9])
    expect(order(a.asks)).toEqual(['名字', '地址'])
    expect(await geocode('某园Station', { rest: both([], geo('北京市石景山区某园', '兴趣点')).rest })).toBeNull()
    // 只认到区、只认到一条大街，等于没认出来
    expect(await geocode('甲路', { rest: both([], geo('北京市朝阳区甲路', '道路')).rest })).toBeNull()
    expect(await geocode('某某', { rest: both([], geo('北京市朝阳区', '区县')).rest })).toBeNull()
  })
  it('门牌先按地址认，认不出再搜', async () => {
    const a = both([raw('甲路53号')], geo('北京市朝阳区甲路53号', '门牌号'))
    await geocode('甲路53号', { rest: a.rest })
    expect(order(a.asks)).toEqual(['地址'])
    const b = both([raw('甲路53号院')])
    expect((await geocode('甲路53号', { rest: b.rest }))?.name).toBe('甲路53号院')
    expect(order(b.asks)).toEqual(['地址', '名字'])
  })
  it('只是像的不替人定；同名的别处告诉人', async () => {
    const like = both([raw('某某大学城篮球场')])
    expect(await geocode('某某大学城体育馆', { rest: like.rest })).toBeNull()
    expect((await seekPlaces('某某大学城体育馆', { rest: like.rest }))[0].alike).toBe(true)
    const two = both([raw('某某中心'), raw('某某中心', { adname: '昌平区', location: '116.2,40.2' })])
    expect(await geocode('某某中心', { rest: two.rest })).toMatchObject({
      name: '某某中心（朝阳区）',
      twins: ['某某中心（昌平区）'],
    })
  })
})
