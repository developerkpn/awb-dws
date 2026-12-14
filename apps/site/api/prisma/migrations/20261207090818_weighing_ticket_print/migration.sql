BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_weighing] ADD [ticket_print_count] INT NOT NULL CONSTRAINT [awb_weighing_ticket_print_count_df] DEFAULT 0;

-- CreateTable
CREATE TABLE [dbo].[awb_weighing_ticket_print] (
    [id] NVARCHAR(1000) NOT NULL,
    [weighing_id] NVARCHAR(1000) NOT NULL,
    [copy_number] INT NOT NULL,
    [printed_by] NVARCHAR(1000) NOT NULL,
    [printed_at] DATETIME2 NOT NULL CONSTRAINT [awb_weighing_ticket_print_printed_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [awb_weighing_ticket_print_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [awb_weighing_ticket_print_weighing_id_copy_number_key] UNIQUE NONCLUSTERED ([weighing_id],[copy_number])
);

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing_ticket_print] ADD CONSTRAINT [awb_weighing_ticket_print_weighing_id_fkey] FOREIGN KEY ([weighing_id]) REFERENCES [dbo].[awb_weighing]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing_ticket_print] ADD CONSTRAINT [awb_weighing_ticket_print_printed_by_fkey] FOREIGN KEY ([printed_by]) REFERENCES [dbo].[mst_user]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
