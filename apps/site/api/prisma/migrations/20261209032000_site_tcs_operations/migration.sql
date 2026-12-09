BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[mst_user] (
    [id] NVARCHAR(1000) NOT NULL,
    [username] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [password_hash] NVARCHAR(1000) NOT NULL,
    [is_active] BIT NOT NULL CONSTRAINT [mst_user_is_active_df] DEFAULT 1,
    [last_login_at] DATETIME2,
    [created_by] NVARCHAR(1000),
    [updated_by] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_user_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_user_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_user_username_key] UNIQUE NONCLUSTERED ([username])
);

-- CreateTable
CREATE TABLE [dbo].[mst_role] (
    [id] NVARCHAR(1000) NOT NULL,
    [code] NVARCHAR(1000) NOT NULL,
    [label] NVARCHAR(1000) NOT NULL,
    [description] NVARCHAR(1000),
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
CREATE TABLE [dbo].[mst_auth_token] (
    [id] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [token_hash] NVARCHAR(1000) NOT NULL,
    [last_used_at] DATETIME2,
    [expires_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_auth_token_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_auth_token_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_auth_token_token_hash_key] UNIQUE NONCLUSTERED ([token_hash])
);

-- CreateTable
CREATE TABLE [dbo].[mst_fcm_token] (
    [id] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [device_token] NVARCHAR(1000) NOT NULL,
    [platform] NVARCHAR(1000) NOT NULL CONSTRAINT [mst_fcm_token_platform_df] DEFAULT 'android',
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_fcm_token_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_fcm_token_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_fcm_token_device_token_key] UNIQUE NONCLUSTERED ([device_token])
);

-- CreateTable
CREATE TABLE [dbo].[mst_commodity] (
    [id] NVARCHAR(1000) NOT NULL,
    [code] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [description] NVARCHAR(1000),
    [is_active] BIT NOT NULL CONSTRAINT [mst_commodity_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_commodity_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_commodity_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_commodity_code_key] UNIQUE NONCLUSTERED ([code])
);

