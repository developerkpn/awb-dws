import { DetailCard } from '@/components/DetailPage'
import type { SectionProps } from '@/types/registration'

export function Section({ id, step, title, description, action, invalid, children }: SectionProps) {
  return (
    <DetailCard
      id={`section-${id}`}
      titleId={`section-${id}-title`}
      title={title}
      description={description}
      action={action}
      invalid={invalid}
      className="scroll-mt-4"
      icon={
        step !== undefined && (
          <span
            aria-hidden="true"
            className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
              invalid ? 'bg-brand-600 text-white' : 'bg-stone-900 text-stone-50'
            }`}
          >
            {step}
          </span>
        )
      }
    >
      {children}
    </DetailCard>
  )
}
