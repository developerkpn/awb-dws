import type { BeritaAcaraInput } from '../types/tcs'

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/** Generates a standards-compliant single-page PDF document for Berita Acara F/QC-006. */
export function buildBeritaAcaraPdf(input: BeritaAcaraInput): Buffer {
  const lines: string[] = [
    `BERITA ACARA PEMERIKSAAN KUALITAS (${input.formNo})`,
    `No. BA      : ${input.baNumber}`,
    `Tanggal/Jam : ${input.heldAtWib} WIB`,
    `Komoditas   : ${input.commodityCode} - ${input.commodityName}`,
    `No. Tiket WB: ${input.wbTicketNo || '-'}`,
    `No. Polisi  : ${input.plateNumber || '-'}`,
    `Nama Supir  : ${input.driverName || '-'}`,
    `Relasi      : ${input.vendorName || '-'}`,
    `Petugas Hold: ${input.heldByName || '-'}`,
    `Catatan Hold: ${input.holdRemarks || '-'}`,
    '------------------------------------------------------------',
    'Parameter Kualitas:',
  ]

  for (const param of input.parameters) {
    const specPart = param.specText ? ` [Spec: ${param.specText}]` : ''
    const flagPart = param.outOfSpec ? ' *OUT OF SPEC*' : ''

    lines.push(`- ${param.label}: ${param.value || '-'}${specPart}${flagPart}`)
  }

  if (input.decision) {
    lines.push('------------------------------------------------------------')
    lines.push(`Keputusan   : ${input.decision.toUpperCase()}`)
    lines.push(`Diputuskan  : ${input.decidedBy || '-'}`)
    lines.push(`Waktu       : ${input.decidedAtWib || '-'} WIB`)
    lines.push(`Catatan     : ${input.decisionNote || '-'}`)
  }

  const streamOps = ['BT', '/F1 10 Tf', '40 780 Td', '15 TL']

  for (const line of lines) {
    streamOps.push(`(${escapePdfText(line.slice(0, 95))}) Tj T*`)
  }

  streamOps.push('ET')

  const streamContent = `${streamOps.join('\n')}\n`

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
  ]

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]

  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'))
    pdf += obj
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8')

  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'

  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return Buffer.from(pdf, 'utf8')
}
