import { Link } from 'react-router'
import { PageHeader } from '@/ui/Card'
import { REPORT_LIST } from '@/utils/report'

export default function OverviewReport() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        subtitle="Reports that replace the WB.NET and TCS reports. Open one from the menu."
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {REPORT_LIST.map((report) => (
          <Link
            key={report.to}
            to={report.to}
            className="flex flex-col gap-1 rounded-2xl border border-stone-200 bg-white p-5 hover:border-brand-200"
          >
            <span className="font-semibold text-stone-900">{report.label}</span>
            <span className="text-sm text-stone-500">{report.description}</span>
          </Link>
        ))}
      </div>
    </div>
  )
}
