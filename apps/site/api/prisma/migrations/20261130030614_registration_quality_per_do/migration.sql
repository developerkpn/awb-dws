BEGIN TRY

BEGIN TRAN;

-- QC rows hang off the DO line now. Rows saved per registration move to its first DO; the
-- statements on the new columns run through EXEC so they compile after the columns exist.
ALTER TABLE [dbo].[awb_registration_quality] ADD [is_net_deduction] BIT NOT NULL CONSTRAINT [awb_registration_quality_is_net_deduction_df] DEFAULT 0,
[registration_do_id] NVARCHAR(1000) NULL;

EXEC(N'UPDATE q SET
    q.[registration_do_id] = d.[id],
    q.[is_net_deduction] = CASE WHEN UPPER(LTRIM(RTRIM(q.[net_deduction]))) IN (''Y'', ''YES'', ''1'') THEN 1 ELSE 0 END
  FROM [dbo].[awb_registration_quality] q
  JOIN [dbo].[awb_registration_do] d ON d.[registration_id] = q.[registration_id]
  WHERE d.[line_number] = (
    SELECT MIN(x.[line_number]) FROM [dbo].[awb_registration_do] x WHERE x.[registration_id] = q.[registration_id]
  )');

EXEC(N'DELETE FROM [dbo].[awb_registration_quality] WHERE [registration_do_id] IS NULL');

-- DropForeignKey
ALTER TABLE [dbo].[awb_registration_quality] DROP CONSTRAINT [awb_registration_quality_registration_id_fkey];

-- DropIndex
ALTER TABLE [dbo].[awb_registration_quality] DROP CONSTRAINT [awb_registration_quality_registration_id_line_number_key];

-- AlterTable
ALTER TABLE [dbo].[awb_registration_quality] DROP COLUMN [net_deduction],
[registration_id];

EXEC(N'ALTER TABLE [dbo].[awb_registration_quality] ALTER COLUMN [registration_do_id] NVARCHAR(1000) NOT NULL');

-- CreateTable
CREATE TABLE [dbo].[mst_commodity_quality] (
    [id] NVARCHAR(1000) NOT NULL,
    [commodity_id] NVARCHAR(1000) NOT NULL,
    [quality_code] NVARCHAR(20) NOT NULL,
    [is_net_deduction] BIT NOT NULL CONSTRAINT [mst_commodity_quality_is_net_deduction_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_commodity_quality_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_commodity_quality_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_commodity_quality_commodity_id_quality_code_key] UNIQUE NONCLUSTERED ([commodity_id],[quality_code])
);

-- CreateIndex
EXEC(N'ALTER TABLE [dbo].[awb_registration_quality] ADD CONSTRAINT [awb_registration_quality_registration_do_id_line_number_key] UNIQUE NONCLUSTERED ([registration_do_id], [line_number])');

-- AddForeignKey
EXEC(N'ALTER TABLE [dbo].[awb_registration_quality] ADD CONSTRAINT [awb_registration_quality_registration_do_id_fkey] FOREIGN KEY ([registration_do_id]) REFERENCES [dbo].[awb_registration_do]([id]) ON DELETE CASCADE ON UPDATE CASCADE');

-- AddForeignKey
ALTER TABLE [dbo].[mst_commodity_quality] ADD CONSTRAINT [mst_commodity_quality_commodity_id_fkey] FOREIGN KEY ([commodity_id]) REFERENCES [dbo].[mst_commodity]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
