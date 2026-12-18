BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[awb_registration_do] ADD [po_item] NVARCHAR(10),
[po_number] NVARCHAR(20);

-- AlterTable
ALTER TABLE [dbo].[mst_contract] ADD [po_item] NVARCHAR(10),
[po_number] NVARCHAR(20);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_registration_do_po_number_idx] ON [dbo].[awb_registration_do]([po_number]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_contract_po_number_idx] ON [dbo].[mst_contract]([po_number]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

