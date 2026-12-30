import shared from '../texts/shared.json'
import site from '../texts/site.json'
import type { StartingTexts } from './index'

export const siteTexts: StartingTexts = {
  ...shared,
  ...site,
}
