import axios from 'axios'
import { currentLanguage } from '@awb/i18n'

export const axiosInstance = axios.create({
  baseURL: '/api',
  timeout: 15_000,
  headers: {
    Accept: 'application/json',
    'X-Language': currentLanguage(),
  },
})
