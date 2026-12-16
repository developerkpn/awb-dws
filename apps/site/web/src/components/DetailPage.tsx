import { usePageCanvas } from '@/hooks/usePageCanvas'
import { ArrowLeft } from '@/ui/icons'
import type { DetailCardProps, DetailInfoProps, DetailPageProps } from '@/types/layout'

/** The frame of every detail card; it does not clip, so dropdowns inside can open past it. */
export const DETAIL_CARD = 'rounded-2xl border border-stone-200 bg-white shadow-sm'

const ASIDE_WIDTH = {
  md: 'xl:grid-cols-[minmax(0,1fr)_20rem]',
  lg: 'xl:grid-cols-[minmax(0,1fr)_24rem]',
}

/** A page about one record: white cards on a grey canvas, with an optional sticky panel on the right. */
export function DetailPage({
  back,
  title,
  subtitle,
  actions,
  alerts,
  aside,
  asideWidth = 'lg',
  children,
}: DetailPageProps) {
  usePageCanvas('muted')

  return (
    <div className="space-y-5">
      {(back || title || actions) && (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 space-y-2">
            {back && (
              <button
                type="button"
                onClick={back.onClick}
                className="flex items-center gap-1 text-sm text-stone-500 hover:text-stone-900"
              >
                <ArrowLeft className="size-4" />
                {back.label}
              </button>
            )}
            {title && (
              <h1 className="text-[1.625rem] font-semibold tracking-tight text-stone-900">
                {title}
              </h1>
            )}
            {subtitle && <div className="text-sm text-stone-500">{subtitle}</div>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}

      {alerts}

      {aside ? (
        <div className={`grid items-start gap-5 ${ASIDE_WIDTH[asideWidth]}`}>
          <div className="min-w-0 space-y-5">{children}</div>
          <div className="xl:sticky xl:top-0">{aside}</div>
        </div>
      ) : (
        <div className="space-y-5">{children}</div>
      )}
    </div>
  )
}

/** One section of a detail page: a tinted title bar, then the body. */
export function DetailCard({
  title,
  titleId,
  description,
  icon,
  action,
  flush,
  invalid,
  id,
  className = '',
  children,
}: DetailCardProps) {
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={`${DETAIL_CARD} ${invalid ? 'border-brand-200 ring-1 ring-brand-200' : ''} ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-stone-200 bg-stone-50 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {icon}
          <div className="min-w-0">
            <h2
              id={titleId}
              className="flex items-center gap-2 text-sm font-semibold text-stone-900"
            >
              {title}
            </h2>
            {description && <p className="mt-0.5 text-xs text-stone-500">{description}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className={flush ? '' : 'p-5'}>{children}</div>
    </section>
  )
}

/** A label over its value, for the read-only facts of a record; long values wrap. */
export function DetailInfo({ label, value, sub, icon, mono, className = '' }: DetailInfoProps) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd
        className={`mt-0.5 flex items-start gap-1.5 text-sm font-medium text-stone-900 ${mono ? 'font-mono' : ''}`}
      >
        {icon && <span className="flex h-5 shrink-0 items-center">{icon}</span>}
        <span className="min-w-0 break-words">
          {value || <span className="font-normal text-stone-400">—</span>}
        </span>
      </dd>
      {sub && <dd className="mt-0.5 truncate text-xs text-stone-500">{sub}</dd>}
    </div>
  )
}
