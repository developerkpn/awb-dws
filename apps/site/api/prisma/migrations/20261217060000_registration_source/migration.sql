BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_registration] ADD [source] NVARCHAR(10) NOT NULL CONSTRAINT [awb_registration_source_df] DEFAULT 'MANUAL',
[source_code] NVARCHAR(40);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_registration_source_code_idx] ON [dbo].[awb_registration]([source_code]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

