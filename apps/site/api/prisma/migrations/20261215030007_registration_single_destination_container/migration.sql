BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_registration] ADD [container_number] NVARCHAR(30),
[container_seal_number] NVARCHAR(50),
[destination_code] NVARCHAR(20),
[destination_name] NVARCHAR(100);

-- Keep the first destination and container of each registration; WB.NET has one of each per truck.
EXEC(N'UPDATE r SET
    r.[destination_code] = d.[code],
    r.[destination_name] = d.[name]
  FROM [dbo].[awb_registration] r
  JOIN [dbo].[awb_registration_destination] d ON d.[registration_id] = r.[id]
  WHERE d.[line_number] = (SELECT MIN(x.[line_number]) FROM [dbo].[awb_registration_destination] x WHERE x.[registration_id] = r.[id])');

EXEC(N'UPDATE r SET
    r.[container_number] = c.[container_number],
    r.[container_seal_number] = c.[seal_number]
  FROM [dbo].[awb_registration] r
  JOIN [dbo].[awb_registration_container] c ON c.[registration_id] = r.[id]
  WHERE c.[line_number] = (SELECT MIN(x.[line_number]) FROM [dbo].[awb_registration_container] x WHERE x.[registration_id] = r.[id])');

-- DropForeignKey
ALTER TABLE [dbo].[awb_registration_container] DROP CONSTRAINT [awb_registration_container_registration_id_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[awb_registration_destination] DROP CONSTRAINT [awb_registration_destination_registration_id_fkey];

-- DropTable
DROP TABLE [dbo].[awb_registration_container];

-- DropTable
DROP TABLE [dbo].[awb_registration_destination];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