-- CreateTable
CREATE TABLE [dbo].[mst_flow] (
    [id] NVARCHAR(1000) NOT NULL,
    [commodity_id] NVARCHAR(1000) NOT NULL,
    [transaction_type] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [description] NVARCHAR(1000),
    [is_cyclic] BIT NOT NULL CONSTRAINT [mst_flow_is_cyclic_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [mst_flow_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_flow_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_flow_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_flow_commodity_id_transaction_type_key] UNIQUE NONCLUSTERED ([commodity_id],[transaction_type])
);

-- CreateTable
CREATE TABLE [dbo].[mst_flow_stage] (
    [id] NVARCHAR(1000) NOT NULL,
    [flow_id] NVARCHAR(1000) NOT NULL,
    [step_order] INT NOT NULL,
    [parallel_group] NVARCHAR(1000),
    [stage_code] NVARCHAR(1000) NOT NULL,
    [stage_type] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [requires_tap_in] BIT NOT NULL CONSTRAINT [mst_flow_stage_requires_tap_in_df] DEFAULT 0,
    [requires_tap_out] BIT NOT NULL CONSTRAINT [mst_flow_stage_requires_tap_out_df] DEFAULT 0,
    [requires_cctv] BIT NOT NULL CONSTRAINT [mst_flow_stage_requires_cctv_df] DEFAULT 0,
    [can_hold] BIT NOT NULL CONSTRAINT [mst_flow_stage_can_hold_df] DEFAULT 0,
    [can_reject] BIT NOT NULL CONSTRAINT [mst_flow_stage_can_reject_df] DEFAULT 0,
    [max_retries] INT NOT NULL CONSTRAINT [mst_flow_stage_max_retries_df] DEFAULT 0,
    [is_optional] BIT NOT NULL CONSTRAINT [mst_flow_stage_is_optional_df] DEFAULT 0,
    [is_cycle_start] BIT NOT NULL CONSTRAINT [mst_flow_stage_is_cycle_start_df] DEFAULT 0,
    [is_cycle_end] BIT NOT NULL CONSTRAINT [mst_flow_stage_is_cycle_end_df] DEFAULT 0,
    [config] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_flow_stage_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_flow_stage_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[mst_tank] (
    [id] NVARCHAR(1000) NOT NULL,
    [tank_no] NVARCHAR(1000) NOT NULL,
    [commodity_code] NVARCHAR(1000),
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
    [hole_no] NVARCHAR(1000) NOT NULL,
    [is_active] BIT NOT NULL CONSTRAINT [mst_hole_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_hole_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_hole_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_hole_tank_id_hole_no_key] UNIQUE NONCLUSTERED ([tank_id],[hole_no])
);

-- CreateTable
CREATE TABLE [dbo].[mst_controller] (
    [id] INT NOT NULL IDENTITY(1,1),
    [controller_ip] NVARCHAR(1000) NOT NULL,
    [controller_port] INT NOT NULL CONSTRAINT [mst_controller_controller_port_df] DEFAULT 5000,
    [usage] NVARCHAR(1000),
    [wb_side] NVARCHAR(1000),
    [pc_ip] NVARCHAR(1000),
    [cctv_stream_port] INT,
    [cctv_stream_url] NVARCHAR(1000),
    [is_wb_controller] BIT NOT NULL CONSTRAINT [mst_controller_is_wb_controller_df] DEFAULT 0,
    [is_active] BIT NOT NULL CONSTRAINT [mst_controller_is_active_df] DEFAULT 1,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_controller_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_controller_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[mst_rfid_card] (
    [id] NVARCHAR(1000) NOT NULL,
    [card_no] NVARCHAR(1000) NOT NULL,
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [mst_rfid_card_status_df] DEFAULT 'available',
    [is_bypass_card] BIT NOT NULL CONSTRAINT [mst_rfid_card_is_bypass_card_df] DEFAULT 0,
    [updated_by] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [mst_rfid_card_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [mst_rfid_card_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [mst_rfid_card_card_no_key] UNIQUE NONCLUSTERED ([card_no])
);

-- CreateTable
CREATE TABLE [dbo].[awb_registration] (
    [id] NVARCHAR(1000) NOT NULL,
    [commodity_id] NVARCHAR(1000) NOT NULL,
    [flow_id] NVARCHAR(1000) NOT NULL,
    [transaction_type] NVARCHAR(1000) NOT NULL,
    [transaction_code] NVARCHAR(1000),
    [wb_ticket_no] NVARCHAR(1000),
    [plate_number] NVARCHAR(1000) NOT NULL,
    [license_number] NVARCHAR(1000) NOT NULL,
    [do_wb_number] NVARCHAR(1000),
    [driver_name] NVARCHAR(1000) NOT NULL,
    [driver_photo] NVARCHAR(1000),
    [card_no] NVARCHAR(1000),
    [commodity_code] NVARCHAR(1000) NOT NULL,
    [commodity_name] NVARCHAR(1000) NOT NULL,
    [transporter_code] NVARCHAR(1000),
    [transporter_name] NVARCHAR(1000),
    [vendor_code] NVARCHAR(1000),
    [vendor_name] NVARCHAR(1000),
    [origin_estate] NVARCHAR(1000),
    [current_stage_index] INT NOT NULL CONSTRAINT [awb_registration_current_stage_index_df] DEFAULT 1,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_registration_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_registration_retry_counter_df] DEFAULT 0,
    [regist_status] NVARCHAR(1000) NOT NULL CONSTRAINT [awb_registration_regist_status_df] DEFAULT 'active',
    [hold_stage_id] NVARCHAR(1000),
    [stage_flags] NVARCHAR(max),
    [random_check_stage_id] NVARCHAR(1000),
    [random_check_decided_at] DATETIME2,
    [cctv_validation] BIT,
    [cctv_validation_out] BIT,
    [cctv_override_approved] BIT NOT NULL CONSTRAINT [awb_registration_cctv_override_approved_df] DEFAULT 0,
    [cctv_override_approved_at] DATETIME2,
    [cctv_override_approved_by] NVARCHAR(1000),
    [cctv_override_notes] NVARCHAR(1000),
    [cctv_failure_severity] NVARCHAR(1000),
    [created_by] NVARCHAR(1000),
    [updated_by] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_registration_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_registration_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_weighing_transaction] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [gate_pass_number] NVARCHAR(1000) NOT NULL,
    [do_numbers] NVARCHAR(1000),
    [delivery_note] NVARCHAR(1000),
    [contract_no] NVARCHAR(1000),
    [weight_in] FLOAT(53),
    [weight_out] FLOAT(53),
    [net_weight] FLOAT(53),
    [gross_estate] FLOAT(53),
    [tare_estate] FLOAT(53),
    [net_estate] FLOAT(53),
    [tonase_kebun] FLOAT(53),
    [weight_in_at] DATETIME2,
    [weight_out_at] DATETIME2,
    [bruto_at] DATETIME2,
    [tara_at] DATETIME2,
    [vendor_ffa] FLOAT(53),
    [vendor_moisture] FLOAT(53),
    [vendor_dobi] FLOAT(53),
    [vendor_iv] FLOAT(53),
    [supplier_quality_json] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_weighing_transaction_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_weighing_transaction_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [awb_weighing_transaction_registration_id_key] UNIQUE NONCLUSTERED ([registration_id]),
    CONSTRAINT [awb_weighing_transaction_gate_pass_number_key] UNIQUE NONCLUSTERED ([gate_pass_number])
);

-- CreateTable
CREATE TABLE [dbo].[awb_stage_submission] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [stage_id] NVARCHAR(1000) NOT NULL,
    [status] NVARCHAR(1000) NOT NULL,
    [submitted_data] NVARCHAR(max),
    [remarks] NVARCHAR(1000),
    [submitted_by] NVARCHAR(1000),
    [submitted_at] DATETIME2 NOT NULL CONSTRAINT [awb_stage_submission_submitted_at_df] DEFAULT CURRENT_TIMESTAMP,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_stage_submission_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_stage_submission_retry_counter_df] DEFAULT 0,
    [spec_status] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_stage_submission_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_stage_submission_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_stage_photo] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [stage_id] NVARCHAR(1000) NOT NULL,
    [photo_data] NVARCHAR(max) NOT NULL,
    [photo_sequence] INT NOT NULL CONSTRAINT [awb_stage_photo_photo_sequence_df] DEFAULT 1,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_stage_photo_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_stage_photo_retry_counter_df] DEFAULT 0,
    [taken_at] DATETIME2 NOT NULL CONSTRAINT [awb_stage_photo_taken_at_df] DEFAULT CURRENT_TIMESTAMP,
    [taken_by] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_stage_photo_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_stage_photo_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_tap_record] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [stage_id] NVARCHAR(1000) NOT NULL,
    [card_no] NVARCHAR(1000),
    [tap_type] NVARCHAR(1000) NOT NULL,
    [tapped_by] NVARCHAR(1000),
    [tap_source] NVARCHAR(1000),
    [notes] NVARCHAR(1000),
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
    [license_number] NVARCHAR(1000) NOT NULL,
    [driver_name] NVARCHAR(1000) NOT NULL,
    [plate_number] NVARCHAR(1000) NOT NULL,
    [gate_type] NVARCHAR(1000) NOT NULL,
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [awb_driver_infraction_status_df] DEFAULT 'flagged',
    [flagged_at] DATETIME2 NOT NULL CONSTRAINT [awb_driver_infraction_flagged_at_df] DEFAULT CURRENT_TIMESTAMP,
    [blacklisted_at] DATETIME2,
    [blacklisted_by] NVARCHAR(1000),
    [remarks] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_driver_infraction_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_driver_infraction_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_lab_hold_decision] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [stage_id] NVARCHAR(1000) NOT NULL,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_lab_hold_decision_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_lab_hold_decision_retry_counter_df] DEFAULT 0,
    [hold_submission_id] NVARCHAR(1000),
    [decision_submission_id] NVARCHAR(1000),
    [decision] NVARCHAR(1000) NOT NULL,
    [spec_status] NVARCHAR(1000),
    [random_check] BIT NOT NULL CONSTRAINT [awb_lab_hold_decision_random_check_df] DEFAULT 0,
    [decided_by] NVARCHAR(1000) NOT NULL,
    [decided_by_user_id] NVARCHAR(1000),
    [decided_role] NVARCHAR(1000),
    [decided_via] NVARCHAR(1000) NOT NULL,
    [decided_at] DATETIME2 NOT NULL CONSTRAINT [awb_lab_hold_decision_decided_at_df] DEFAULT CURRENT_TIMESTAMP,
    [note] NVARCHAR(1000),
    [ba_number] NVARCHAR(1000),
    [held_by] NVARCHAR(1000),
    [held_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_lab_hold_decision_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_lab_hold_decision_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_lab_berita_acara] (
    [id] NVARCHAR(1000) NOT NULL,
    [ba_number] NVARCHAR(1000) NOT NULL,
    [ba_year] INT NOT NULL,
    [sequence_no] INT NOT NULL,
    [form_no] NVARCHAR(1000) NOT NULL CONSTRAINT [awb_lab_berita_acara_form_no_df] DEFAULT 'F/QC-006',
    [registration_id] NVARCHAR(1000) NOT NULL,
    [stage_id] NVARCHAR(1000) NOT NULL,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_lab_berita_acara_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_lab_berita_acara_retry_counter_df] DEFAULT 0,
    [hold_submission_id] NVARCHAR(1000) NOT NULL,
    [decision_id] NVARCHAR(1000),
    [commodity_code] NVARCHAR(1000) NOT NULL,
    [commodity_name] NVARCHAR(1000) NOT NULL,
    [held_by] NVARCHAR(1000) NOT NULL,
    [held_by_name] NVARCHAR(1000) NOT NULL,
    [held_at] DATETIME2 NOT NULL,
    [hold_remarks] NVARCHAR(1000),
    [snapshot] NVARCHAR(max),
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
    [stage_id] NVARCHAR(1000) NOT NULL,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_manager_check_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_manager_check_retry_counter_df] DEFAULT 0,
    [is_random] BIT NOT NULL CONSTRAINT [awb_manager_check_is_random_df] DEFAULT 1,
    [check_status] NVARCHAR(1000) NOT NULL CONSTRAINT [awb_manager_check_check_status_df] DEFAULT 'PENDING',
    [checked_at] DATETIME2,
    [checked_by] NVARCHAR(1000),
    [notes] NVARCHAR(1000),
    [photos] NVARCHAR(max),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_manager_check_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_manager_check_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_cctv_log] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000),
    [stage_id] NVARCHAR(1000),
    [controller_id] INT,
    [cycle_count] INT NOT NULL CONSTRAINT [awb_cctv_log_cycle_count_df] DEFAULT 1,
    [retry_counter] INT NOT NULL CONSTRAINT [awb_cctv_log_retry_counter_df] DEFAULT 0,
    [gate_type] NVARCHAR(1000) NOT NULL,
    [wb_side] NVARCHAR(1000),
    [stream_port] INT,
    [session_status] NVARCHAR(1000) NOT NULL CONSTRAINT [awb_cctv_log_session_status_df] DEFAULT 'running',
    [session_started_at] DATETIME2,
    [session_stopped_at] DATETIME2,
    [is_valid] BIT,
    [severity] NVARCHAR(1000),
    [person_count] INT,
    [error_message] NVARCHAR(1000),
    [detection_log] NVARCHAR(max),
    [photos] NVARCHAR(max),
    [override_decision] NVARCHAR(1000),
    [override_by] NVARCHAR(1000),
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
    [wb_ticket_no] NVARCHAR(1000),
    [from_flow_id] NVARCHAR(1000),
    [to_flow_id] NVARCHAR(1000),
    [from_stage_index] INT,
    [to_stage_index] INT,
    [from_commodity_code] NVARCHAR(1000),
    [to_commodity_code] NVARCHAR(1000),
    [requires_approval] BIT NOT NULL CONSTRAINT [awb_readopt_request_requires_approval_df] DEFAULT 1,
    [stage_action] NVARCHAR(1000),
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [awb_readopt_request_status_df] DEFAULT 'PENDING',
    [reason] NVARCHAR(1000),
    [changes] NVARCHAR(max),
    [requested_by] NVARCHAR(1000),
    [requested_at] DATETIME2 NOT NULL CONSTRAINT [awb_readopt_request_requested_at_df] DEFAULT CURRENT_TIMESTAMP,
    [decided_by] NVARCHAR(1000),
    [decided_at] DATETIME2,
    [decision_note] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_readopt_request_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_readopt_request_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_cancel_request] (
    [id] NVARCHAR(1000) NOT NULL,
    [registration_id] NVARCHAR(1000) NOT NULL,
    [wb_ticket_no] NVARCHAR(1000),
    [card_no] NVARCHAR(1000),
    [from_status] NVARCHAR(1000),
    [from_stage_code] NVARCHAR(1000),
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [awb_cancel_request_status_df] DEFAULT 'PENDING',
    [reason] NVARCHAR(1000) NOT NULL,
    [requested_by] NVARCHAR(1000),
    [requested_at] DATETIME2 NOT NULL CONSTRAINT [awb_cancel_request_requested_at_df] DEFAULT CURRENT_TIMESTAMP,
    [decided_by] NVARCHAR(1000),
    [decided_at] DATETIME2,
    [decision_note] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_cancel_request_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_cancel_request_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_bypass_card_tap] (
    [id] NVARCHAR(1000) NOT NULL,
    [card_no] NVARCHAR(1000) NOT NULL,
    [wb_usage] NVARCHAR(1000) NOT NULL,
    [wb_side] NVARCHAR(1000),
    [controller_ip] NVARCHAR(1000),
    [result] NVARCHAR(1000) NOT NULL,
    [tapped_at] DATETIME2 NOT NULL CONSTRAINT [awb_bypass_card_tap_tapped_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_bypass_card_tap_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_bypass_card_tap_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[awb_controller_event] (
    [id] NVARCHAR(1000) NOT NULL,
    [controller_ip] NVARCHAR(1000) NOT NULL,
    [controller_port] INT NOT NULL,
    [event_type] NVARCHAR(1000) NOT NULL,
    [detail] NVARCHAR(1000),
    [occurred_at] DATETIME2 NOT NULL CONSTRAINT [awb_controller_event_occurred_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [awb_controller_event_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [awb_controller_event_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_user_role_user_id_idx] ON [dbo].[mst_user_role]([user_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_user_role_role_id_idx] ON [dbo].[mst_user_role]([role_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_auth_token_user_id_idx] ON [dbo].[mst_auth_token]([user_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_fcm_token_user_id_idx] ON [dbo].[mst_fcm_token]([user_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_flow_transaction_type_is_active_idx] ON [dbo].[mst_flow]([transaction_type], [is_active]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_flow_stage_flow_id_step_order_idx] ON [dbo].[mst_flow_stage]([flow_id], [step_order]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_flow_stage_stage_code_idx] ON [dbo].[mst_flow_stage]([stage_code]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_controller_usage_wb_side_idx] ON [dbo].[mst_controller]([usage], [wb_side]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [mst_rfid_card_status_idx] ON [dbo].[mst_rfid_card]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_registration_wb_ticket_no_idx] ON [dbo].[awb_registration]([wb_ticket_no]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_registration_card_no_regist_status_idx] ON [dbo].[awb_registration]([card_no], [regist_status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_registration_regist_status_created_at_idx] ON [dbo].[awb_registration]([regist_status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_registration_flow_id_current_stage_index_regist_status_idx] ON [dbo].[awb_registration]([flow_id], [current_stage_index], [regist_status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_stage_submission_registration_id_stage_id_cycle_count_retry_counter_idx] ON [dbo].[awb_stage_submission]([registration_id], [stage_id], [cycle_count], [retry_counter]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_stage_submission_stage_id_status_submitted_at_idx] ON [dbo].[awb_stage_submission]([stage_id], [status], [submitted_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_stage_photo_registration_id_stage_id_cycle_count_retry_counter_idx] ON [dbo].[awb_stage_photo]([registration_id], [stage_id], [cycle_count], [retry_counter]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_tap_record_registration_id_stage_id_cycle_count_idx] ON [dbo].[awb_tap_record]([registration_id], [stage_id], [cycle_count]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_driver_infraction_license_number_status_idx] ON [dbo].[awb_driver_infraction]([license_number], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_driver_infraction_status_created_at_idx] ON [dbo].[awb_driver_infraction]([status], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_lab_hold_decision_registration_id_stage_id_cycle_count_idx] ON [dbo].[awb_lab_hold_decision]([registration_id], [stage_id], [cycle_count]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_lab_hold_decision_decided_at_idx] ON [dbo].[awb_lab_hold_decision]([decided_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_lab_berita_acara_registration_id_idx] ON [dbo].[awb_lab_berita_acara]([registration_id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_manager_check_registration_id_stage_id_check_status_idx] ON [dbo].[awb_manager_check]([registration_id], [stage_id], [check_status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_cctv_log_registration_id_gate_type_cycle_count_idx] ON [dbo].[awb_cctv_log]([registration_id], [gate_type], [cycle_count]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_cctv_log_session_status_stream_port_idx] ON [dbo].[awb_cctv_log]([session_status], [stream_port]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_readopt_request_status_requested_at_idx] ON [dbo].[awb_readopt_request]([status], [requested_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_readopt_request_registration_id_status_idx] ON [dbo].[awb_readopt_request]([registration_id], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_cancel_request_status_requested_at_idx] ON [dbo].[awb_cancel_request]([status], [requested_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_cancel_request_registration_id_status_idx] ON [dbo].[awb_cancel_request]([registration_id], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_bypass_card_tap_card_no_tapped_at_idx] ON [dbo].[awb_bypass_card_tap]([card_no], [tapped_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [awb_controller_event_controller_ip_controller_port_occurred_at_idx] ON [dbo].[awb_controller_event]([controller_ip], [controller_port], [occurred_at]);

-- AddForeignKey
ALTER TABLE [dbo].[mst_user_role] ADD CONSTRAINT [mst_user_role_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[mst_user]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[mst_user_role] ADD CONSTRAINT [mst_user_role_role_id_fkey] FOREIGN KEY ([role_id]) REFERENCES [dbo].[mst_role]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[mst_auth_token] ADD CONSTRAINT [mst_auth_token_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[mst_user]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[mst_fcm_token] ADD CONSTRAINT [mst_fcm_token_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[mst_user]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[mst_flow] ADD CONSTRAINT [mst_flow_commodity_id_fkey] FOREIGN KEY ([commodity_id]) REFERENCES [dbo].[mst_commodity]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[mst_flow_stage] ADD CONSTRAINT [mst_flow_stage_flow_id_fkey] FOREIGN KEY ([flow_id]) REFERENCES [dbo].[mst_flow]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[mst_hole] ADD CONSTRAINT [mst_hole_tank_id_fkey] FOREIGN KEY ([tank_id]) REFERENCES [dbo].[mst_tank]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_registration] ADD CONSTRAINT [awb_registration_commodity_id_fkey] FOREIGN KEY ([commodity_id]) REFERENCES [dbo].[mst_commodity]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_registration] ADD CONSTRAINT [awb_registration_flow_id_fkey] FOREIGN KEY ([flow_id]) REFERENCES [dbo].[mst_flow]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_registration] ADD CONSTRAINT [awb_registration_hold_stage_id_fkey] FOREIGN KEY ([hold_stage_id]) REFERENCES [dbo].[mst_flow_stage]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_registration] ADD CONSTRAINT [awb_registration_random_check_stage_id_fkey] FOREIGN KEY ([random_check_stage_id]) REFERENCES [dbo].[mst_flow_stage]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_weighing_transaction] ADD CONSTRAINT [awb_weighing_transaction_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_stage_submission] ADD CONSTRAINT [awb_stage_submission_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_stage_submission] ADD CONSTRAINT [awb_stage_submission_stage_id_fkey] FOREIGN KEY ([stage_id]) REFERENCES [dbo].[mst_flow_stage]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_stage_photo] ADD CONSTRAINT [awb_stage_photo_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_stage_photo] ADD CONSTRAINT [awb_stage_photo_stage_id_fkey] FOREIGN KEY ([stage_id]) REFERENCES [dbo].[mst_flow_stage]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_tap_record] ADD CONSTRAINT [awb_tap_record_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_tap_record] ADD CONSTRAINT [awb_tap_record_stage_id_fkey] FOREIGN KEY ([stage_id]) REFERENCES [dbo].[mst_flow_stage]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_driver_infraction] ADD CONSTRAINT [awb_driver_infraction_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_lab_hold_decision] ADD CONSTRAINT [awb_lab_hold_decision_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_lab_hold_decision] ADD CONSTRAINT [awb_lab_hold_decision_stage_id_fkey] FOREIGN KEY ([stage_id]) REFERENCES [dbo].[mst_flow_stage]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_lab_hold_decision] ADD CONSTRAINT [awb_lab_hold_decision_decided_by_user_id_fkey] FOREIGN KEY ([decided_by_user_id]) REFERENCES [dbo].[mst_user]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_lab_berita_acara] ADD CONSTRAINT [awb_lab_berita_acara_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_manager_check] ADD CONSTRAINT [awb_manager_check_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_manager_check] ADD CONSTRAINT [awb_manager_check_stage_id_fkey] FOREIGN KEY ([stage_id]) REFERENCES [dbo].[mst_flow_stage]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_cctv_log] ADD CONSTRAINT [awb_cctv_log_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_cctv_log] ADD CONSTRAINT [awb_cctv_log_stage_id_fkey] FOREIGN KEY ([stage_id]) REFERENCES [dbo].[mst_flow_stage]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_cctv_log] ADD CONSTRAINT [awb_cctv_log_controller_id_fkey] FOREIGN KEY ([controller_id]) REFERENCES [dbo].[mst_controller]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[awb_readopt_request] ADD CONSTRAINT [awb_readopt_request_registration_id_fkey] FOREIGN KEY ([registration_id]) REFERENCES [dbo].[awb_registration]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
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


