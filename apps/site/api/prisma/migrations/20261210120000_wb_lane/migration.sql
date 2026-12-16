-- CreateTable
CREATE TABLE [dbo].[awb_wb_lane] (
    [lane] NVARCHAR(20) NOT NULL,
    [phase] NVARCHAR(30) NOT NULL CONSTRAINT [awb_wb_lane_phase_df] DEFAULT 'IDLE',
    [registration_id] NVARCHAR(36),
    [card_number] NVARCHAR(40),
    [step] NVARCHAR(10),
    [tap1_at] DATETIME2,
    [expires_at] DATETIME2,
    [weighing_number] NVARCHAR(20),
    [weight_kg] DECIMAL(12,3),
    [net_kg] DECIMAL(12,3),
    [message] NVARCHAR(500),
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_wb_lane_pkey] PRIMARY KEY CLUSTERED ([lane])
);
