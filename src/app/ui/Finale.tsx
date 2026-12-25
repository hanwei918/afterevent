/** 放完以后时间轴上那一行：没坐上的人有多少，一个按钮让他们回家，再一个按钮去看协调会单 */
import { useEffect, useRef } from 'preact/hooks'
import { bringHome, easy, easyText, fallen, finale, going } from '../state/finale.ts'
import { open, small } from '../state/layout.ts'
import { FEW } from '../analysis/moves.ts'
import { play, whole } from '../state/playback.ts'
import { after, bare, base, movesOf, scenario, selected, shown, tab, type Tab } from '../state/store.ts'
import { about, gap } from '../text/text.ts'
import { bring } from './unfold.ts'
import { fallsShort, findEnough } from './enough.ts'

/** 右边的单子抽出来翻到哪一页；手机上翻到下面那一页 */
export function toPage(k: Tab) {
  tab.value = k
  open.value = true
  if (!small.peek()) return
  selected.value = -1
  bring('#page', 'start')
}
const num = (n: number) => n.toLocaleString('zh-CN')

/** 「这一夜，约 4,000 人没坐上地铁回家」 */
export function endText(lost: number): string {
  return lost < 20 ? '这一夜，几乎所有人都坐上了地铁回家' : `这一夜，约 ${about(lost)} 人没坐上地铁回家`
}
/** 做了安排以后 */
export function homeText(was: number, now: number): string {
  const more = gap(now, was),
    left = now < 20 ? '几乎没有人要另叫车了' : `还剩约 ${about(now)} 人要另叫车`
  return more > 0 ? `约 ${num(more)} 人能回家了，${left}` : left
}

/** 放不下就在逗号后头换行；最后一个人数是没坐上的，标红 */
function Red({ text }: { text: string }) {
  const at = text.indexOf('，') + 1,
    x = /^(.*)(约 [\d,]+ 人)(.*)$/.exec(text.slice(at))
  return (
    <>
      <span class="bit">{text.slice(0, at)}</span>
      <span class="bit">
        {x ? (
          <>
            {x[1]}
            <b>{x[2]}</b>
            {x[3]}
          </>
        ) : (
          text.slice(at)
        )}
      </span>
    </>
  )
}

export function Finale() {
  const at = finale.value!,
    b = base.value,
    // 按着的时候 shown 是原来那一场，这里仍要做了安排的那一份
    now = (at === 'home' ? after : shown).value!,
    row = useRef<HTMLParagraphElement>(null),
    todo = easy.value,
    own = movesOf.value?.m,
    short = !!todo && !!own && fallsShort(scenario.value, own)
  // 手机上这一行在地图底下，放完了露到眼前
  useEffect(() => {
    if (small.peek()) row.current!.closest('.tl-bar')!.scrollIntoView({ block: 'nearest' })
  }, [at])
  const lost = now.totals.strandedAll,
    was = b?.totals.strandedAll ?? lost
  return (
    <div class={`fin is-${at}`}>
      {/* 两句叠在一处，按住的时候换着看，按钮不跟着挪 */}
      <p class="fin-say" aria-live="polite" ref={row}>
        <span class={at === 'end' || bare.value ? '' : 'is-off'} aria-hidden={!(at === 'end' || bare.value)}>
          <Red text={endText(at === 'end' ? lost : was)} />
        </span>
        {at === 'home' && (
          <span class={bare.value ? 'is-off' : ''} aria-hidden={bare.value}>
            <Red text={fallen.value < 1 ? '接驳车正在送人，数字还在往下走' : homeText(was, lost)} />
          </span>
        )}
      </p>
      {at === 'end' && todo && (
        <>
          <button class="tl-next" onClick={() => (short ? findEnough() : void bringHome())}>
            {going.value ? '正在派车' : short ? '找一套够的' : '让他们回家'}
          </button>
          <span class="fin-how">
            {easyText(todo)}
            {short && `，还剩约 ${about(own!.own)} 人`}
          </span>
        </>
      )}
      {at === 'end' && !todo && lost >= 20 && !(open.value && tab.value === 'how') && (
        <button class="tl-next" onClick={() => toPage('how')}>
          {lost < FEW ? '看看怎么帮' : '看看怎么办'}
        </button>
      )}
      {at === 'home' && fallen.value >= 1 && !(open.value && tab.value === 'sheet') && (
        <button class="tl-next" onClick={() => toPage('sheet')}>
          看协调会单
        </button>
      )}
      {at === 'home' && <Hold />}
      <button
        class="tl-play is-again"
        onClick={() => {
          whole()
          play(true)
        }}
      >
        再放一遍
      </button>
    </div>
  )
}

/** 按住看不做安排是什么样，松手变回来 */
function Hold() {
  const off = () => {
    bare.value = false
  }
  useEffect(() => {
    addEventListener('blur', off)
    return () => {
      removeEventListener('blur', off)
      off()
    }
  }, [])
  return (
    <button
      class="fin-hold"
      aria-pressed={bare.value}
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        bare.value = true
      }}
      onPointerUp={off}
      onPointerCancel={off}
      onLostPointerCapture={off}
      onBlur={off}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return
        e.preventDefault()
        bare.value = true
      }}
      onKeyUp={off}
    >
      按住看不做安排
    </button>
  )
}
