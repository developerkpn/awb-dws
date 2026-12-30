import { t } from '@awb/i18n'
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
    title: t('weighbridge.weigh_in'),
    hint: t('weighbridge.1st_weight_registered_at'),
    empty: t('weighbridge.no_trucks_waiting_to_weigh'),
    emptyHint: t('weighbridge.trucks_show_up_here_as'),
  },
  SECOND: {
    title: t('weighbridge.weigh_out'),
    hint: t('weighbridge.2nd_weight_done_loading'),
    empty: t('common.no_trucks_waiting_to_weigh'),
    emptyHint: t('weighbridge.trucks_show_up_here_after'),
  },
}

export function StepTabs({ step, counts, onChange }: StepTabsProps) {
  return (
    <div
      role="tablist"
      aria-label={t('weighbridge.weighing_step')}
      className="grid gap-3 sm:grid-cols-2"
    >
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
              <span className="block text-xs text-stone-500">{t('weighbridge.waiting')}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
