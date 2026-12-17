BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_registration_do] ADD [deducted_kg] DECIMAL(15,3),
[received_kg] DECIMAL(15,3);

-- A weighed truck with one DO took the whole weighing on that DO.
EXEC('UPDATE d SET d.[received_kg] = w.[gross_kg] - w.[tare_kg], d.[deducted_kg] = w.[deduction_kg]
FROM [dbo].[awb_registration_do] d
JOIN [dbo].[awb_weighing] w ON w.[registration_id] = d.[registration_id]
WHERE w.[status] = ''COMPLETED''
  AND (SELECT COUNT(*) FROM [dbo].[awb_registration_do] o WHERE o.[registration_id] = d.[registration_id]) = 1');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
