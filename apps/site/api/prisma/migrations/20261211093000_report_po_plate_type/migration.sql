BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[mst_vehicle] ADD [plate_type] NVARCHAR(5);

-- AlterTable
ALTER TABLE [dbo].[mst_contract] ADD [po_item] NVARCHAR(10),
[po_number] NVARCHAR(30);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
