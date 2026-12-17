BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[awb_prereg_truck] (
    [truck_code] NVARCHAR(11) NOT NULL,
    [kind] NVARCHAR(3) NOT NULL,
    [status] NVARCHAR(10) NOT NULL,
    [registration_number] NVARCHAR(60) NOT NULL,
    [partner_code] NVARCHAR(40) NOT NULL,
    [partner_name] NVARCHAR(200) NOT NULL,
    [driver_license_number] NVARCHAR(40),
    [driver_name] NVARCHAR(200),
    [plate_number] NVARCHAR(20),
    [loading_date] NVARCHAR(10),
    [payload] NVARCHAR(max) NOT NULL,
    [sequence_number] INT NOT NULL,
    [changed_at] DATETIME2 NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_prereg_truck_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_prereg_truck_pkey] PRIMARY KEY CLUSTERED ([truck_code])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_prereg_truck_registration_number_idx] ON [dbo].[awb_prereg_truck]([registration_number]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

