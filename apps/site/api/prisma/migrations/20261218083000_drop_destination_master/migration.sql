BEGIN TRY

BEGIN TRAN;

-- DropTable
DROP TABLE [dbo].[mst_destination];

-- Clean stale pull statuses for masters no longer exposed in Data Master
DELETE FROM [dbo].[sys_master_pull] WHERE [kind] IN (N'destination', N'transactionType');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

