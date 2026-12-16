BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_weighing] DROP CONSTRAINT [awb_weighing_average_tare_count_df];
ALTER TABLE [dbo].[awb_weighing] DROP COLUMN [average_tare_count],
[average_tare_kg];
ALTER TABLE [dbo].[awb_weighing] ADD [reference_tare_count] INT NOT NULL CONSTRAINT [awb_weighing_reference_tare_count_df] DEFAULT 0,
[reference_tare_max_kg] DECIMAL(15,3),
[reference_tare_min_kg] DECIMAL(15,3);

-- AlterTable
ALTER TABLE [dbo].[mst_rfid_card] ADD [holder_name] NVARCHAR(100),
[is_security_card] BIT NOT NULL CONSTRAINT [mst_rfid_card_is_security_card_df] DEFAULT 0;

-- CreateTable
CREATE TABLE [dbo].[awb_weighing_hold] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [step] NVARCHAR(10) NOT NULL,
    [reason] NVARCHAR(20) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [awb_weighing_hold_status_df] DEFAULT 'PENDING',
    [weighbridge] NVARCHAR(20) NOT NULL,
    [kiosk_lane] NVARCHAR(20),
    [weight_kg] DECIMAL(15,3) NOT NULL,
    [checked_kg] DECIMAL(15,3) NOT NULL,
    [limit_min_kg] DECIMAL(15,3),
    [limit_max_kg] DECIMAL(15,3),
    [message] NVARCHAR(500) NOT NULL,
    [header] NVARCHAR(max) NOT NULL,
    [manual_reason] NVARCHAR(500),
    [operator_id] NVARCHAR(1000) NOT NULL,
    [captured_at] DATETIME2 NOT NULL,
    [manager_check_id] NVARCHAR(36),
    [decided_via] NVARCHAR(20),
    [decided_by] NVARCHAR(100),
    [security_card_number] NVARCHAR(40),
    [decided_at] DATETIME2,
    [notes] NVARCHAR(1000),
    [weighing_number] NVARCHAR(20),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_weighing_hold_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_weighing_hold_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [awb_weighing_hold_manager_check_id_key] UNIQUE NONCLUSTERED ([manager_check_id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_weighing_hold_registration_id_status_idx] ON [dbo].[awb_weighing_hold]([registration_id], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_weighing_hold_status_created_at_idx] ON [dbo].[awb_weighing_hold]([status], [created_at]);

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing_hold] ADD CONSTRAINT [awb_weighing_hold_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing_hold] ADD CONSTRAINT [awb_weighing_hold_operator_id_fkey] FOREIGN KEY ([operator_id]) REFERENCES [dbo].[mst_user]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

