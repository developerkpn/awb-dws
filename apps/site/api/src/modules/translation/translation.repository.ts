import type { TranslationRow } from '@awb/server-core'
import { prisma } from '../../config/prisma'

// SQL Server takes at most 2,100 parameters in one statement.
const BATCH = 300

export default {
  all: () =>
    prisma.translation.findMany({
      select: {
        key: true,
        language: true,
        text: true,
        defaultText: true,
      },
    }),
  async add(rows: TranslationRow[]) {
    for (let start = 0; start < rows.length; start += BATCH) {
      await prisma.translation.createMany({
        data: rows.slice(start, start + BATCH),
      })
    }
  },
  update: ({ key, language, text, defaultText }: TranslationRow) =>
    prisma.translation.update({
      where: {
        key_language: {
          key,
          language,
        },
      },
      data: {
        text,
        defaultText,
      },
    }),
}
