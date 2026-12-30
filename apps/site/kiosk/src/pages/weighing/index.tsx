import { useEffect, useState } from 'react'
import {
  laneScreenEvent,
  laneWeightEvent,
  type LaneScreenEvent,
  type LaneTruck,
  type LaneWeightEvent,
} from '@awb/contracts'
import type { Received } from '../../types/lane'
import './weighing.css'

/** A finished or failed weighing stays on screen this long before the kiosk goes back to idle. */
const RESULT_MS = 20_000

/** 18500 as "18500", the way the weighbridge display reads; "-" when there is no number. */
const kg = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === '' ? '-' : String(Math.round(Number(value)))

/** Fixed kg, percentages, or both: a percentage has no kg until the weight is split over the DOs. */
function deductionOf(truck: LaneTruck) {
  const percents = (truck.deductionPercents ?? []).map((percent) => `${percent}%`)

  if (!percents.length) return kg(truck.deductionKg ?? '0')

  return [...(Number(truck.deductionKg) ? [`${kg(truck.deductionKg)} KG`] : []), ...percents].join(
    ' + ',
  )
}

function useLane(lane: string) {
  const [screen, setScreen] = useState<Received<LaneScreenEvent> | null>(null)
  const [weight, setWeight] = useState<Received<LaneWeightEvent> | null>(null)
  const [held, setHeld] = useState<{ journeyId?: string; truck: LaneTruck } | null>(null)
  const [online, setOnline] = useState(false)

  useEffect(() => {
    const source = new EventSource(`/api/lanes/${encodeURIComponent(lane)}/events`)

    source.onopen = () => setOnline(true)
    source.onerror = () => setOnline(false)

    source.addEventListener('screen', (event) => {
      const parsed = laneScreenEvent.safeParse(JSON.parse(event.data))

      if (!parsed.success) return

      setScreen({
        ...parsed.data,
        receivedAt: Date.now(),
      })

      // Screens without a truck keep the truck of the same journey only.
      if (parsed.data.truck)
        setHeld({
          journeyId: parsed.data.journeyId,
          truck: parsed.data.truck,
        })
      else if (parsed.data.phase === 'IDLE') setHeld(null)
    })

    source.addEventListener('weight', (event) => {
      const parsed = laneWeightEvent.safeParse(JSON.parse(event.data))

      if (parsed.success)
        setWeight({
          ...parsed.data,
          receivedAt: Date.now(),
        })
    })

    return () => source.close()
  }, [lane])

  return {
    screen,
    weight,
    truck: held && screen && held.journeyId === screen.journeyId ? held.truck : null,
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

/** When an open session ends on the kiosk's clock: its length on the server, from when it arrived. */
const expiryOf = (screen: Received<LaneScreenEvent>) =>
  screen.expiresAt ? screen.receivedAt + Date.parse(screen.expiresAt) - Date.parse(screen.at) : null

/** What the lane shows now: a session past its expiry, or a result shown long enough, is idle again. */
function phaseOf(screen: Received<LaneScreenEvent> | null, now: number) {
  if (!screen) return 'IDLE'

  // A hold, or a barrier that did not open, stays: the truck is still on the bridge.
  if (screen.held) return 'FAULT'

  if (screen.needsHelp) return screen.phase

  const expiry = expiryOf(screen)

  if (['ENTRY_ALLOWED', 'TAP1_VERIFIED'].includes(screen.phase) && expiry !== null && expiry < now)
    return 'IDLE'

  if (
    ['EXIT_AUTHORIZED', 'COMMITTED', 'FAULT'].includes(screen.phase) &&
    now - screen.receivedAt > RESULT_MS
  )
    return 'IDLE'

  return screen.phase
}

function InfoRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="kiosk-row">
      <span className="kiosk-row-label">{label}</span>
      <span className="kiosk-row-value">{value || '\u00a0'}</span>
    </div>
  )
}

function DetailRow({ label, value, unit = 'KG' }: { label: string; value: string; unit?: string }) {
  return (
    <div className="kiosk-detail-row">
      <span>{label}</span>
      <span className="kiosk-detail-value">{value}</span>
      <small>{unit}</small>
    </div>
  )
}

/**
 * Unmanned weighing kiosk (UI-08/UI-19): open with ?lane=WB1. After the truck is let in at the entry barrier,
 * the first kiosk tap shows the truck and the second records the weight; a security card ends it instead.
 */
