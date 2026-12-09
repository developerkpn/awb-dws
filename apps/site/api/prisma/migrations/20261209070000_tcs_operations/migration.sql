BEGIN TRY

BEGIN TRAN;

-- AlterTable: mst_user
ALTER TABLE [dbo].[mst_user] ADD [last_login_at] DATETIME2;

-- AlterTable: mst_flow
ALTER TABLE [dbo].[mst_flow] ADD [is_cyclic] BIT NOT NULL CONSTRAINT [mst_flow_is_cyclic_df] DEFAULT 0;

-- AlterTable: mst_flow_stage
ALTER TABLE [dbo].[mst_flow_stage] ADD
    [max_retries] INT NOT NULL CONSTRAINT [mst_flow_stage_max_retries_df] DEFAULT 0,
    [is_cycle_start] BIT NOT NULL CONSTRAINT [mst_flow_stage_is_cycle_start_df] DEFAULT 0,
    [is_cycle_end] BIT NOT NULL CONSTRAINT [mst_flow_stage_is_cycle_end_df] DEFAULT 0,
    [config] NVARCHAR(MAX);

-- AlterTable: awb_registration
ALTER TABLE [dbo].[awb_registration] ADD
    [cycle_count] INT NOT NULL CONSTRAINT [awb_registration_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_registration_retry_counter_df] DEFAULT 0,
    [hold_stage_code] NVARCHAR(30),
    [stage_flags] NVARCHAR(MAX),
    [random_check_stage_code] NVARCHAR(30),
    [random_check_decided_at] DATETIME2,
    [cctv_validation] BIT,
    [cctv_validation_out] BIT,
    [cctv_override_approved] BIT NOT NULL CONSTRAINT [awb_registration_cctv_override_approved_df] DEFAULT 0,
    [cctv_override_approved_at] DATETIME2,
    [cctv_override_approved_by] NVARCHAR(100),
    [cctv_override_notes] NVARCHAR(1000),
    [cctv_failure_severity] NVARCHAR(30);

-- CreateTable
CREATE TABLE [dbo].[mst_role] (
    [id] NVARCHAR(1000) NOT NULL,
    [code] NVARCHAR(50) NOT NULL,
    [label] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(250),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_role_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_role_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_role_code_key] UNIQUE NONCLUSTERED ([code])
);

-- CreateTable
CREATE TABLE [dbo].[mst_user_role] (
    [id] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [role_id] NVARCHAR(1000) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_user_role_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_user_role_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_user_role_user_id_role_id_key] UNIQUE NONCLUSTERED ([user_id],[role_id])
);

-- CreateTable
CREATE TABLE [dbo].[mst_fcm_token] (
    [id] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [device_token] NVARCHAR(300) NOT NULL,
    [platform] NVARCHAR(20) NOT NULL CONSTRAINT [mst_fcm_token_platform_df] DEFAULT 'android',
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_fcm_token_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_fcm_token_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_fcm_token_device_token_key] UNIQUE NONCLUSTERED ([device_token])
);

-- CreateTable
CREATE TABLE [dbo].[mst_tank] (
    [id] NVARCHAR(1000) NOT NULL,
    [tank_no] NVARCHAR(30) NOT NULL,
    [commodity_code] NVARCHAR(30),
    [capacity] FLOAT(53),
    [is_active] BIT NOT NULL CONSTRAINT [mst_tank_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_tank_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_tank_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_tank_tank_no_key] UNIQUE NONCLUSTERED ([tank_no])
);

-- CreateTable
CREATE TABLE [dbo].[mst_hole] (
    [id] NVARCHAR(1000) NOT NULL,
    [tank_id] NVARCHAR(1000) NOT NULL,
    [hole_no] NVARCHAR(30) NOT NULL,
    [is_active] BIT NOT NULL CONSTRAINT [mst_hole_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_hole_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_hole_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_hole_tank_id_hole_no_key] UNIQUE NONCLUSTERED ([tank_id],[hole_no])
);

