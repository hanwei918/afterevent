/** 搜一个地方：场馆、常办活动的地方、地铁站。首屏「换个地方办」和全城图共用 */
import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks'
import { canQuery } from '../../amap/config.ts'
import { askAmap, coverage, FAILED, findPlaces, sureOf, type Hit } from '../state/find.ts'
import { amapRest, amapTools, config } from '../live/live.ts'
import { packs } from '../state/store.ts'

/** 请高德找的那一次：问的是哪句，找到了哪几处，或者为什么用不了 */
interface Asked {
  q: string
  hits?: Hit[]
  say?: string
}

export function Finder({
  label,
  hint,
  only,
  onPick,
  onClose,
  dark,
  focus,
}: {
  /** 输入框上面的名字 */
  label: string
  /** 输入框里的提示 */
  hint: string
  /** 只搜地铁站 */
  only?: 'station'
  onPick: (h: Hit) => void
  /** 按了 Esc 或「取消」。写了才有「取消」 */
  onClose?: () => void
  /** 放在夜里的底上 */
  dark?: boolean
  /** 一出来就把光标放进去 */
  focus?: boolean
}) {
  const id = useId(),
    all = packs.value!,
    input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLUListElement>(null),
    // 等高德答的是哪一次；改了字、选好了，就不等了
    wait = useRef<Asked | null>(null)
  // text 是框里的字；q 是拿去搜的，拼音还没选定时不动它
  const [text, setText] = useState(''),
    [q, setQ] = useState(''),
    [open, setOpen] = useState(!!focus),
    [at, setAt] = useState(-1),
    [asked, setAsked] = useState<Asked | null>(null)
  const typed = q.trim(),
    hits = useMemo(() => findPlaces(q, all, undefined, only), [q, all, only]),
    amap = asked?.q === typed ? asked : null,
    can = !only && canQuery(config.value),
    // 问过高德了就不再劝；没查成的可以再来一次
    offer = can && typed.length > 1 && (!amap || !!amap.say?.startsWith(FAILED)) && !sureOf(q, all),
    // 贴进来一大段时，回话里只提开头几个字
    word = typed.length > 16 ? `${typed.slice(0, 16)}……` : typed,
    // 高德找到的排前面；本地已经有的那一处不再列一遍
    rows = amap?.hits ? [...amap.hits, ...hits.filter((h) => !amap.hits!.some((x) => x.id === h.id))] : hits,
    count = rows.length + (offer ? 1 : 0),
    now = Math.min(at, count - 1),
    n = coverage(all)

  useEffect(() => {
    if (focus) input.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [now, open])

  const look = (x: string) => {
    setQ(x)
    setAt(x.trim() ? 0 : -1)
    setAsked((wait.current = null))
    setOpen(true)
    if (list.current) list.current.scrollTop = 0
  }
  const pick = (h: Hit) => {
    // 离地铁太远的，列出来是为了让人知道找到了，点了也算不了
    if (h.off) return
    setText('')
    look('')
    setOpen(false)
    onPick(h)
  }
  const query = async () => {
    const mine: Asked = { q: typed }
    setAsked((wait.current = mine))
    const r = await askAmap(typed, all, { rest: amapRest(), mcp: amapTools() })
    if (wait.current !== mine) return
    setAsked({ q: typed, ...(typeof r === 'string' ? { say: r } : { hits: r }) })
    setAt(0)
  }
  const go = (i: number) => {
    if (rows[i]) pick(rows[i])
    else if (offer && i === rows.length) void query()
  }
  const keys = (e: KeyboardEvent) => {
    // 拼音还没选定，回车和方向键归输入法
    if (e.isComposing || e.keyCode === 229) return
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      e.preventDefault()
      setOpen(true)
      if (count) setAt(open ? (now < 0 && step < 0 ? count - 1 : (now + step + count) % count) : Math.max(0, now))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && now >= 0) go(now)
    }
  }
  /** 停在输入框还是「取消」上都认 */
  const esc = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.isComposing || (!open && !onClose)) return
    // 只收自己，不连着把旁边的单子也合上
    e.stopPropagation()
    setOpen(false)
    onClose?.()
  }
  const say = !open
    ? ''
    : amap
      ? amap.hits
        ? `高德${amap.hits[0].alike ? `没有叫「${word}」的，像的有` : '找到'} ${amap.hits.length} 处，看清地址再点。`
        : (amap.say ?? `正在请高德找「${word}」……`)
      : !typed || rows.length || offer
        ? ''
        : only
          ? `没找到「${word}」。能搜北京 ${n.stations} 个地铁站。`
          : `没找到「${word}」。能搜 ${n.halls} 个场馆、${n.places} 个常办活动的地方、北京 ${n.stations} 个地铁站。`
  return (
    <div class={`find${dark ? ' is-dark' : ''}`} onKeyDown={esc}>
      <div class="find-top">
        <label for={id}>{label}</label>
        {onClose && (
          <button type="button" class="find-x" onClick={onClose}>
            取消
          </button>
        )}
      </div>
      <input
        id={id}
        ref={input}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && count > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && now >= 0 ? `${id}-${now}` : undefined}
        autocomplete="off"
        spellcheck={false}
        enterkeyhint="search"
        placeholder={hint}
        value={text}
        onInput={(e) => {
          setText(e.currentTarget.value)
          if (!e.isComposing) look(e.currentTarget.value)
        }}
        onCompositionEnd={(e) => {
          setText(e.currentTarget.value)
          look(e.currentTarget.value)
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => {
          if (!onClose) setOpen(false)
        }}
        onKeyDown={keys}
      />
      {open && (
        <div class="find-pop">
          <ul
            class="find-list"
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            ref={list}
            tabIndex={-1}
            hidden={!count}
          >
            {rows.map((h, i) => (
              <li
                key={h.id}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === now}
                aria-disabled={h.off}
                class={h.where ? 'find-poi' : undefined}
                // 按下时别让输入框丢了焦点，不然列表先收起来，就点不着了
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(h)}
              >
                <b>{h.name}</b>
                <span>{h.note}</span>
                {h.where && <span class="find-where">{h.where}</span>}
              </li>
            ))}
            {offer && (
              <li
                id={`${id}-${rows.length}`}
                role="option"
                class="find-amap"
                aria-selected={now === rows.length}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void query()}
              >
                <b>{amap ? '再请高德找一次' : `请高德找「${word}」`}</b>
              </li>
            )}
          </ul>
          <p class="find-say" role="status">
            {say}
          </p>
        </div>
      )}
    </div>
  )
}
