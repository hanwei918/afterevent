/** 一种安排一行：叫什么、谁点头、还剩多少人；横条红的是还剩的，黄的是能到家的，和上面的格子同一套颜色。
 *  比三招时换成少了多少人：黄的是少掉的，底下那条细线是八成情形。三招和几档方案共用 */
import type { ComponentChildren } from 'preact'
import { about, gap } from '../text/text.ts'

export function Row({
  title,
  note,
  left,
  base,
  goal,
  less,
  on,
  toggle,
  children,
}: {
  title: string
  note: ComponentChildren
  left: number
  base: number
  /** 目标人数，横条上画一道线 */
  goal?: number
  /** 比各招时说少了多少人：和首屏同一组假设，再加八成情形的两头 */
  less?: { mid: number; low?: number; high?: number }
  on: boolean
  toggle: () => void
  children?: ComponentChildren
}) {
  const k = (n: number) => Math.min(1, n / Math.max(1, base)).toFixed(4)
  return (
    <li class={on ? 'is-on' : ''}>
      <b class="row-t">{title}</b>
      <span class="row-n">
        {less ? '单做剩约' : '还剩约'} <b>{about(left)}</b> 人
        {less && `，少约 ${gap(left, base).toLocaleString('zh-CN')}`}
      </span>
      {less ? (
        <span class="row-bar is-less" style={{ '--k': k(less.mid) }}>
          <i />
          {less.high != null && <u style={{ '--a': k(Math.max(0, less.low!)), '--b': k(Math.min(base, less.high)) }} />}
        </span>
      ) : (
        <span class="row-bar" style={{ '--k': k(left), ...(goal != null && { '--g': k(goal) }) }}>
          <i />
        </span>
      )}
      <div class="row-s">
        <div>{note}</div>
        <button class="quiet" aria-pressed={on} aria-label={`${on ? '撤掉' : '采用'}：${title}`} onClick={toggle}>
          {on ? '已采用' : '采用'}
        </button>
      </div>
      {children}
    </li>
  )
}
