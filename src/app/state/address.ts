/** 网址跟着页面走：哪一场、看到哪，都写在 # 后面，刷新、转发、按返回都认。
 *  换页、换场馆这样一步一步的，各记一条，按返回退一步；拖时刻、改人数这样连着动的，停手半秒后改写当前这一条 */
import { batch, effect, signal } from '@preact/signals'
import { geocode } from '../../agent/places.ts'
import { canQuery } from '../../amap/config.ts'
import { isHome, near, open, small } from './layout.ts'
import { poke, why } from '../live/amap.ts'
import { amapRest, amapTools, config } from '../live/live.ts'
import { city, page } from './page.ts'
import { real, takeReal } from './refill.ts'
import type { Packs, Scenario } from './scenario.ts'
import { venueIn, spotId } from './spot.ts'
import { clock, model, play, playing, same, scenario, selected, tab } from './store.ts'
import {
  firstShow,
  fromHash,
  lostPlace,
  realFrom,
  realHash,
  sceneOf,
  seenFrom,
  seenHash,
  toHash,
  type Seen,
} from './link.ts'

/** 链接里的场馆还没找到时给人看的一句。高德找到的地方，坐标是高德的，网址里只写了名字，打开时要请高德再找一次 */
export const lost = signal<string | null>(null)

const steps = signal(0)
/** 换场馆、换页都看得出来是一步；只改了条件、也该算一步的（点一场重放），包在这里面改 */
export const asStep = (f: () => void) =>
  batch(() => {
    f()
    steps.value++
  })

interface Now {
  s: Scenario
  seen: Seen
  /** 散场后回填的数 */
  real: string
  narrow: boolean
  /** 走到了哪一步：这个变了，就该多一条记录 */
  at: string
}

