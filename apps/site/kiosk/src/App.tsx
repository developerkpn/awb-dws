import { AppShell } from '@awb/ui'
import ExitScreen from '@/pages/exit'
import RegistrationScreen from '@/pages/registration'
import WeighingScreen from '@/pages/weighing'

// Display only: card taps, sensors and controllers are handled by site-api, which pushes lane state here.
export default function App() {
  // A kiosk at a weighbridge opens ?lane=WB1 and shows only that lane, full screen.
  if (new URLSearchParams(window.location.search).has('lane'))
    return (
      <div className="kiosk-full">
        <WeighingScreen />
      </div>
    )

  return (
    <AppShell
      title="AWB Kiosk"
      pages={[
        {
          key: 'registration',
          label: 'Registrasi',
          element: <RegistrationScreen />,
        },
        {
          key: 'weighing',
          label: 'Timbang',
          element: <WeighingScreen />,
        },
        {
          key: 'exit',
          label: 'Keluar',
          element: <ExitScreen />,
        },
      ]}
    />
  )
}
