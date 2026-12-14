BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[awb_weighing] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [number] NVARCHAR(20) NOT NULL,
    [report_date] DATE NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [awb_weighing_status_df] DEFAULT 'OPEN',
    [first_weight_kg] DECIMAL(15,3) NOT NULL,
    [first_weighed_at] DATETIME2 NOT NULL,
    [first_weighed_by] NVARCHAR(1000) NOT NULL,
    [first_is_manual] BIT NOT NULL CONSTRAINT [awb_weighing_first_is_manual_df] DEFAULT 1,
    [second_weight_kg] DECIMAL(15,3),
    [second_weighed_at] DATETIME2,
    [second_weighed_by] NVARCHAR(1000),
    [second_is_manual] BIT,
    [gross_kg] DECIMAL(15,3),
    [tare_kg] DECIMAL(15,3),
    [deduction_kg] DECIMAL(15,3),
    [net_kg] DECIMAL(15,3),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_weighing_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_weighing_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [awb_weighing_registration_id_key] UNIQUE NONCLUSTERED ([registration_id]),
    CONSTRAINT [awb_weighing_number_key] UNIQUE NONCLUSTERED ([number])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_weighing_status_report_date_idx] ON [dbo].[awb_weighing]([status], [report_date]);

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing] ADD CONSTRAINT [awb_weighing_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing] ADD CONSTRAINT [awb_weighing_first_weighed_by_fkey] FOREIGN KEY ([first_weighed_by]) REFERENCES [dbo].[mst_user]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing] ADD CONSTRAINT [awb_weighing_second_weighed_by_fkey] FOREIGN KEY ([second_weighed_by]) REFERENCES [dbo].[mst_user]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
