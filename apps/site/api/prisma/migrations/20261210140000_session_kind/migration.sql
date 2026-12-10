-- AlterTable
ALTER TABLE [dbo].[sys_auth_session] ADD [kind] NVARCHAR(10) NOT NULL CONSTRAINT [sys_auth_session_kind_df] DEFAULT 'console';

-- Existing sessions cannot be told apart, so everyone signs in again.
DELETE FROM [dbo].[sys_auth_session];