export function followHash(packs: Packs) {
  const stations = packs.networks.weekend.stations
  let timer: ReturnType<typeof setTimeout> | undefined,
    // 网址当前这一条写的是哪个状态；next 是刚走出去、还没记下来的一步
    kept: Now | undefined,
    next: Now | undefined,
    reading = false,
    here = '',
    stay = ''
  const wanted = signal(''),
    link = (s: Scenario) => toHash(s, packs.venues, packs.networks)

  const now = (): Now => {
    const s = scenario.value,
      narrow = small.value,
      seen: Seen = {
        page: page.value,
        // 电脑上单子合着就看不见页签；手机上单子一直在，头一页不用写
        tab: narrow ? (tab.value === 'who' ? null : tab.value) : open.value ? tab.value : null,
        area: stations[selected.value]?.n ?? null,
        gate: near.value,
        city: city.value,
      },
      // 只认眼前这一页上看得见的：全城图盖着时，底下的单子自己合上不算一步
      seat = seen.page === 'city' ? seen.city.stations : seen.page === 'mine' ? [] : [seen.tab, seen.area, seen.gate]
    return { s, seen, real: realHash(real.value), narrow, at: JSON.stringify([steps.value, s.venue, seen.page, seat]) }
  }
  const write = (x: Now, how: 'pushState' | 'replaceState') => {
    const h = link(x.s)
    if (h !== stay) wanted.value = ''
    // 链接里的场馆还在找，设定也没人动过：说场次的那一段先留着，接上高德还能找回来
    const back = wanted.peek() ? here.split('&').find((p) => p.startsWith('real=')) : x.real,
      said = [wanted.peek() ? sceneOf(here) : h, seenHash(x.seen), back].filter(Boolean).join('&'),
      // 首页打开就是立体近景：近景的首页不带尾巴，全城的首页才要写明
      to = said === 'look=gate' ? '' : said || 'look=city'
    // 刚按了返回、还没轮到下面的 hashchange 时，网址已经是另一条，不能改到它头上
    if (to === here || location.hash.slice(1) !== here) return
    // 有的浏览器限制改网址的次数，嵌在别的页面里时也可能不让改：改不了就算了
    try {
      history[how](history.state, '', to ? `#${to}` : location.pathname + location.search)
      here = location.hash.slice(1)
    } catch {
      /* 不影响推演 */
    }
  }
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      write(kept!, 'replaceState')
    }, 500)
  }
  const step = () => {
    const x = next
    next = undefined
    if (!x) return
    // 上一步里还没写完的改动，先写进它自己那一条
    if (timer && x.at !== kept!.at) write(kept!, 'replaceState')
    clearTimeout(timer)
    timer = undefined
    if (x.at !== kept!.at) write(x, 'pushState')
    else later()
    kept = x
  }

  /** 照网址摆好这一场。网址空着，或者整个看不懂，就是默认那一场 */
  const openShow = () => {
    const s = fromHash(location.hash, packs) ?? firstShow(packs)
    if (link(s as Scenario) === link(scenario.peek())) return
    scenario.value = { ...(s as Scenario), rev: scenario.peek().rev }
    clock.value = scenario.peek().end
  }
  /** 回填的数跟着场次走：场馆还没找到时先不认，免得记到别的场次头上 */
  const openReal = () => {
    const x = !lostPlace(location.hash, packs) && realFrom(location.hash, packs)
    if (x) takeReal(x)
  }
  const openSeen = () => {
    const x = seenFrom(location.hash, packs)
    if (x.tab || small.peek()) tab.value = x.tab ?? 'who'
    if (!small.peek()) open.value = !!x.tab
    selected.value = stations.findIndex((p) => p.n === x.area)
    near.value = x.gate || isHome(location.hash)
    // 换页时停下播放，和点按钮换页一样
    if (playing.peek() && x.page !== page.peek()) play(false)
    page.value = x.page
    // 回到这一场时不动全城图，再过去还是刚才的样子
    if (x.page === 'city' && !same(x.city, city.peek())) city.value = x.city
  }
  /** 照着网址改页面，不算人走的一步 */
  const read = (f: () => void) => {
    reading = true
    batch(f)
    reading = false
  }
  const look = () => {
    here = location.hash.slice(1)
    stay = link(scenario.peek())
    wanted.value = lostPlace(location.hash, packs) ?? ''
  }

  read(() => {
    openSeen()
    openReal()
  })
  look()
  effect(() => {
    const x = now()
    if (!kept) {
      kept = x
      return
    }
    // 窗口拉窄拉宽，页签在网址里的写法会变，人并没有走
    if (reading || x.narrow !== kept.narrow) {
      next = undefined
      kept = x
      later()
    } else if (next || x.at !== kept.at) {
      // 一次点击常常连着改几样，等这一下全改完再记，只记一条
      if (!next) queueMicrotask(step)
      next = x
    } else {
      kept = x
      later()
    }
  })
  effect(() => {
    const name = wanted.value,
      on = canQuery(config.value)
    // 没查成的，人点了「再查一次」就再找一遍
    void poke.value
    if (!name) {
      lost.value = null
      return
    }
    const now = `现在看的是${model.venue(scenario.peek().venue).name}。`
    lost.value = `链接里的场馆是「${name}」，${on ? '正在请高德找。' : '接上高德才找得到。'}${now}`
    if (!on) return
    void geocode(name, { rest: amapRest(), mcp: amapTools() }).then(
      (g) => {
        if (wanted.peek() !== name) return
        if (g && venueIn(packs, spotId(g.at[0], g.at[1], name, true))) {
          read(() => {
            openShow()
            openReal()
          })
          wanted.value = ''
        } else lost.value = `高德没找到链接里的场馆「${name}」。${now}`
      },
      // 没查成和没找到是两回事：没查成的，网络好了、额度有了还能找
      (e) => {
        if (wanted.peek() === name) lost.value = `链接里的场馆是「${name}」，高德这次没查成：${why(e)}。${now}`
      },
    )
  })
  addEventListener('hashchange', () => {
    clearTimeout(timer)
    timer = undefined
    read(() => {
      openShow()
      openSeen()
      openReal()
    })
    look()
  })
}
