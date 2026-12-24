/** 旧浏览器缺的几个小东西，在这里补上：iOS 15.4 以前的数组没有 at、findLast，iOS 16 以前的画布没有 roundRect。
 *  新浏览器里什么都不做。网页和后台脚本都要最先引入它 */
const lists = [Array.prototype, Object.getPrototypeOf(Int8Array.prototype)],
  add = (to: object, name: string, value: unknown) => {
    if (!(name in to)) Object.defineProperty(to, name, { value, writable: true, configurable: true })
  }
function lastAt(this: ArrayLike<unknown>, ok: (x: unknown, i: number, all: unknown) => unknown): number {
  let i = this.length - 1
  while (i >= 0 && !ok(this[i], i, this)) i--
  return i
}
for (const p of lists) {
  add(p, 'at', function (this: ArrayLike<unknown>, n: number) {
    const i = Math.trunc(n) || 0
    return this[i < 0 ? this.length + i : i]
  })
  add(p, 'findLastIndex', lastAt)
  add(p, 'findLast', function (this: ArrayLike<unknown>, ok: Parameters<typeof lastAt>[0]) {
    return this[lastAt.call(this, ok)]
  })
}
/** 只认四个角一样圆的写法，我们只用到这一种 */
if (typeof CanvasRenderingContext2D !== 'undefined')
  add(
    CanvasRenderingContext2D.prototype,
    'roundRect',
    function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 0) {
      const k = Math.min(r, w / 2, h / 2)
      this.moveTo(x + k, y)
      this.arcTo(x + w, y, x + w, y + h, k)
      this.arcTo(x + w, y + h, x, y + h, k)
      this.arcTo(x, y + h, x, y, k)
      this.arcTo(x, y, x + w, y, k)
      this.closePath()
    },
  )
export {}
