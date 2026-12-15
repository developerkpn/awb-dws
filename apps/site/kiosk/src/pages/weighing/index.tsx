import { useEffect, useState } from 'react'
import {
  laneScreenEvent,
  laneWeightEvent,
  type LaneScreenEvent,
  type LaneWeightEvent,
} from '@awb/contracts'
import './weighing.css'

/** A finished or failed weighing stays on screen this long before the kiosk goes back to idle. */
const RESULT_MS = 20_000

const kg = (value: string | null | undefined) =>
  value ? `${Number(value).toLocaleString('id-ID')} kg` : '-'

function useLane(lane: string) {
  const [screen, setScreen] = useState<LaneScreenEvent | null>(null)
  const [weight, setWeight] = useState<LaneWeightEvent | null>(null)
  const [online, setOnline] = useState(false)

  useEffect(() => {
    const source = new EventSource(`/api/lanes/${encodeURIComponent(lane)}/events`)

    source.onopen = () => setOnline(true)
    source.onerror = () => setOnline(false)

    source.addEventListener('screen', (event) => {
      const parsed = laneScreenEvent.safeParse(JSON.parse(event.data))

      if (parsed.success) setScreen(parsed.data)
    })

    source.addEventListener('weight', (event) => {
      const parsed = laneWeightEvent.safeParse(JSON.parse(event.data))

      if (parsed.success) setWeight(parsed.data)
    })

    return () => source.close()
  }, [lane])

  return {
    screen,
    weight,
    online,
  }
}

function useNow() {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000)

    return () => clearInterval(timer)
  }, [])

  return now
}

/** What the lane shows now: a session past its expiry, or a result shown long enough, is idle again. */
function phaseOf(screen: LaneScreenEvent | null, now: number) {
  if (!screen) return 'IDLE'

  if (
    ['ENTRY_ALLOWED', 'TAP1_VERIFIED'].includes(screen.phase) &&
    screen.expiresAt &&
    Date.parse(screen.expiresAt) < now
  )
    return 'IDLE'

  if (
    ['EXIT_AUTHORIZED', 'COMMITTED', 'FAULT'].includes(screen.phase) &&
    now - Date.parse(screen.at) > RESULT_MS
  )
    return 'IDLE'

  return screen.phase
}

function LiveWeight({ weight, now }: { weight: LaneWeightEvent | null; now: number }) {
  const fresh = weight && now - Date.parse(weight.at) < 3_000

  return (
    <div className={`kiosk-weight ${fresh && weight.stable ? 'is-stable' : ''}`}>
      <span>{fresh ? kg(weight.kg) : 'Timbangan tidak terbaca'}</span>
      {fresh && <small>{weight.stable ? 'Stabil' : 'Belum stabil'}</small>}
    </div>
  )
}

/**
 * Unmanned weighing kiosk (UI-08/UI-19): open with ?lane=WB1. After the truck is let in at the entry barrier,
 * the first kiosk tap shows the truck and the second records the weight.
 */
export default function WeighingScreen() {
  const lane = (new URLSearchParams(window.location.search).get('lane') ?? 'WB1').toUpperCase()
  const { screen, weight, online } = useLane(lane)
  const now = useNow()
  const phase = phaseOf(screen, now)
  const truck = screen?.truck

  const secondsLeft =
    screen?.expiresAt && (phase === 'ENTRY_ALLOWED' || phase === 'TAP1_VERIFIED')
      ? Math.max(0, Math.ceil((Date.parse(screen.expiresAt) - now) / 1000))
      : null

  return (
    <section className="kiosk">
      <header className="kiosk-header">
        <strong>Timbangan {lane}</strong>
        <span className={online ? 'kiosk-online' : 'kiosk-offline'}>
          {online ? 'Terhubung' : 'Tidak terhubung ke server'}
        </span>
      </header>

      {phase === 'IDLE' && (
        <div className="kiosk-body">
          <p className="kiosk-title">Timbangan siap</p>
          <p>Tap kartu di palang masuk untuk naik ke timbangan.</p>
          <LiveWeight weight={weight} now={now} />
        </div>
      )}

      {phase === 'ENTRY_ALLOWED' && (
        <div className="kiosk-body">
          <p className="kiosk-title">Silakan naik ke timbangan</p>
          {truck && <p className="kiosk-big">{truck.plateNumber}</p>}
          <p>{screen?.message ?? 'Matikan mesin, turun, lalu tap kartu di kiosk.'}</p>
          <LiveWeight weight={weight} now={now} />
          {secondsLeft !== null && <p className="kiosk-muted">Sisa waktu {secondsLeft} detik</p>}
        </div>
      )}

      {(phase === 'TAP1_VERIFIED' || phase === 'CAPTURED') && (
        <div className="kiosk-body">
          <p className="kiosk-title">
            {truck?.step === 'SECOND' ? 'Timbang keluar' : 'Timbang masuk'}
          </p>
          {truck && (
            <dl className="kiosk-truck">
              <dt>Plat</dt>
              <dd>{truck.plateNumber}</dd>
              <dt>Supir</dt>
              <dd>{truck.driverName || '-'}</dd>
              <dt>Registrasi</dt>
              <dd>{truck.registrationNumber}</dd>
              <dt>DO</dt>
              <dd>{truck.doNumbers.join(', ') || '-'}</dd>
              <dt>Komoditi</dt>
              <dd>{truck.commodityName ?? '-'}</dd>
            </dl>
          )}
          <LiveWeight weight={weight} now={now} />
          <p className="kiosk-message">
            {phase === 'CAPTURED' ? 'Merekam berat...' : screen?.message}
          </p>
          {secondsLeft !== null && <p className="kiosk-muted">Sisa waktu {secondsLeft} detik</p>}
        </div>
      )}

      {(phase === 'COMMITTED' || phase === 'EXIT_AUTHORIZED') && (
        <div className="kiosk-body kiosk-success">
          <p className="kiosk-title">Berat tercatat</p>
          <p className="kiosk-big">{kg(screen?.weightKg)}</p>
          <p>Nomor timbang {screen?.weighingNumber}</p>
          {screen?.netKg && <p>Netto {kg(screen.netKg)}</p>}
          <p className="kiosk-message">{screen?.message ?? 'Silakan kembali ke kendaraan.'}</p>
        </div>
      )}

      {phase === 'FAULT' && (
        <div className="kiosk-body kiosk-fault">
          <p className="kiosk-title">Perlu bantuan petugas</p>
          <p className="kiosk-message">{screen?.message}</p>
        </div>
      )}
    </section>
  )
}
