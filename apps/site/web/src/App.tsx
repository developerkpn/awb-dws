import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import AuthLayout from '@/layout/AuthLayout'
import BaseLayout from '@/layout/BaseLayout'
import LoadingState from '@/components/LoadingState'

const Login = lazy(() => import('@/pages/auth/login'))
const ForgotPassword = lazy(() => import('@/pages/auth/forgotPassword'))
const ListRegistration = lazy(() => import('@/pages/registration/listRegistration'))
const AddRegistration = lazy(() => import('@/pages/registration/addRegistration'))
const OverviewMaster = lazy(() => import('@/pages/master/overviewMaster'))
const ListMaster = lazy(() => import('@/pages/master/listMaster'))
const Weighbridge = lazy(() => import('@/pages/weighbridge/listWeighbridge'))
const WeighTruck = lazy(() => import('@/pages/weighbridge/weighTruck'))
const WeighTicket = lazy(() => import('@/pages/weighbridge/weighTicket'))
const Tcs = lazy(() => import('@/pages/tcs/listTcs'))
const OverviewReport = lazy(() => import('@/pages/report/overviewReport'))
const WeighingListReport = lazy(() => import('@/pages/report/weighingList'))
const La1Report = lazy(() => import('@/pages/report/la1'))
const GoodsReport = lazy(() => import('@/pages/report/goods'))
const OutstandingDoReport = lazy(() => import('@/pages/report/outstandingDo'))
const QcReport = lazy(() => import('@/pages/report/qc'))
const DriverBlacklistReport = lazy(() => import('@/pages/report/driverBlacklist'))
const Dashboard = lazy(() => import('@/pages/dashboard'))
const Admin = lazy(() => import('@/pages/admin'))
const NotFound = lazy(() => import('@/pages/notFound'))

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<LoadingState />}>
        <Routes>
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
          </Route>
          <Route element={<BaseLayout />}>
            <Route index element={<Navigate to="/registrations" replace />} />
            <Route path="/registrations" element={<ListRegistration />} />
            <Route path="/registrations/new" element={<AddRegistration />} />
            <Route path="/masters" element={<OverviewMaster />} />
            <Route path="/masters/:kind" element={<ListMaster />} />
            <Route path="/weighbridge" element={<Weighbridge />} />
            <Route path="/weighbridge/:registrationId" element={<WeighTruck />} />
            <Route path="/weighbridge/:registrationId/ticket" element={<WeighTicket />} />
            <Route path="/tcs" element={<Tcs />} />
            <Route path="/reports" element={<OverviewReport />} />
            <Route path="/reports/weighing-list" element={<WeighingListReport />} />
            <Route path="/reports/la1" element={<La1Report />} />
            <Route path="/reports/goods" element={<GoodsReport />} />
            <Route path="/reports/outstanding-do" element={<OutstandingDoReport />} />
            <Route path="/reports/qc" element={<QcReport />} />
            <Route path="/reports/driver-blacklist" element={<DriverBlacklistReport />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
