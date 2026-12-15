BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_weighing] ADD [average_tare_count] INT NOT NULL CONSTRAINT [awb_weighing_average_tare_count_df] DEFAULT 0,
[average_tare_kg] DECIMAL(15,3);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
