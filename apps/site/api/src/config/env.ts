import { z } from 'zod'
import { queueTicketMode } from '@awb/contracts'
import { loadEnv } from '@awb/server-core'

export const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    HOST: z.string().default('127.0.0.1'),
    DATABASE_URL: z
      .string()
      .startsWith('sqlserver://', 'DATABASE_URL must be a SQL Server URL (sqlserver://...)'),
    SITE_ID: z.string().min(1).default('dev-site'),
    PREREG_API_URL: z.url().default('http://localhost:3000'),
    INTERNAL_SERVICE_KEY: z
      .string()
      .min(32)
      .default('development-internal-service-secret-key-12345'),
    SYNC_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).default(60000),
    SYNC_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
    SYNC_ENABLED: z.enum(['true', 'false']).default('false'),
    CONTROLLERS_ENABLED: z.enum(['true', 'false']).default('false'),
    INDICATORS: z.string().default('[]'),
    WB_STABLE_SECONDS: z.coerce.number().min(0.5).max(30).default(2),
    WB_STABLE_TOLERANCE_KG: z.coerce.number().min(0).max(1000).default(20),
    WB_MIN_CAPTURE_KG: z.coerce.number().min(0).default(500),
    WB_MAX_CAPTURE_KG: z.coerce.number().positive().default(100_000),
    WB_ZERO_MAX_KG: z.coerce.number().min(0).default(100),
    WB_ENTRY_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(1800).default(300),
    WB_TAP2_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(1800).default(300),
    KIOSK_OPERATOR_USERNAME: z.string().trim().min(1).max(100).default('kiosk'),
    WB_TARE_MARGIN_KG: z.coerce.number().min(0).max(10000).default(0),
    CCTV_ENABLED: z.enum(['true', 'false']).default('false'),
    FCM_SERVICE_ACCOUNT_PATH: z.string().trim().optional(),
    CCTV_TEST_ENDPOINTS: z.enum(['true', 'false']).default('false'),
    CCTV_RUNNER: z.enum(['docker', 'native']).default('docker'),
    CCTV_STREAM_IMAGE: z.string().trim().min(1).default('cctv-streamer:latest'),
    CCTV_PYTHON: z.string().trim().min(1).default('python'),
    CCTV_SCRIPT: z.string().trim().min(1).default('cctv/cctvtes.py'),
    CCTV_STREAM_HOST: z.string().trim().min(1).default('127.0.0.1'),
    CCTV_STREAM_IDLE_TIMEOUT_SECONDS: z.coerce.number().int().min(1).default(900),
    CCTV_STREAM_MAX_RUNTIME_SECONDS: z.coerce.number().int().min(1).default(900),
    CCTV_STALE_AFTER_SECONDS: z.coerce.number().min(1).default(5),
    CCTV_WINDOW_SECONDS: z.coerce.number().int().min(1).max(60).default(5),
    CCTV_RTSP_USER: z.string().default(''),
    CCTV_RTSP_PASSWORD: z.string().default(''),
    CCTV_REQUIRE_POSITION_LOCK: z.enum(['true', 'false']).default('false'),
    CCTV_POSITION_DRIFT_TOLERANCE: z.coerce.number().min(0).max(1).default(0.3),
    CCTV_JERRYCAN_BLOCKS: z.enum(['true', 'false']).default('true'),
    CCTV_ALWAYS_ON_PORTS: z
      .string()
      .trim()
      .regex(/^(\d{1,5}(\s*,\s*\d{1,5})*)?$/)
      .default(''),
    APP_ORIGIN: z.url().default('http://localhost:5174'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(12),
    SESSION_HOURS: z.coerce.number().int().min(1).max(24).default(12),
    SESSION_REMEMBER_DAYS: z.coerce.number().int().min(1).max(30).default(14),
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(1440).default(120),
    SAP_ODATA_BASE_URL: z.url().default('http://erpdev-gm.gamasap.com:8000'),
    SAP_SERVICE_USERNAME: z.string().optional(),
    SAP_SERVICE_PASSWORD: z.string().optional(),
    SAP_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(60000),
    // SAPBRIDGE schema read for upstream weighbridge tickets (ZWB_PARK); read only.
    SAP_ORACLE_CONNECT_STRING: z.string().trim().optional(),
    SAP_ORACLE_USERNAME: z.string().trim().optional(),
    SAP_ORACLE_PASSWORD: z.string().optional(),
    SITE_SAP_PLANTS: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^([A-Z0-9_]{1,10}(\s*,\s*[A-Z0-9_]{1,10})*)?$/)
      .default(''),
    SITE_WB_LOCATION: z.string().trim().max(10).optional(),
    SITE_COMPANY_CODE: z
      .string()
      .trim()
      .regex(/^[A-Z0-9]{1,4}$/)
      .default('EU'),
    SITE_LOCATION_CODE: z
      .string()
      .trim()
      .regex(/^[A-Z0-9]{1,4}$/)
      .default('K1'),
    SITE_COMPANY_NAME: z.string().trim().max(100).default(''),
    SITE_LOCATION_NAME: z.string().trim().max(150).default(''),
    SITE_COMPANY_ADDRESS: z.string().trim().max(300).default(''),
    SITE_BONDED_ZONE: z.enum(['true', 'false']).default('false'),
    SITE_WEIGHBRIDGES: z
      .string()
      .trim()
      .regex(/^[A-Z0-9-]{1,20}(,[A-Z0-9-]{1,20})*$/)
      .default('WB1'),
    SITE_REPORT_DAY_START: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .default('07:00'),
    MASTER_PULL_ENABLED: z.enum(['true', 'false']).default('false'),
    MASTER_PULL_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    REGISTRATION_QUEUE_TICKET: queueTicketMode.default('optional'),
  })
  .superRefine((value, ctx) => {
    const sapUrl = new URL(value.SAP_ODATA_BASE_URL)

    if (sapUrl.username || sapUrl.password) {
      ctx.addIssue({
        code: 'custom',
        message: 'SAP_ODATA_BASE_URL must not contain embedded credentials',
        path: ['SAP_ODATA_BASE_URL'],
      })
    }

    // Same rule as prereg: production reads erpprd over HTTPS, everything else reads erpdev.
    const sapHostAllowed =
      value.NODE_ENV === 'production'
        ? sapUrl.protocol === 'https:' && /^erpprd(?:[-.]|$)/i.test(sapUrl.hostname)
        : /^erpdev(?:[-.]|$)/i.test(sapUrl.hostname)

    if (!sapHostAllowed) {
      ctx.addIssue({
        code: 'custom',
        message:
          value.NODE_ENV === 'production'
            ? 'Production requires an HTTPS erpprd SAP OData origin'
            : 'Development and test require an erpdev SAP OData origin',
        path: ['SAP_ODATA_BASE_URL'],
      })
    }

    // Same rule as prereg: production reads SAPBRIDGE_P, everything else SAPBRIDGE_D.
    const oracleUser = value.SAP_ORACLE_USERNAME ?? ''

    if (
      oracleUser &&
      (value.NODE_ENV === 'production' ? /^sapbridge_d$/i : /^sapbridge_p$/i).test(oracleUser)
    ) {
      ctx.addIssue({
        code: 'custom',
        message:
          value.NODE_ENV === 'production'
            ? 'Production cannot use the development SAPBRIDGE_D schema'
            : 'Non-production cannot use the production SAPBRIDGE_P schema',
        path: ['SAP_ORACLE_USERNAME'],
      })
    }

    if (value.NODE_ENV === 'production' && oracleUser && !value.SITE_SAP_PLANTS) {
      ctx.addIssue({
        code: 'custom',
        message: 'Set the SAP plant codes of this site to check upstream tickets',
        path: ['SITE_SAP_PLANTS'],
      })
    }

    if (value.NODE_ENV !== 'test' && value.BCRYPT_ROUNDS < 10) {
      ctx.addIssue({
        code: 'custom',
        message: 'BCRYPT_ROUNDS must be at least 10',
        path: ['BCRYPT_ROUNDS'],
      })
    }

    if (value.NODE_ENV === 'production' && value.INTERNAL_SERVICE_KEY.startsWith('development-')) {
      ctx.addIssue({
        code: 'custom',
        message: 'Configure a production service key',
        path: ['INTERNAL_SERVICE_KEY'],
      })
    }

    if (
      value.NODE_ENV === 'production' &&
      value.SYNC_ENABLED === 'true' &&
      (!value.PREREG_API_URL.startsWith('https://') || value.SITE_ID === 'dev-site')
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Production synchronization needs an HTTPS HO URL and explicit site identity',
        path: ['PREREG_API_URL'],
      })
    }
  })

export const env = loadEnv(environmentSchema)
