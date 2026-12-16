BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_cctv_log] ADD [cctv_ip] NVARCHAR(50),
[jerrycan_count] INT,
[lock_truck_bbox] NVARCHAR(200),
[truck_count] INT;

-- AlterTable
ALTER TABLE [dbo].[mst_controller] ADD [cctv_ip] NVARCHAR(50);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
