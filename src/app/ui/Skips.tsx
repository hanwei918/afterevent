/** 接驳车开往哪几处：交管不让停、不想去的，在这里排除，去处当场重新挑 */
import { signal } from '@preact/signals'
import { about, busy, model, scenario, set, shown } from '../state/store.ts'
import { bareText, placeText } from '../text/text.ts'

/** 排除之前剩多少人：排除以后好说代价 */
const was = signal<number | null>(null)

export function Skips() {
  const s = scenario.value,
    v = shown.value,
    off = s.skip ?? []
  if (!s.buses || (!v?.shuttle && !off.length)) return null
  const S = model.packs.networks[s.service].stations,
    ready = !busy.value && v?.scenario.buses === s.buses && (v.scenario.skip ?? []).length === off.length,
    left = v?.totals.strandedAll
  return (
    <div class="skips no-print">
      <p>不想让车去哪一处，点一下排除，去处当场重新挑。</p>
      <p class="skips-row">
        {v?.shuttle?.stops.map((x) => (
          <button
            key={x.stop}
            class="quiet"
            disabled={!ready}
            onClick={() => {
              if (!off.length && left != null) was.value = left
              set({ skip: [...off, S[x.stop].n] })
            }}
          >
            不去{placeText(S[x.stop].n)}
          </button>
        ))}
      </p>
      {off.length > 0 && (
        <p class="note" aria-live="polite">
          已排除{off.map(bareText).join('、')}。
          {!ready || left == null
            ? '正在重新挑去处……'
            : was.value != null
              ? `排除前剩约 ${about(was.value)} 人，现在剩约 ${about(left)} 人。`
              : `现在剩约 ${about(left)} 人。`}
          <button class="link" onClick={() => set({ skip: undefined })}>
            都放回来
          </button>
        </p>
      )}
    </div>
  )
}
