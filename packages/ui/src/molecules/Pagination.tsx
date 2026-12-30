import { t } from '@awb/i18n'
import { useId } from 'react'
import { DEFAULT_PAGE_SIZE } from '@awb/contracts'
import { Button } from '../atoms/Button'
import { Skeleton } from '../atoms/Skeleton'
import '../styles/components.css'

export interface ServerPagination {
  page: number
  limit?: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange: (limit: number) => void
  isLoading?: boolean
}

export function Pagination({
  page,
  limit = DEFAULT_PAGE_SIZE,
  total,
  onPageChange,
  onPageSizeChange,
  isLoading = false,
}: ServerPagination) {
  const id = useId()
  const pages = Math.max(1, Math.ceil(total / limit))
  const start = total === 0 || page > pages ? 0 : (page - 1) * limit + 1
  const end = start === 0 ? 0 : Math.min(page * limit, total)
  const sizes = [...new Set([20, 50, 100, limit])].sort((a, b) => a - b)

  return (
    <nav className="ui-pagination" aria-label={t('ui.table_pagination')}>
      <span className="ui-pagination-summary" aria-live="polite">
        {isLoading ? (
          <Skeleton
            style={{
              width: '7rem',
              height: '0.75rem',
            }}
          />
        ) : (
          t('ui.of_results', {
            start,
            end,
            total,
          })
        )}
      </span>
      <div className="ui-pagination-controls">
        <label htmlFor={id}>{t('ui.rows_per_page')}</label>
        <select
          id={id}
          aria-label={t('ui.rows_per_page')}
          value={limit}
          disabled={isLoading}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
        >
          {sizes.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
        <span className="ui-pagination-page">
          {isLoading ? (
            <Skeleton
              style={{
                width: '5rem',
                height: '0.75rem',
              }}
            />
          ) : (
            t('ui.page_of', {
              page,
              pages,
            })
          )}
        </span>
        <Button
          variant="secondary"
          size="sm"
          aria-label={t('ui.previous_page')}
          disabled={page <= 1 || isLoading}
          onClick={() => onPageChange(page - 1)}
        >
          {t('ui.previous')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          aria-label={t('ui.next_page')}
          disabled={page >= pages || isLoading}
          onClick={() => onPageChange(page + 1)}
        >
          {t('common.next')}
        </Button>
      </div>
    </nav>
  )
}
