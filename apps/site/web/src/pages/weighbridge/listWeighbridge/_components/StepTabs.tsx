import { weighingSteps, type WeighingStep } from '@awb/contracts'
import type { StepTabsProps } from '@/types/weighbridge'

export const STEP: Record<
  WeighingStep,
  {
    title: string
    hint: string
    empty: string
    emptyHint: string
  }
> = {
  FIRST: {
    title: 'Weigh in',
    hint: '1st weight · registered at the gate',
    empty: 'No trucks waiting to weigh in.',
    emptyHint: 'Trucks show up here as soon as they are registered at the gate.',
  },
  SECOND: {
    title: 'Weigh out',
    hint: '2nd weight · done loading or unloading',
    empty: 'No trucks waiting to weigh out.',
    emptyHint: 'Trucks show up here after their first weight, once loading or unloading is done.',
  },
}

export function StepTabs({ step, counts, onChange }: StepTabsProps) {
  return (
    <div role="tablist" aria-label="Weighing step" className="grid gap-3 sm:grid-cols-2">
      {weighingSteps.map((value, index) => {
        const active = step === value

        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(value)}
            className={`flex items-center gap-4 rounded-2xl border bg-white p-4 text-left transition-colors ${
              active
                ? 'border-brand-600 ring-1 ring-brand-600'
                : 'border-stone-200 hover:border-stone-300 hover:bg-stone-50'
            }`}
          >
            <span
              className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-lg font-semibold ${
                active ? 'bg-brand-600 text-white' : 'bg-stone-100 text-stone-500'
              }`}
            >
              {index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-stone-900">{STEP[value].title}</span>
              <span className="block truncate text-sm text-stone-500">{STEP[value].hint}</span>
            </span>
            <span className="shrink-0 text-right">
              <span
                className={`block text-2xl font-semibold tabular-nums ${
                  active ? 'text-brand-700' : 'text-stone-900'
                }`}
              >
                {counts?.[value] ?? '–'}
              </span>
              <span className="block text-xs text-stone-500">waiting</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