-- CreateTable
CREATE TABLE [dbo].[mst_controller] (
    [id] INT NOT NULL IDENTITY(1,1),
    [controller_ip] NVARCHAR(50) NOT NULL,
    [controller_port] INT NOT NULL CONSTRAINT [mst_controller_controller_port_df] DEFAULT 5000,
    [usage] NVARCHAR(30),
    [wb_side] NVARCHAR(20),
    [pc_ip] NVARCHAR(50),
    [cctv_stream_port] INT,
    [cctv_stream_url] NVARCHAR(300),
    [is_wb_controller] BIT NOT NULL CONSTRAINT [mst_controller_is_wb_controller_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [mst_controller_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_controller_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_controller_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[mst_rfid_card] (
    [id] NVARCHAR(1000) NOT NULL,
    [card_number] NVARCHAR(40) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [mst_rfid_card_status_df] DEFAULT 'available',
    [is_bypass_card] BIT NOT NULL CONSTRAINT [mst_rfid_card_is_bypass_card_df] DEFAULT 0,
    [updated_by] NVARCHAR(100),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_rfid_card_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_rfid_card_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_rfid_card_card_number_key] UNIQUE NONCLUSTERED ([card_number])
);

-- CreateTable
CREATE TABLE [dbo].[awb_stage_submission] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [flow_code] NVARCHAR(20) NOT NULL,
    [stage_code] NVARCHAR(30) NOT NULL,
    [status] NVARCHAR(30) NOT NULL,
    [submitted_data] NVARCHAR(MAX),
    [remarks] NVARCHAR(1000),
    [submitted_by] NVARCHAR(100),
    [submitted_at] DATETIME2 NOT NULL CONSTRAINT [awb_stage_submission_submitted_at_df] DEFAULT CURRENT_TIMESTAMP,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_stage_submission_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_stage_submission_retry_counter_df] DEFAULT 0,
    [spec_status] NVARCHAR(30),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_stage_submission_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_stage_submission_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_stage_photo] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [flow_code] NVARCHAR(20) NOT NULL,
    [stage_code] NVARCHAR(30) NOT NULL,
    [photo_data] NVARCHAR(MAX) NOT NULL,
    [photo_sequence] INT NOT NULL CONSTRAINT [awb_stage_photo_photo_sequence_df] DEFAULT 1,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_stage_photo_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_stage_photo_retry_counter_df] DEFAULT 0,
    [taken_at] DATETIME2 NOT NULL CONSTRAINT [awb_stage_photo_taken_at_df] DEFAULT CURRENT_TIMESTAMP,
    [taken_by] NVARCHAR(100),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_stage_photo_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_stage_photo_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_tap_record] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [flow_code] NVARCHAR(20) NOT NULL,
    [stage_code] NVARCHAR(30) NOT NULL,
    [card_number] NVARCHAR(40),
    [tap_type] NVARCHAR(20) NOT NULL,
    [tapped_by] NVARCHAR(100),
    [tap_source] NVARCHAR(30),
    [notes] NVARCHAR(500),
    [tapped_at] DATETIME2 NOT NULL CONSTRAINT [awb_tap_record_tapped_at_df] DEFAULT CURRENT_TIMESTAMP,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_tap_record_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_tap_record_retry_counter_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_tap_record_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_tap_record_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_driver_infraction] (
    [id] INT NOT NULL IDENTITY(1,1),
    [registration_id] NVARCHAR(1000),
    [license_number] NVARCHAR(50) NOT NULL,
    [driver_name] NVARCHAR(150) NOT NULL,
    [plate_number] NVARCHAR(30) NOT NULL,
    [gate_type] NVARCHAR(30) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [awb_driver_infraction_status_df] DEFAULT 'flagged',
    [flagged_at] DATETIME2 NOT NULL CONSTRAINT [awb_driver_infraction_flagged_at_df] DEFAULT CURRENT_TIMESTAMP,
    [blacklisted_at] DATETIME2,
    [blacklisted_by] NVARCHAR(100),
    [remarks] NVARCHAR(500),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_driver_infraction_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_driver_infraction_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_lab_hold_decision] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [flow_code] NVARCHAR(20) NOT NULL,
    [stage_code] NVARCHAR(30) NOT NULL,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_lab_hold_decision_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_lab_hold_decision_retry_counter_df] DEFAULT 0,
    [hold_submission_id] NVARCHAR(1000),
    [decision_submission_id] NVARCHAR(1000),
    [decision] NVARCHAR(30) NOT NULL,
    [spec_status] NVARCHAR(30),
    [random_check] BIT NOT NULL CONSTRAINT [awb_lab_hold_decision_random_check_df] DEFAULT 0,
    [decided_by] NVARCHAR(100) NOT NULL,
    [decided_by_user_id] NVARCHAR(1000),
    [decided_role] NVARCHAR(50),
    [decided_via] NVARCHAR(30) NOT NULL,
    [decided_at] DATETIME2 NOT NULL CONSTRAINT [awb_lab_hold_decision_decided_at_df] DEFAULT CURRENT_TIMESTAMP,
    [note] NVARCHAR(1000),
    [ba_number] NVARCHAR(60),
    [held_by] NVARCHAR(100),
    [held_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_lab_hold_decision_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_lab_hold_decision_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_lab_berita_acara] (
    [id] NVARCHAR(1000) NOT NULL,
    [ba_number] NVARCHAR(60) NOT NULL,
    [ba_year] INT NOT NULL,
    [sequence_no] INT NOT NULL,
    [form_no] NVARCHAR(30) NOT NULL CONSTRAINT [awb_lab_berita_acara_form_no_df] DEFAULT 'F/QC-006',
    [registration_id] NVARCHAR(1000) NOT NULL,
    [flow_code] NVARCHAR(20) NOT NULL,
    [stage_code] NVARCHAR(30) NOT NULL,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_lab_berita_acara_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_lab_berita_acara_retry_counter_df] DEFAULT 0,
    [hold_submission_id] NVARCHAR(1000) NOT NULL,
    [decision_id] NVARCHAR(1000),
    [commodity_code] NVARCHAR(30) NOT NULL,
    [commodity_name] NVARCHAR(100) NOT NULL,
    [held_by] NVARCHAR(100) NOT NULL,
    [held_by_name] NVARCHAR(150) NOT NULL,
    [held_at] DATETIME2 NOT NULL,
    [hold_remarks] NVARCHAR(1000),
    [snapshot] NVARCHAR(MAX),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_lab_berita_acara_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_lab_berita_acara_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [awb_lab_berita_acara_ba_number_key] UNIQUE NONCLUSTERED ([ba_number]),
    CONSTRAINT [awb_lab_berita_acara_hold_submission_id_key] UNIQUE NONCLUSTERED ([hold_submission_id]),
    CONSTRAINT [awb_lab_berita_acara_ba_year_sequence_no_key] UNIQUE NONCLUSTERED ([ba_year],[sequence_no])
);

