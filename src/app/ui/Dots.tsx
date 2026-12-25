/** 一格是固定多少人：红的还是赶不上，金的是这样安排以后能到家的。几种安排用同一把尺，摆在一起就看得出差多少。
 *  一列一列往右填，红的总是左边一整块 */
const COLS = 40
/** 一格多少人：整场排得进两三行 */
export const dotOf = (base: number): number => [10, 20, 50, 100, 200, 500].find((n) => base / n <= 100) ?? 1000

export function Dots({ left, base }: { left: number; base: number }) {
  const unit = dotOf(base),
    n = Math.max(1, Math.round(Math.max(base, left) / unit)),
    red = left < 1 ? 0 : Math.max(1, Math.round(left / unit)),
    rows = Math.ceil(n / COLS)
  return (
    <svg class="dots" viewBox={`0 0 ${COLS * 10 - 3} ${rows * 10 - 3}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <rect
          key={i}
          class={i < red ? 'is-red' : ''}
          x={Math.floor(i / rows) * 10}
          y={(i % rows) * 10}
          width="7"
          height="7"
          style={{ '--i': Math.min(i, 60) }}
        />
      ))}
    </svg>
  )
}
