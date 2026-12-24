/** 协调会单底下填单价：包车每辆多少、引导员每人多少。跟着网址走，只改钱，人数不重算 */
import { busFee } from '../state/scenario.ts'
import { num, scenario, set } from '../state/store.ts'

export function Fee({
  unit = '元',
  name,
  value,
  hint,
  max,
  put,
}: {
  unit?: string
  name: string
  value: number | undefined
  /** 没填时框里浅色写什么 */ hint: string
  max: number
  put: (x: number | undefined) => void
}) {
  return (
    <label>
      <span>{name}</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        step={1}
        placeholder={hint}
        value={value ?? ''}
        onChange={(e) => {
          const n = Math.round(Number(e.currentTarget.value))
          put(n >= 1 ? Math.min(max, n) : undefined)
          // 清空、填了零的，框里也跟着空出来
          e.currentTarget.value = n >= 1 ? String(Math.min(max, n)) : ''
        }}
      />
      <span>{unit}</span>
    </label>
  )
}

export function Fees({ bus = true }: { bus?: boolean }) {
  const s = scenario.value
  return (
    <div class="fees">
      <p class="fees-in">
        {bus && (
          <Fee
            name="包车每辆"
            value={s.busYuan}
            hint={num(busFee({}))}
            max={99999}
            put={(busYuan) => set({ busYuan })}
          />
        )}
        <Fee name="引导员每人" value={s.crewYuan} hint="没填" max={9999} put={(crewYuan) => set({ crewYuan })} />
      </p>
      <p class="note">
        {bus && s.busYuan == null && `包车先按每辆 ${num(busFee({}))} 元估，待核价，拿到报价就改成自己的。`}
        {s.crewYuan == null && '引导员工钱没填，单子上写「不含引导员工钱」。'}
        协调会单的「人和钱」照这里算。
      </p>
    </div>
  )
}