-- CreateTable
CREATE TABLE [dbo].[awb_manager_check] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [flow_code] NVARCHAR(20) NOT NULL,
    [stage_code] NVARCHAR(30) NOT NULL,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_manager_check_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_manager_check_retry_counter_df] DEFAULT 0,
    [is_random] BIT NOT NULL CONSTRAINT [awb_manager_check_is_random_df] DEFAULT 1,
    [check_status] NVARCHAR(30) NOT NULL CONSTRAINT [awb_manager_check_check_status_df] DEFAULT 'PENDING',
    [checked_at] DATETIME2,
    [checked_by] NVARCHAR(100),
    [notes] NVARCHAR(1000),
    [photos] NVARCHAR(MAX),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_manager_check_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_manager_check_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_cctv_log] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000),
    [flow_code] NVARCHAR(20),
    [stage_code] NVARCHAR(30),
    [controller_id] INT,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_cctv_log_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_cctv_log_retry_counter_df] DEFAULT 0,
    [gate_type] NVARCHAR(20) NOT NULL,
    [wb_side] NVARCHAR(20),
    [stream_port] INT,
    [session_status] NVARCHAR(20) NOT NULL CONSTRAINT [awb_cctv_log_session_status_df] DEFAULT 'running',
    [session_started_at] DATETIME2,
    [session_stopped_at] DATETIME2,
    [is_valid] BIT,
    [severity] NVARCHAR(30),
    [person_count] INT,
    [error_message] NVARCHAR(500),
    [detection_log] NVARCHAR(MAX),
    [photos] NVARCHAR(MAX),
    [override_decision] NVARCHAR(30),
    [override_by] NVARCHAR(100),
    [override_at] DATETIME2,
    [override_notes] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_cctv_log_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_cctv_log_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_readopt_request] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [registration_number] NVARCHAR(20),
    [from_flow_code] NVARCHAR(20),
    [to_flow_code] NVARCHAR(20),
    [from_stage_code] NVARCHAR(30),
    [to_stage_code] NVARCHAR(30),
    [from_stage_index] INT,
    [to_stage_index] INT,
    [from_commodity_code] NVARCHAR(30),
    [to_commodity_code] NVARCHAR(30),
    [requires_approval] BIT NOT NULL CONSTRAINT [awb_readopt_request_requires_approval_df] DEFAULT 1,
    [stage_action] NVARCHAR(50),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [awb_readopt_request_status_df] DEFAULT 'PENDING',
    [reason] NVARCHAR(500),
    [changes] NVARCHAR(MAX),
    [requested_by] NVARCHAR(100),
    [requested_at] DATETIME2 NOT NULL CONSTRAINT [awb_readopt_request_requested_at_df] DEFAULT CURRENT_TIMESTAMP,
    [decided_by] NVARCHAR(100),
    [decided_at] DATETIME2,
    [decision_note] NVARCHAR(500),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_readopt_request_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_readopt_request_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_cancel_request] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [registration_number] NVARCHAR(20),
    [card_number] NVARCHAR(40),
    [from_status] NVARCHAR(20),
    [from_stage_code] NVARCHAR(30),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [awb_cancel_request_status_df] DEFAULT 'PENDING',
    [reason] NVARCHAR(500) NOT NULL,
    [requested_by] NVARCHAR(100),
    [requested_at] DATETIME2 NOT NULL CONSTRAINT [awb_cancel_request_requested_at_df] DEFAULT CURRENT_TIMESTAMP,
    [decided_by] NVARCHAR(100),
    [decided_at] DATETIME2,
    [decision_note] NVARCHAR(500),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_cancel_request_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_cancel_request_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_bypass_card_tap] (
    [id] NVARCHAR(1000) NOT NULL,
    [card_number] NVARCHAR(40) NOT NULL,
    [wb_usage] NVARCHAR(30) NOT NULL,
    [wb_side] NVARCHAR(20),
    [controller_ip] NVARCHAR(50),
    [result] NVARCHAR(30) NOT NULL,
    [tapped_at] DATETIME2 NOT NULL CONSTRAINT [awb_bypass_card_tap_tapped_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_bypass_card_tap_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_bypass_card_tap_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_controller_event] (
    [id] NVARCHAR(1000) NOT NULL,
    [controller_ip] NVARCHAR(50) NOT NULL,
    [controller_port] INT NOT NULL,
    [event_type] NVARCHAR(30) NOT NULL,
    [detail] NVARCHAR(500),
    [occurred_at] DATETIME2 NOT NULL CONSTRAINT [awb_controller_event_occurred_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_controller_event_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_controller_event_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_user_role_user_id_idx] ON [dbo].[mst_user_role]([user_id]);
CREATE NONCLUSTERED INDEX [mst_user_role_role_id_idx] ON [dbo].[mst_user_role]([role_id]);
CREATE NONCLUSTERED INDEX [mst_fcm_token_user_id_idx] ON [dbo].[mst_fcm_token]([user_id]);
CREATE NONCLUSTERED INDEX [mst_controller_usage_wb_side_idx] ON [dbo].[mst_controller]([usage], [wb_side]);
CREATE NONCLUSTERED INDEX [mst_rfid_card_status_idx] ON [dbo].[mst_rfid_card]([status]);
CREATE NONCLUSTERED INDEX [awb_stage_submission_reg_stage_cycle_retry_idx] ON [dbo].[awb_stage_submission]([registration_id], [flow_code], [stage_code], [cycle_count], [retry_counter]);
CREATE NONCLUSTERED INDEX [awb_stage_submission_stage_status_submitted_idx] ON [dbo].[awb_stage_submission]([flow_code], [stage_code], [status], [submitted_at]);
CREATE NONCLUSTERED INDEX [awb_stage_photo_reg_stage_cycle_retry_idx] ON [dbo].[awb_stage_photo]([registration_id], [flow_code], [stage_code], [cycle_count], [retry_counter]);
CREATE NONCLUSTERED INDEX [awb_tap_record_reg_stage_cycle_idx] ON [dbo].[awb_tap_record]([registration_id], [flow_code], [stage_code], [cycle_count]);
CREATE NONCLUSTERED INDEX [awb_driver_infraction_license_status_idx] ON [dbo].[awb_driver_infraction]([license_number], [status]);
CREATE NONCLUSTERED INDEX [awb_driver_infraction_status_created_idx] ON [dbo].[awb_driver_infraction]([status], [created_at]);
CREATE NONCLUSTERED INDEX [awb_lab_hold_decision_reg_stage_cycle_idx] ON [dbo].[awb_lab_hold_decision]([registration_id], [flow_code], [stage_code], [cycle_count]);
CREATE NONCLUSTERED INDEX [awb_lab_hold_decision_decided_at_idx] ON [dbo].[awb_lab_hold_decision]([decided_at]);
CREATE NONCLUSTERED INDEX [awb_lab_berita_acara_registration_id_idx] ON [dbo].[awb_lab_berita_acara]([registration_id]);
CREATE NONCLUSTERED INDEX [awb_manager_check_reg_stage_status_idx] ON [dbo].[awb_manager_check]([registration_id], [flow_code], [stage_code], [check_status]);
CREATE NONCLUSTERED INDEX [awb_cctv_log_reg_gate_cycle_idx] ON [dbo].[awb_cctv_log]([registration_id], [gate_type], [cycle_count]);
CREATE NONCLUSTERED INDEX [awb_cctv_log_status_stream_port_idx] ON [dbo].[awb_cctv_log]([session_status], [stream_port]);
CREATE NONCLUSTERED INDEX [awb_readopt_request_status_requested_idx] ON [dbo].[awb_readopt_request]([status], [requested_at]);
CREATE NONCLUSTERED INDEX [awb_readopt_request_reg_status_idx] ON [dbo].[awb_readopt_request]([registration_id], [status]);
CREATE NONCLUSTERED INDEX [awb_cancel_request_status_requested_idx] ON [dbo].[awb_cancel_request]([status], [requested_at]);
CREATE NONCLUSTERED INDEX [awb_cancel_request_reg_status_idx] ON [dbo].[awb_cancel_request]([registration_id], [status]);
CREATE NONCLUSTERED INDEX [awb_bypass_card_tap_card_tapped_idx] ON [dbo].[awb_bypass_card_tap]([card_number], [tapped_at]);
CREATE NONCLUSTERED INDEX [awb_controller_event_ip_port_occurred_idx] ON [dbo].[awb_controller_event]([controller_ip], [controller_port], [occurred_at]);

-- AddForeignKey
ALTER TABLE [dbo].[awb_registration] ADD CONSTRAINT [awb_registration_flow_code_hold_stage_code_fkey] FOREIGN KEY ([flow_code], [hold_stage_code]) REFERENCES [dbo].[mst_flow_stage]([flow_code], [stage_code]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_registration] ADD CONSTRAINT [awb_registration_flow_code_random_check_stage_code_fkey] FOREIGN KEY ([flow_code], [random_check_stage_code]) REFERENCES [dbo].[mst_flow_stage]([flow_code], [stage_code]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[mst_user_role] ADD CONSTRAINT [mst_user_role_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[mst_user]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[mst_user_role] ADD CONSTRAINT [mst_user_role_role_id_fkey] FOREIGN KEY ([role_id]) REFERENCES [dbo].[mst_role]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE [dbo].[mst_fcm_token] ADD CONSTRAINT [mst_fcm_token_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[mst_user]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE [dbo].[mst_hole] ADD CONSTRAINT [mst_hole_tank_id_fkey] FOREIGN KEY ([tank_id]) REFERENCES [dbo].[mst_tank]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_stage_submission] ADD CONSTRAINT [awb_stage_submission_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_stage_submission] ADD CONSTRAINT [awb_stage_submission_flow_code_stage_code_fkey] FOREIGN KEY ([flow_code], [stage_code]) REFERENCES [dbo].[mst_flow_stage]([flow_code], [stage_code]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_stage_photo] ADD CONSTRAINT [awb_stage_photo_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_stage_photo] ADD CONSTRAINT [awb_stage_photo_flow_code_stage_code_fkey] FOREIGN KEY ([flow_code], [stage_code]) REFERENCES [dbo].[mst_flow_stage]([flow_code], [stage_code]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_tap_record] ADD CONSTRAINT [awb_tap_record_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_tap_record] ADD CONSTRAINT [awb_tap_record_flow_code_stage_code_fkey] FOREIGN KEY ([flow_code], [stage_code]) REFERENCES [dbo].[mst_flow_stage]([flow_code], [stage_code]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_driver_infraction] ADD CONSTRAINT [awb_driver_infraction_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_lab_hold_decision] ADD CONSTRAINT [awb_lab_hold_decision_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_lab_hold_decision] ADD CONSTRAINT [awb_lab_hold_decision_flow_code_stage_code_fkey] FOREIGN KEY ([flow_code], [stage_code]) REFERENCES [dbo].[mst_flow_stage]([flow_code], [stage_code]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_lab_hold_decision] ADD CONSTRAINT [awb_lab_hold_decision_decided_by_user_id_fkey] FOREIGN KEY ([decided_by_user_id]) REFERENCES [dbo].[mst_user]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_lab_berita_acara] ADD CONSTRAINT [awb_lab_berita_acara_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_manager_check] ADD CONSTRAINT [awb_manager_check_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_manager_check] ADD CONSTRAINT [awb_manager_check_flow_code_stage_code_fkey] FOREIGN KEY ([flow_code], [stage_code]) REFERENCES [dbo].[mst_flow_stage]([flow_code], [stage_code]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_cctv_log] ADD CONSTRAINT [awb_cctv_log_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_cctv_log] ADD CONSTRAINT [awb_cctv_log_flow_code_stage_code_fkey] FOREIGN KEY ([flow_code], [stage_code]) REFERENCES [dbo].[mst_flow_stage]([flow_code], [stage_code]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[awb_cctv_log] ADD CONSTRAINT [awb_cctv_log_controller_id_fkey] FOREIGN KEY ([controller_id]) REFERENCES [dbo].[mst_controller]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_readopt_request] ADD CONSTRAINT [awb_readopt_request_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE [dbo].[awb_cancel_request] ADD CONSTRAINT [awb_cancel_request_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
