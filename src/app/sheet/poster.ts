/** 存成一张图：开演前发给观众的「住黄村，还能听 1 首返场」。竖图 1080×1440，自己画，不用高德的底图。
 *  二维码只写哪一场、住哪一站，网址里带的钥匙不会跟着走 */
import qrcode from 'qrcode-generator'
import type { Home } from '../state/home.ts'
import { HOME } from '../state/home.ts'
import { toHash } from '../state/link.ts'
import { FONT } from '../map/near.ts'
import { areaText, bigText, SONG, tierOf } from '../analysis/songs.ts'
import { about, dateText, placeText, RAIN } from '../text/text.ts'
import { hm, model, packs } from '../state/store.ts'
import { night } from '../text/theme.ts'
import { repaint, stage } from '../ui/MapView.tsx'
import type { Scenario } from '../state/scenario.ts'

const W = 1080,
  H = 1440,
  SIDE = 72,
  /** 地图从哪到哪 */
  TOP = 440,
  TALL = 652
/** 网页公开的地址。在自己电脑上打开、双击文件打开时，二维码写它，不写别人打不开的本机地址 */
const SITE = 'https://hanwei918.github.io/afterevent/'
export function posterUrl(
  s: Scenario,
  name: string,
  at: Pick<Location, 'protocol' | 'hostname' | 'origin' | 'pathname'>,
) {
  const away =
      /^https?:$/.test(at.protocol) &&
      !/^(localhost|\[?::1\]?|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(at.hostname),
    show = toHash(s, packs.peek()!.venues, packs.peek()!.networks)
  return `${away ? at.origin + at.pathname : SITE}#${[show, `${HOME}=${encodeURIComponent(name)}`].filter(Boolean).join('&')}`
}

export async function poster(h: Home, why: string[]): Promise<HTMLCanvasElement> {
  const main = stage!,
    s = h.v.scenario,
    v = model.venue(s.venue),
    c = document.createElement('canvas'),
    g = c.getContext('2d')!
  c.width = W
  c.height = H
  await Promise.all([
    main.cloud?.city(),
    ...[400, 500, 600]
      .flatMap((w) => [`${w} 32px "AE Sans"`, `${w} 32px "AE Num"`])
      .map((f) => document.fonts?.load(f, '住黄村1')),
  ])
  g.fillStyle = night.land
  g.fillRect(0, 0, W, H)
  drawMap(g)
  g.textBaseline = 'alphabetic'

  // 两行大字，听几首的那个数用灯的颜色，一首也听不了的用红
  const big = bigText(h.stay),
    lines = [`住${areaText(placeText(h.name))}，`, big]
  let size = 118
  for (; size > 60; size -= 2) {
    g.font = `500 ${size}px ${FONT}`
    if (lines.every((x) => g.measureText(x).width <= W - 2 * SIDE)) break
  }
  const tone = tierOf(h.stay) ? night.lamp : night.lost
  g.fillStyle = night.ink
  g.fillText(lines[0], SIDE - 6, 186)
  let x = SIDE - 6
  for (const part of big.split(/(\d+)/)) {
    g.fillStyle = /\d/.test(part) || !/\d/.test(big) ? tone : night.ink
    g.fillText(part, x, 186 + size * 1.24)
    x += g.measureText(part).width
  }
  g.fillStyle = night.ink
  g.font = `400 36px ${FONT}`
  g.fillText(why[0], SIDE, 186 + size * 1.24 + 72)

  // 底下：哪一场，怎么算的，数据从哪来；右边二维码
  const code = 224,
    left = W - SIDE - code,
    wide = left - SIDE - 48
  let y = TOP + TALL + 62
  const say = (text: string, px: number, color: string, more = 0) => {
    g.font = `400 ${px}px ${FONT}`
    g.fillStyle = color
    y += more
    for (const l of wrap(g, text, wide)) {
      g.fillText(l, SIDE, y)
      y += px * 1.5
    }
  }
  say(
    `${s.date ? dateText(s.date) : s.service === 'weekend' ? '周末' : '工作日'}，${v.name}，约 ${about(s.attendance)} 人，${hm(s.end)} 散场${s.pace === RAIN ? '，下雨' : ''}`,
    30,
    night.ink,
  )
  if (why[1]) say(why[1], 23, night.label, 4)
  say(`一首按 ${SONG} 分钟算。仿真估算，当晚以车站公告为准。`, 23, night.label, why[1] ? 0 : 4)
  say('地铁时刻 Beijing-Subway-Tools（MIT），地图 © OpenStreetMap 贡献者、Overture Maps', 19, night.label, 6)
  drawCode(g, posterUrl(s, h.name, location), left, TOP + TALL + 36, code)
  g.font = `400 21px ${FONT}`
  g.fillStyle = night.ink
  g.textAlign = 'center'
  g.fillText('扫码，看你住的那一站', left + code / 2, TOP + TALL + 36 + code + 34)
  return c
}

/** 自己的点云地图和回家那条线。点云的画布是借首屏那张的，画完马上还 */
function drawMap(g: CanvasRenderingContext2D) {
  const [back, live] = [0, 1].map(() => document.createElement('canvas')),
    x = stage!.twin(back, live),
    w = W / 2,
    h = TALL / 2,
    pad = { l: 70, t: 44, r: 70, b: 36 }
  x.resize(w, h, w, 2)
  x.cam = x.trip(pad) ?? x.city(pad)
  x.drawLive()
  x.drawBack()
  for (const y of [x.cloud?.ok ? x.cloud.canvas : null, back, live]) if (y?.width) g.drawImage(y, 0, TOP, W, TALL)
  repaint()
}

function drawCode(g: CanvasRenderingContext2D, url: string, x: number, y: number, size: number) {
  const q = qrcode(0, 'M')
  q.addData(url)
  q.make()
  const n = q.getModuleCount(),
    // 四周留四格白边，才扫得出来；一格取整数像素，边上不糊
    one = Math.floor(size / (n + 8)),
    from = (size - one * n) / 2
  g.fillStyle = night.ink
  g.fillRect(x, y, size, size)
  g.fillStyle = night.land
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (q.isDark(i, j)) g.fillRect(Math.round(x + from) + j * one, Math.round(y + from) + i * one, one, one)
}

/** 折行：标点不放行首，英文和数字不拆开 */
export function wrap(g: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, wide: number): string[] {
  const out: string[] = []
  let line = ''
  for (const bit of text.match(/[\dA-Za-z:,.\-©（(]+[，。；、）)]*|\s+|.[，。；、）)]*/g) ?? []) {
    if (line && g.measureText(line + bit.trimEnd()).width > wide) {
      out.push(line.trimEnd())
      line = bit.trimStart()
    } else line += bit
  }
  return line.trim() ? [...out, line] : out
}

/** 电脑上直接下载 */
export async function saveFile(c: HTMLCanvasElement, name: string) {
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png'))
  if (!blob) throw new Error('没画出来')
  const url = URL.createObjectURL(blob),
    a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 20000)
}
