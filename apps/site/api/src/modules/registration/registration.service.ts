import { MobileApiError } from '../../lib/mobile-response'
import driverBlacklistService from '../driver-blacklist/driver-blacklist.service'
import registrationRepository from './registration.repository'
import type { z } from 'zod'
import type { createRegistrationSchema } from './registration.schema'

export default {
  async registerVehicle(
    input: z.infer<typeof createRegistrationSchema>,
    actor = 'registration_operator',
  ) {
    const licenseNumber = (
      input.license_number ??
      input.license_no ??
      input.sim_number ??
      ''
    ).trim()

    const plateNumber = (input.plate_number ?? input.truck_number ?? '').trim()

    const activeBlacklist = await driverBlacklistService.findActiveBlacklistByLicense(licenseNumber)

    if (activeBlacklist) {
      const reasonSuffix = activeBlacklist.remarks
        ? ` Alasan blacklist: ${activeBlacklist.remarks}`
        : ''

      const message = `Supir ini telah di-BLACKLIST karena pelanggaran CCTV. Tidak diizinkan masuk.${reasonSuffix}`

      throw new MobileApiError(message, 422, {
        license_number: [message],
      })
    }

    const cardNo = input.card_no?.trim() || null

    if (cardNo) {
      const card = await registrationRepository.findCardByNo(cardNo)

      if (card && card.status !== 'available') {
        throw new MobileApiError('Kartu RFID sedang dipakai oleh kendaraan lain.', 422, {
          card_no: ['Kartu RFID sedang dipakai oleh kendaraan lain.'],
        })
      }

      const activeUsing = await registrationRepository.findActiveRegistrationUsingCard(cardNo)

      if (activeUsing) {
        throw new MobileApiError('Kartu RFID masih terhubung ke registrasi aktif.', 422, {
          card_no: ['Kartu RFID masih terhubung ke registrasi aktif.'],
        })
      }
    }

    const flow = await registrationRepository.findActiveCommodityFlow(
      input.commodity_code,
      input.transaction_type,
    )

    if (!flow || flow.stages.length === 0) {
      throw new MobileApiError(
        `No active flow configured for ${input.commodity_code.toUpperCase()} (${input.transaction_type}).`,
        422,
      )
    }

    const wbInStage = flow.stages.find((s) => s.stageCode === 'wb_in')
    const firstNonGateStage = flow.stages.find((s) => s.stageCode !== 'regist_in')
    const initialStage = wbInStage ?? firstNonGateStage ?? flow.stages[0]!

    const initialStatus =
      initialStage.stageCode === 'wb_in' || initialStage.stageCode === 'wb_out'
        ? initialStage.stageCode
        : 'active'

    const wbTicketNo = input.wb_ticket_no?.trim() || null

    const registration = await registrationRepository.createRegistrationWithCardAndWeighing({
      cardNo,
      registrationData: {
        commodityId: flow.commodityId,
        flowId: flow.id,
        transactionType: input.transaction_type,
        transactionCode: input.transaction_code ?? input.transaction_type,
        wbTicketNo,
        plateNumber,
        licenseNumber,
        doWbNumber: input.do_wb_number ?? null,
        driverName: input.driver_name,
        cardNo,
        commodityCode: flow.commodity.code,
        commodityName: flow.commodity.name,
        transporterCode: input.transporter_code ?? null,
        transporterName: input.transporter_name ?? null,
        vendorCode: input.vendor_code ?? null,
        vendorName: input.vendor_name ?? null,
        originEstate: input.origin_estate ?? null,
        currentStageIndex: initialStage.stepOrder,
        registStatus: initialStatus,
        createdBy: actor,
        updatedBy: actor,
      },
      weighingData: wbTicketNo
        ? {
            gatePassNumber: wbTicketNo,
            doNumbers: input.do_wb_number ?? null,
            contractNo: input.contract_no ?? null,
            tonaseKebun: input.tonase_kebun ?? null,
          }
        : null,
    })

    return {
      registration_id: registration.id,
      wb_ticket_no: registration.wbTicketNo,
      plate_number: registration.plateNumber,
      license_number: registration.licenseNumber,
      driver_name: registration.driverName,
      commodity_code: registration.commodityCode,
      commodity_name: registration.commodityName,
      transaction_type: registration.transactionType,
      regist_status: registration.registStatus,
      current_stage_index: registration.currentStageIndex,
      current_stage_code: initialStage.stageCode,
    }
  },
}
