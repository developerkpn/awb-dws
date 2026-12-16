BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[awb_journey_event] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(36) NOT NULL,
    [registration_number] NVARCHAR(20),
    [plate_number] NVARCHAR(20),
    [event] NVARCHAR(40) NOT NULL,
    [source] NVARCHAR(20) NOT NULL,
    [flow_code] NVARCHAR(20),
    [from_stage_code] NVARCHAR(30),
    [stage_code] NVARCHAR(30),
    [done_by] NVARCHAR(36),
    [actor] NVARCHAR(100),
    [card_number] NVARCHAR(40),
    [weighbridge] NVARCHAR(20),
    [weight_kg] DECIMAL(15,3),
    [message] NVARCHAR(500),
    [detail] NVARCHAR(max),
    [occurred_at] DATETIME2 NOT NULL CONSTRAINT [awb_journey_event_occurred_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_journey_event_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_journey_event_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_journey_event_registration_id_occurred_at_idx] ON [dbo].[awb_journey_event]([registration_id], [occurred_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_journey_event_event_occurred_at_idx] ON [dbo].[awb_journey_event]([event], [occurred_at]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

