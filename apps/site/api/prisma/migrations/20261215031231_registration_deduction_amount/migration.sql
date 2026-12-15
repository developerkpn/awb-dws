BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_registration_do] ADD [deduction_kg] DECIMAL(15,3),
[deduction_percent] DECIMAL(9,3);

-- One amount per DO, as the weighing used them: kg rows add up, and % counts only on rows without kg.
EXEC(N'UPDATE o SET
    o.[deduction_kg] = (SELECT SUM(d.[deduction_kg]) FROM [dbo].[awb_registration_deduction] d
      WHERE d.[registration_do_id] = o.[id] AND d.[deduction_kg] IS NOT NULL),
    o.[deduction_percent] = (SELECT SUM(d.[percentage]) FROM [dbo].[awb_registration_deduction] d
      WHERE d.[registration_do_id] = o.[id] AND d.[deduction_kg] IS NULL AND d.[percentage] IS NOT NULL)
  FROM [dbo].[awb_registration_do] o');

-- DropForeignKey
ALTER TABLE [dbo].[awb_registration_deduction] DROP CONSTRAINT [awb_registration_deduction_registration_do_id_fkey];

-- DropTable
DROP TABLE [dbo].[awb_registration_deduction];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
