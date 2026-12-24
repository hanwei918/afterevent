import { page, type Page } from '../state/page.ts'
import { shows } from '../state/shows.ts'
import { play } from '../state/store.ts'
import { goLead, leadName, leadOn, leadSay } from '../state/lead.ts'

const PAGES = [
  ['show', '这一场'],
  ['mine', '我的场次'],
  ['city', '全城'],
] as const

/** 原来那一页盖住了，焦点跟到新的一页同一个按钮上 */
export const landOn = (p: Page) =>
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLElement>(
        `${{ show: '.head', mine: '.mine', city: '.city' }[p]} .page-switch [aria-pressed=true]`,
      )
      ?.focus({ preventScroll: true }),
  )

/** 看这一场，还是看全城办在哪能散得更晚 */
export function PageSwitch() {
  const to = (p: Page) => {
    play(false)
    page.value = p
    landOn(p)
  }
  return (
    <div class="page-switch" role="group" aria-label="看哪一页">
      {PAGES.map(([k, n]) => (
        <button key={k} type="button" aria-pressed={page.value === k} onClick={() => to(k)}>
          {n}
          {k === 'mine' && shows.value.length > 0 && <small> {shows.value.length}</small>}
        </button>
      ))}
      {!(page.value === 'show' && leadOn()) && (
        <button type="button" class="page-lead" data-id="case" title={leadSay} onClick={goLead}>
          {leadName}
        </button>
      )}
    </div>
  )
}

/** 两页标题上面的同一行。产品名只在竖脊收起来的手机上写 */
export function TopLine() {
  return (
    <div class="head-top">
      <p class="head-brand">
        <b>胡不归</b>
        <span>
          <i>散场末班车推演，</i>给场馆和主办方
        </span>
      </p>
      <PageSwitch />
    </div>
  )
}
