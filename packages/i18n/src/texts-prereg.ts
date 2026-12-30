import prereg from '../texts/prereg.json'
import shared from '../texts/shared.json'
import type { StartingTexts } from './index'

export const preregTexts: StartingTexts = {
  ...shared,
  ...prereg,
}
