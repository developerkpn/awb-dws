BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_weighing_ticket_print] ADD [reason] NVARCHAR(150);

-- CreateTable
CREATE TABLE [dbo].[awb_weighing_correction] (
    [id] NVARCHAR(1000) NOT NULL,
    [weighing_id] NVARCHAR(1000) NOT NULL,
    [reason] NVARCHAR(500) NOT NULL,
    [changes] NVARCHAR(max) NOT NULL,
    [corrected_by] NVARCHAR(1000) NOT NULL,
    [corrected_at] DATETIME2 NOT NULL CONSTRAINT [awb_weighing_correction_corrected_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [awb_weighing_correction_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_weighing_correction_weighing_id_corrected_at_idx] ON [dbo].[awb_weighing_correction]([weighing_id], [corrected_at]);

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing_correction] ADD CONSTRAINT [awb_weighing_correction_weighing_id_fkey] FOREIGN KEY ([weighing_id]) REFERENCES [dbo].[awb_weighing]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing_correction] ADD CONSTRAINT [awb_weighing_correction_corrected_by_fkey] FOREIGN KEY ([corrected_by]) REFERENCES [dbo].[mst_user]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
