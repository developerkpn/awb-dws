BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_weighing] ADD [first_weighbridge] NVARCHAR(20) NOT NULL CONSTRAINT [awb_weighing_first_weighbridge_df] DEFAULT '',
[is_over_tare] BIT NOT NULL CONSTRAINT [awb_weighing_is_over_tare_df] DEFAULT 0,
[second_weighbridge] NVARCHAR(20);

-- AlterTable
ALTER TABLE [dbo].[mst_commodity] ADD [check_tare] BIT NOT NULL CONSTRAINT [mst_commodity_check_tare_df] DEFAULT 0;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
