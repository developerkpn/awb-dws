import type { TranslationRow } from '@awb/server-core'
import { prisma } from '../../config/prisma'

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
  // Several instances can start at the same moment and add the same texts.
  add: (rows: TranslationRow[]) =>
    prisma.translation.createMany({
      data: rows,
      skipDuplicates: true,
    }),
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
