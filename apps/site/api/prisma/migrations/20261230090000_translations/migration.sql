BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[mst_user] ADD [language] NVARCHAR(5) NOT NULL CONSTRAINT [mst_user_language_df] DEFAULT 'id';

-- CreateTable
CREATE TABLE [dbo].[mst_translation] (
    [text_key] NVARCHAR(120) NOT NULL,
    [language] NVARCHAR(5) NOT NULL,
    [text] NVARCHAR(1000) NOT NULL,
    [default_text] NVARCHAR(1000) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_translation_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_translation_pkey] PRIMARY KEY CLUSTERED ([text_key],[language])
);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
