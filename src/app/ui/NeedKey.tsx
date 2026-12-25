import { tab } from '../state/store.ts'
import { canQuery } from '../../amap/config.ts'
import { config } from '../live/live.ts'
import { open } from '../state/layout.ts'

/** 翻到「依据」页的高德那一节 */
export const toAmap = () => toBasis('amap')
/** 翻到「依据」页的某一节 */
export function toBasis(id: string) {
  tab.value = 'basis'
  open.value = true
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const el = document.getElementById(id)
      // 那一节收着就先翻开
      const fold = el?.querySelector<HTMLDetailsElement>(':scope > details') ?? el?.closest('details')
      if (fold) fold.open = true
      // 收在里面一层的，外头那层也翻开
      const outer = fold?.parentElement?.closest('details')
      if (outer) outer.open = true
      el?.scrollIntoView({ block: 'start' })
    }),
  )
}
/** 要接入高德才有的功能，没接时说一声，点了去接。一页最多放一处 */
export function NeedKey({ what }: { what: string }) {
  return canQuery(config.value) ? null : (
    <p class="need no-print">
      <button onClick={toAmap}>{what}，接入高德后可查</button>
    </p>
  )
}
