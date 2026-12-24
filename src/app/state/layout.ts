/** 手机、矮屏走上下排的布局。样式里的断点和这里是同一条 */
import { computed, signal } from '@preact/signals'

export const SMALL = '(max-width: 860px), (max-height: 500px)'
const q = typeof matchMedia === 'undefined' ? null : matchMedia(SMALL)
export const small = signal(!!q?.matches)
q?.addEventListener('change', () => {
  small.value = q.matches
})
/** 右边的单子抽出来没有。手机上单子接在下面，这个不管用 */
export const open = signal(false)
/** 时间轴长高成运行图没有。长高时地图跟着变矮，见 ui/unfold.ts */
export const tall = signal(false)
/** 抽出来占多宽；样式表里的 --sheet-w 是同一个数 */
export const SHEET = 468
/** 地图落到场馆边上看站口，还是看全城 */
export const near = signal(false)
/** 播放到排队最长的那一刻，镜头自己落下去看一眼。不写进网址，见 tour.ts */
export const touring = signal(false)
/** 镜头这会儿该在场馆边上，自己点的、自动落的都算 */
export const down = computed(() => near.value || touring.value)
/** 网址里什么也没写，才算首页：打开就是立体近景 */
export const isHome = (hash: string): boolean => hash.length <= 1
