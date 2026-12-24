/** 「住这里，还能听几首返场」：首屏那一行，换成这种看法以后的大字和图例，存成图。
 *  给主办方开演前发给观众看，不是给谁一个人查路用的 */
import { useEffect, useState } from 'preact/hooks'
import { home, showSongs, stays } from '../state/home.ts'
import { small } from '../state/layout.ts'
import { poster, saveFile } from '../sheet/poster.ts'
import { bigText, rowText, SONG, TIERS, type Stay } from '../analysis/songs.ts'
import { about, hm } from '../state/store.ts'
import { placeText } from '../text/text.ts'
import { night } from '../text/theme.ts'

/** 站名是一块翻牌，点了换一站 */
function Live({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" class="pick song-home" aria-label={`住${placeText(name)}，点开换一站`} onClick={onClick}>
      {placeText(name)}
    </button>
  )
}

/** 首屏那一行。站名换一站，别处点了地图就换看法 */
export function SongsRow({ find }: { find: () => void }) {
  const h = home.value
  if (!h) return null
  const [a, b] = rowText(h.stay).split('，')
  return (
    <span class={`song-row${h.fresh ? '' : ' is-old'}`}>
      <button type="button" class="song-go" aria-label="在地图上看住哪里还能听几首返场" onClick={() => showSongs()} />住{' '}
      <Live name={h.name} onClick={find} />
      <span class="song-say">
        ，{a}
        {b && <span class="song-most">，{b}</span>}
      </span>
    </span>
  )
}

/** 稳妥怎么算出来的，一两句。图上和网页上是同一句 */
export function whyText({ sure, at, safe, most, ride }: Stay, end: number): string[] {
  if (ride != null) return [`离场馆直线约 ${ride.toFixed(1)} 公里，末班过了，骑车或打车也能回。`]
  if (at < 0) return [`${hm(end)} 散场时，去这里的末班已经赶不上，要另叫车。`]
  if (sure < 0) return ['散场后马上走，也有人被排队耽误。', `不排队的话，${hm(at)} 前走出场馆还来得及。`]
  return [
    `算上排队，${hm(sure)} 前走出场馆才稳妥。`,
    ...(most > safe ? [`只看时刻表能听 ${most} 首，要看排队，不一定赶得上。`] : []),
  ]
}

/** 换成这种看法以后，标题那一块写什么 */
export function SongsHead({ find }: { find: () => void }) {
  const h = home.value,
    [now, setNow] = useState<'' | 'busy' | 'saved' | 'failed'>(''),
    [img, setImg] = useState<string | null>(null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.target instanceof HTMLInputElement) return
      if (img) setImg(null)
      else showSongs(false)
    }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [img])
  useEffect(() => setNow(''), [h?.name, h?.v])
  if (!h) return null
  const save = async () => {
    setNow('busy')
    try {
      const c = await poster(h, whyText(h.stay, h.v.scenario.end))
      if (small.peek()) {
        setImg(c.toDataURL('image/png'))
        setNow('')
      } else {
        await saveFile(c, `${bigText(h.stay)}，住${placeText(h.name)}.png`)
        setNow('saved')
      }
    } catch {
      setNow('failed')
    }
  }
  return (
    <div class={`songs${h.fresh ? '' : ' is-old'}`}>
      <h2 aria-live="polite">
        <span class="bit">
          住 <Live name={h.name} onClick={find} />，
        </span>
        <span class="bit">{bigText(h.stay)}</span>
      </h2>
      <p>
        {whyText(h.stay, h.v.scenario.end).map((x) => (
          <span class="bit">{x}</span>
        ))}
      </p>
      <div class="songs-do">
        <button type="button" class="songs-save" disabled={!h.fresh || now === 'busy'} onClick={() => void save()}>
          {now === 'busy' ? '正在画……' : '存成图，开演前发给观众'}
        </button>
        <button type="button" class="songs-back" onClick={() => showSongs(false)}>
          回到谁赶不上
        </button>
      </div>
      <p class={`songs-note${now === 'saved' || now === 'failed' ? ' is-said' : ''}`} role="status">
        {now === 'saved'
          ? '图已经下载好了，换一站可以再存一张。'
          : now === 'failed'
            ? '这台设备没画出来，换个浏览器再试。'
            : '点地图上任一站，看住在那里还能听几首。'}
      </p>
      {img && (
        <div class="songs-img" role="dialog" aria-label="存成的图">
          <img src={img} alt={`住${placeText(h.name)}，${bigText(h.stay)}`} />
          <p>长按图片，存到手机</p>
          <button type="button" autofocus onClick={() => setImg(null)}>
            关闭
          </button>
        </div>
      )}
    </div>
  )
}

/** 图例：四档，和每一档住着多少坐地铁的观众 */
export function SongsLegend() {
  const x = stays.value
  return (
    <>
      <li class="lg-title">住在这里，稳妥还能听几首返场</li>
      {TIERS.map((t, i) => (
        <li key={t} class="lg-song">
          <i style={{ background: night.songs[i] }} />
          <span>{t}</span>
          <b>{x && x.people[i] >= 1 ? `约 ${about(x.people[i])} 人` : '没有人'}</b>
        </li>
      ))}
    </>
  )
}
export const songsNote = `稳妥，算上排队。一首按 ${SONG} 分钟算。`
