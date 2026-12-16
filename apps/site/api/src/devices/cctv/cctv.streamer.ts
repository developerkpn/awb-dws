import { execFile, spawn } from 'node:child_process'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { connect } from 'node:net'
import { basename, dirname, resolve } from 'node:path'
import { env } from '../../config/env'
import type { StreamerHealth, StreamerLaunch } from '../../types/cctv'

/** The streamer saves its evidence frames under <root>/public/hasil_deteksi; the API serves them from there. */
export const framesDir = resolve(process.cwd(), 'public', 'hasil_deteksi')

const LOOPBACK = ['127.0.0.1', 'localhost', '::1']

/** Streamers on another host run always-on there: they are read, never started or stopped from here. */
export const streamsAreRemote = () => !LOOPBACK.includes(env.CCTV_STREAM_HOST.toLowerCase())

export function isAlwaysOnPort(port: number) {
  return env.CCTV_ALWAYS_ON_PORTS.split(',')
    .map((value) => Number(value.trim()))
    .includes(port)
}

/** Base URL of a streamer; an IPv6 host goes in brackets. */
const origin = (host: string, port: number) =>
  `http://${host.includes(':') ? `[${host}]` : host}:${port}`

export async function fetchHealthOnce(port: number, timeoutMs: number) {
  try {
    const response = await fetch(`${origin(env.CCTV_STREAM_HOST, port)}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    })

    if (!response.ok) return null

    const body: unknown = await response.json()

    return body && typeof body === 'object' ? (body as StreamerHealth) : null
  } catch {
    return null
  }
}

/** Up to three tries of 5 s: /health is known to miss under load. */
export async function fetchHealth(port: number) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const health = await fetchHealthOnce(port, 5000)

    if (health) return health

    if (attempt < 3) await new Promise((done) => setTimeout(done, 500))
  }

  return null
}

/** A raw TCP probe: something can hold the port without answering /health. */
export function portListening(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({
      host: env.CCTV_STREAM_HOST,
      port,
      timeout: 1000,
    })

    const finish = (open: boolean) => {
      socket.destroy()
      done(open)
    }

    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

export async function shutdownServer(port: number) {
  if (streamsAreRemote()) return

  try {
    await fetch(`${origin('127.0.0.1', port)}/shutdown`, {
      method: 'POST',
      signal: AbortSignal.timeout(2000),
    })
  } catch {
    // A streamer that is already gone has nothing to shut down.
  }
}

function scriptArgs(launch: StreamerLaunch) {
  return [
    '--mode',
    'serve',
    '--host',
    // In docker the container listens on all its interfaces; the host publishes the port on loopback only.
    env.CCTV_RUNNER === 'native' ? '127.0.0.1' : '0.0.0.0',
    '--port',
    String(launch.port),
    '--idle-timeout',
    String(env.CCTV_STREAM_IDLE_TIMEOUT_SECONDS),
    '--max-runtime',
    String(env.CCTV_STREAM_MAX_RUNTIME_SECONDS),
    '--commodity',
    launch.commodity,
    '--gate-type',
    launch.gateType,
    '--gate-pass-number',
    launch.gatePass,
    '--cameras',
    Object.entries(launch.cameras)
      .map(([label, ip]) => `${label}=${ip}`)
      .join(','),
    '--wb-station',
    launch.wbStation,
  ]
}

/** The camera login goes to the streamer as env, so it never shows in a process list. */
const childEnv = () => ({
  ...process.env,
  CCTV_RTSP_USER: env.CCTV_RTSP_USER,
  CCTV_RTSP_PASSWORD: env.CCTV_RTSP_PASSWORD,
})

function command(args: string[], port?: number): [string, string[]] {
  if (env.CCTV_RUNNER === 'native')
    return [env.CCTV_PYTHON, [resolve(process.cwd(), env.CCTV_SCRIPT), ...args]]

  mkdirSync(framesDir, { recursive: true })

  return [
    'docker',
    [
      'run',
      '--rm',
      '-e',
      'CCTV_RTSP_USER',
      '-e',
      'CCTV_RTSP_PASSWORD',
      ...(port ? ['--name', `cctv_stream_${port}`, '-p', `127.0.0.1:${port}:${port}`] : []),
      '-v',
      `${framesDir}:/public/hasil_deteksi`,
      env.CCTV_STREAM_IMAGE,
      ...args,
    ],
  ]
}

/** Starts one streamer for the cameras of a bridge; it stops itself after the idle and runtime limits. */
export function launchStreamer(launch: StreamerLaunch) {
  const [file, args] = command(scriptArgs(launch), launch.port)

  const child = spawn(file, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: childEnv(),
  })

  child.on('error', (error) => console.error(`[cctv] streamer on port ${launch.port}:`, error))
  child.unref()
}

/** Opens a camera's MJPEG on its streamer: the response, or null when the streamer cannot be reached. */
export function openStream(port: number, label: string) {
  const request = httpRequest({
    host: env.CCTV_STREAM_HOST,
    port,
    path: `/stream/${label}.mjpg`,
    timeout: 5000,
  })

  const response = new Promise<IncomingMessage | null>((done) => {
    request.on('response', done)
    request.on('timeout', () => request.destroy())
    request.on('error', () => done(null))
  })

  request.end()

  return {
    response,
    close: () => request.destroy(),
  }
}

/** One-off detection (--mode detect): the streamer prints the detections per camera as JSON. */
export function detectOnce(launch: Omit<StreamerLaunch, 'port'>, timeoutSeconds: number) {
  const args = [
    '--mode',
    'detect',
    '--cameras',
    Object.entries(launch.cameras)
      .map(([label, ip]) => `${label}=${ip}`)
      .join(','),
    '--timeout',
    String(timeoutSeconds),
    '--commodity',
    launch.commodity,
    '--gate-type',
    launch.gateType,
    '--gate-pass-number',
    launch.gatePass,
    '--wb-station',
    launch.wbStation,
  ]

  const [file, fullArgs] = command(args)

  return new Promise<unknown>((done, fail) => {
    execFile(
      file,
      fullArgs,
      {
        timeout: (timeoutSeconds + 60) * 1000,
        maxBuffer: 20 * 1024 * 1024,
        windowsHide: true,
        env: childEnv(),
      },
      (error, stdout) => {
        if (error) return fail(error)

        try {
          done(JSON.parse(stdout))
        } catch (parseError) {
          fail(parseError)
        }
      },
    )
  })
}

/** Copies the chosen frames under evidence/<registration>, so the streamer's own clean-up cannot remove them. */
export function keepEvidence(paths: string[], registrationId: string) {
  const target = resolve(framesDir, 'evidence', registrationId)

  return paths.map((path) => {
    const relative = path.replace(/\\/g, '/').replace(/^public\/hasil_deteksi\//, '')

    if (relative.includes('..')) return path

    const source = resolve(framesDir, relative)

    if (!existsSync(source)) return path

    const name = `${basename(dirname(source))}_${basename(source)}`

    try {
      mkdirSync(target, { recursive: true })
      copyFileSync(source, resolve(target, name))

      return `public/hasil_deteksi/evidence/${registrationId}/${name}`
    } catch {
      return path
    }
  })
}
