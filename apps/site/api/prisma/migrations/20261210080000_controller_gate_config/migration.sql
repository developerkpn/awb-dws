-- AlterTable
ALTER TABLE [dbo].[mst_controller] ADD [gate_config] NVARCHAR(max),
[sensor_count] INT NOT NULL CONSTRAINT [mst_controller_sensor_count_df] DEFAULT 0;