export default function WeighingScreen() {
  const lane = (new URLSearchParams(window.location.search).get('lane') ?? 'WB1').toUpperCase()
  const { screen, weight, truck: lastTruck, online } = useLane(lane)
  const now = useNow()
  const phase = phaseOf(screen, now)
  // The truck shows from the first kiosk tap on, not from the barrier tap (also when it taps in again).
  const truck = phase === 'IDLE' || phase === 'ENTRY_ALLOWED' ? null : lastTruck
  const expiry = screen ? expiryOf(screen) : null
  const fresh = weight && now - weight.receivedAt < 3_000
  const recorded = ['COMMITTED', 'EXIT_AUTHORIZED'].includes(phase) || !!screen?.held
  // A held weight without a weighing number broke a limit: it is shown but was not saved.
  const refused = !!screen?.held && !screen.weighingNumber

  const secondsLeft =
    expiry !== null && (phase === 'ENTRY_ALLOWED' || phase === 'TAP1_VERIFIED')
      ? Math.max(0, Math.ceil((expiry - now) / 1000))
      : null

  // After the weight is saved the screen keeps that weight; before, the live indicator.
  const shownKg = recorded && screen?.weightKg ? screen.weightKg : fresh ? weight.kg : null
  const second = truck?.step === 'SECOND'

  const beforeDeduction =
    shownKg === null
      ? null
      : second && truck.firstWeightKg
        ? Math.abs(Number(truck.firstWeightKg) - Number(shownKg))
        : shownKg

  // The larger weight comes first: a loaded truck weighs in heavier, an empty one weighs out heavier.
  const beforeDeductionNote =
    !second || !truck.firstWeightKg
      ? 'Sama dengan indikator'
      : Number(shownKg) > Number(truck.firstWeightKg)
        ? 'Indikator − timbang masuk'
        : 'Timbang masuk − indikator'

  const sameReader = screen?.sameReader

  const captureTap =
    sameReader === undefined ? 'untuk menimbang' : sameReader ? 'lagi' : 'di reader timbang'

  const prompt =
    phase === 'IDLE'
      ? 'Timbangan siap. Tap kartu di palang masuk untuk naik ke timbangan.'
      : phase === 'ENTRY_ALLOWED'
        ? 'Matikan mesin, turun, lalu tap kartu di kiosk.'
        : phase === 'TAP1_VERIFIED' && !truck
          ? 'Data truk tidak tampil. Hubungi petugas timbang.'
          : phase === 'TAP1_VERIFIED'
            ? `${screen?.notice ? `${screen.notice} ` : ''}Apakah data sudah benar? Jika benar, tap kartu supir ${captureTap}. Jika salah, tap kartu security.`
            : phase === 'CAPTURED'
              ? 'Merekam berat...'
              : recorded && !screen?.held
                ? `Berat tercatat${screen?.weighingNumber ? ` (${screen.weighingNumber})` : ''}. ${(screen?.message ?? 'Silakan kembali ke kendaraan.').replace(/^Berat tercatat\.?\s*/i, '')}`
                : (screen?.message ?? 'Perlu bantuan petugas timbang.')

  const tone =
    phase === 'FAULT' || (phase !== 'IDLE' && screen?.needsHelp)
      ? 'is-fault'
      : recorded
        ? 'is-success'
        : ''

  return (
    <section className="kiosk">
      <header className="kiosk-header">
        <img src="/kpn-corp.png" alt="KPN Corp" className="kiosk-logo" />
        <div className="kiosk-header-right">
          {truck && (
            <span className="kiosk-step">{second ? 'Timbang keluar' : 'Timbang masuk'}</span>
          )}
          <span className="kiosk-pill">
            Autonomous Weighbridge System <b>{lane}</b>
          </span>
          <span
            className={`kiosk-status ${online ? 'is-online' : 'is-offline'}`}
            title={online ? 'Terhubung' : 'Tidak terhubung ke server'}
          >
            {online ? 'Terhubung' : 'Tidak terhubung'}
          </span>
        </div>
      </header>

      {/* Before the driver taps at the kiosk, the layout stays with its fields empty. */}
      <div className="kiosk-rows">
        <InfoRow label="No. tiket" value={truck?.registrationNumber} />
        <InfoRow label="No. kendaraan" value={truck?.plateNumber} />
        <InfoRow label="Nama supir" value={truck?.driverName} />
        <InfoRow label="Supplier / customer" value={truck?.relationName} />
      </div>

      <div className="kiosk-cards">
        <div className="kiosk-card">
          <p className="kiosk-card-title is-blue">Indikator WB (kg)</p>
          <p
            className={`kiosk-card-number ${fresh && !weight.stable && !recorded ? 'is-moving' : ''}`}
          >
            {shownKg === null ? '-' : kg(shownKg)}
          </p>
          <p className="kiosk-card-note">
            {recorded
              ? refused
                ? 'Berat ditahan, belum tercatat'
                : 'Berat tercatat'
              : fresh
                ? weight.stable
                  ? 'Stabil'
                  : 'Belum stabil'
                : 'Timbangan tidak terbaca'}
          </p>
        </div>

        <div className="kiosk-card">
          <p className="kiosk-card-title is-green">Netto sebelum potongan (kg)</p>
          <p className="kiosk-card-number">{truck ? kg(beforeDeduction) : '\u00a0'}</p>
          <p className="kiosk-card-note">{truck ? beforeDeductionNote : '\u00a0'}</p>
        </div>

        <div className="kiosk-card kiosk-detail">
          <p className="kiosk-card-title">Detail penimbangan</p>
          <DetailRow label="Tarra default" value={truck ? kg(truck.defaultTareKg) : ''} />
          <DetailRow
            label="Tarra ulang"
            value={truck ? (truck.isTareChecked ? 'T' : 'F') : ''}
            unit=""
          />
          <DetailRow label="Timbang masuk" value={truck ? kg(truck.firstWeightKg) : ''} />
          <DetailRow
            label="Deduction (sales)"
            value={truck ? deductionOf(truck) : ''}
            unit={truck?.deductionPercents?.length ? '' : 'KG'}
          />
          <DetailRow label="Sortase" value={truck ? kg(truck.sortationKg) : ''} />
        </div>
      </div>

      <div className={`kiosk-prompt ${tone}`}>
        <p>{prompt}</p>
        {secondsLeft !== null && <small>Sisa waktu {secondsLeft} detik</small>}
      </div>
    </section>
  )
}
