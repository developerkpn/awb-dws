BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_registration] ADD [copra_count] DECIMAL(15,3),
[gunny_count] DECIMAL(15,3),
[material_stuffing] DECIMAL(15,3);

-- AlterTable
ALTER TABLE [dbo].[awb_registration_do] ADD [conversion_net] DECIMAL(15,3),
[conversion_unit] NVARCHAR(20),
[internal_number] NVARCHAR(30),
[q_standard] NVARCHAR(50),
[storage_code] NVARCHAR(30);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
