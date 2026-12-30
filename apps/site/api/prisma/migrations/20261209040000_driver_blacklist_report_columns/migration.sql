BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[mst_driver] ADD [blacklist_reason] NVARCHAR(250),
[blacklisted_at] DATETIME2,
[company_code] NVARCHAR(20),
[company_name] NVARCHAR(150),
[location_code] NVARCHAR(20),
[location_name] NVARCHAR(150);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
