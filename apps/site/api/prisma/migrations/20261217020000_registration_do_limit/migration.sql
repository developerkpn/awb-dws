BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_registration_do] ADD [loading_note_planned_kg] DECIMAL(15,3),
[net_kg] DECIMAL(15,3),
[over_delivery_percent] DECIMAL(9,3);

-- A weighed truck with one DO counted its whole net on that DO.
EXEC('UPDATE d SET d.[net_kg] = w.[net_kg]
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
