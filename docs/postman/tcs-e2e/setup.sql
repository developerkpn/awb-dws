-- Test data for the TCS end-to-end Postman collection. Run it on the plant database (awb_site).
-- Safe to run again: it only touches its own rows (users pm_*, controllers on ports 59001-59009, DOs PM-DO-*).
-- Never run it on a production plant database.

SET NOCOUNT ON;
SET XACT_ABORT ON;

-- POST /api/gate/tap names the controller by the caller's IP, and a weighing takes its weighbridge from the
-- operator PC's IP (pc_ip). Same machine as the API: 127.0.0.1. API on another server: the IP of the Postman PC.
DECLARE @tester_ip NVARCHAR(50) = '127.0.0.1';
-- The weighbridge the weighings record; must be in SITE_WEIGHBRIDGES of the API.
DECLARE @pc_weighbridge NVARCHAR(30) = 'WB1';

-- Password for every pm_* account: password123
DECLARE @hash NVARCHAR(100) = '$2b$12$YgLFdIVmgyTCh12hALE40.41AViQulqrxP0yYhlYefpOV7yXuhEKG';
DECLARE @now DATETIME2 = SYSUTCDATETIME();

BEGIN TRANSACTION;

-- 1. Roles the collection needs (the TCS backfill from VCF normally has them already).
DECLARE @roles TABLE (code NVARCHAR(50), label NVARCHAR(100));
INSERT @roles VALUES
  ('sampling_operator', 'Sampling Operator'),
  ('sampling_operator_cpo', 'Sampling Operator CPO'),
  ('lab_operator', 'Lab Operator'),
  ('loading_operator', 'Loading Operator'),
  ('shift_lab_leader', 'Shift Lab Leader'),
  ('manager', 'Manager');

INSERT mst_role (id, code, label, created_at, updated_at)
SELECT CONVERT(NVARCHAR(36), NEWID()), r.code, r.label, @now, @now
FROM @roles r
WHERE NOT EXISTS (SELECT 1 FROM mst_role m WHERE m.code = r.code);

-- 2. Mobile (TCS) accounts, one per role. Existing ones are kept (test data refers to them) and reset.
DECLARE @users TABLE (username NVARCHAR(100), name NVARCHAR(150), role_code NVARCHAR(50));
INSERT @users VALUES
  ('pm_sampling', 'Postman Sampling', 'sampling_operator'),
  ('pm_sampling_cpo', 'Postman Sampling CPO', 'sampling_operator_cpo'),
  ('pm_lab', 'Postman Lab', 'lab_operator'),
  ('pm_loading', 'Postman Loading', 'loading_operator'),
  ('pm_lableader', 'Postman Lab Leader', 'shift_lab_leader'),
  ('pm_manager', 'Postman Manager', 'manager');

UPDATE mu
SET name = u.name, password_hash = @hash, role = 'TCS', is_active = 1, updated_at = @now
FROM mst_user mu
JOIN @users u ON u.username = mu.username;

INSERT mst_user (id, username, name, password_hash, role, is_active, created_at, updated_at)
SELECT CONVERT(NVARCHAR(36), NEWID()), u.username, u.name, @hash, 'TCS', 1, @now, @now
FROM @users u
WHERE NOT EXISTS (SELECT 1 FROM mst_user mu WHERE mu.username = u.username);

DELETE ur
FROM mst_user_role ur
JOIN mst_user mu ON mu.id = ur.user_id
JOIN @users u ON u.username = mu.username;

INSERT mst_user_role (id, user_id, role_id, created_at, updated_at)
SELECT CONVERT(NVARCHAR(36), NEWID()), mu.id, r.id, @now, @now
FROM @users u
JOIN mst_user mu ON mu.username = u.username
JOIN mst_role r ON r.code = u.role_code;

-- 3. Controllers at the tester's IP, so Postman can tap at every station.
-- WB9 is a manned weighbridge only for this test; tap with reader 7 (side A, WB IN) or 8 (side B, WB OUT).
-- The last row only maps the tester's PC to @pc_weighbridge for weighings; its address 192.0.2.10 is never used.
-- Keep CONTROLLERS_ENABLED=false while these rows exist: the API would try to connect to them.
-- WB9 has two cameras served by the CCTV simulator (npm run cctv:sim -w @awb/site-api, port 8765).
DELETE FROM awb_cctv_log WHERE controller_id IN (SELECT id FROM mst_controller WHERE controller_port BETWEEN 59001 AND 59009);
DELETE FROM mst_controller WHERE controller_port BETWEEN 59001 AND 59009 OR pc_ip = 'POSTMAN';

INSERT mst_controller (controller_ip, controller_port, usage, wb_side, pc_ip, is_wb_controller, sensor_count, gate_config, cctv_ip, cctv_stream_port, is_active, created_at, updated_at)
VALUES
  (@tester_ip, 59001, 'WB9', 'side_a', NULL, 1, 0, '{"reader":7}', '127.0.0.1', 8765, 1, @now, @now),
  (@tester_ip, 59002, 'WB9', 'side_b', NULL, 1, 0, '{"reader":8}', '127.0.0.1', 8765, 1, @now, @now),
  (@tester_ip, 59003, 'SAMPLING', NULL, NULL, 0, 0, NULL, NULL, NULL, 1, @now, @now),
  (@tester_ip, 59004, 'LOADING', NULL, NULL, 0, 0, NULL, NULL, NULL, 1, @now, @now),
  (@tester_ip, 59005, 'INSPECTION', NULL, NULL, 0, 0, NULL, NULL, NULL, 1, @now, @now),
  ('192.0.2.10', 59009, @pc_weighbridge, 'side_a', @tester_ip, 1, 0, NULL, NULL, NULL, 1, @now, @now);

-- 4. A test tank and hole for unloading/loading (tank_id and hole_id in Postman). Kept between runs.
IF NOT EXISTS (SELECT 1 FROM mst_tank WHERE id = '00000000-0000-4000-8000-0000000000a1')
  INSERT mst_tank (id, tank_no, commodity_code, is_active, created_at, updated_at)
  VALUES ('00000000-0000-4000-8000-0000000000a1', 'PM-TANK-01', NULL, 1, @now, @now);

IF NOT EXISTS (SELECT 1 FROM mst_hole WHERE id = '00000000-0000-4000-8000-0000000000a2')
  INSERT mst_hole (id, tank_id, hole_no, is_active, created_at, updated_at)
  VALUES ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a1', 'PM-HOLE-01', 1, @now, @now);

-- 5. One open test DO per flow, with a quantity that never runs out. The flow comes from the
-- transaction type; a FAME commodity takes the FAME flow whatever the transaction type.
DECLARE @dos TABLE (do_number NVARCHAR(100), transaction_code NVARCHAR(10), commodity_code NVARCHAR(50), relation_code NVARCHAR(50), transporter_code NVARCHAR(50));
INSERT @dos VALUES
  ('PM-DO-BEL', 'BEL', '8010-10.11102', 'AT11000845', 'APL'),
  ('PM-DO-JUL', 'JUL', '8010-10.11102', 'AT11000845', 'APL'),
  ('PM-DO-LSK', 'LSK', '8030-10.11109', 'EUP', NULL),
  ('PM-DO-LSM', 'LSM', '8030-10.11103', 'EUP', NULL),
  ('PM-DO-FAME', 'LSK', '8010-50.40102', 'EUP', NULL);

UPDATE c
SET transaction_code = d.transaction_code, commodity_code = d.commodity_code, relation_code = d.relation_code,
    transporter_code = d.transporter_code, quantity_kg = 999999999, is_closed = 0, closed_at = NULL, is_active = 1, updated_at = @now
FROM mst_contract c
JOIN @dos d ON d.do_number = c.do_number AND c.source = 'SAP';

INSERT mst_contract (id, do_number, do_date, contract_number, transaction_code, commodity_code, relation_code, transporter_code,
  estate_code, quantity_kg, tolerance_percent, is_closed, source, is_active, created_at, updated_at)
SELECT CONVERT(NVARCHAR(36), NEWID()), d.do_number, @now, d.do_number, d.transaction_code, d.commodity_code, d.relation_code,
  d.transporter_code, 'PLANT EUP KIJING', 999999999, 2, 0, 'SAP', 1, @now, @now
FROM @dos d
WHERE NOT EXISTS (SELECT 1 FROM mst_contract c WHERE c.do_number = d.do_number AND c.source = 'SAP');

COMMIT;

SELECT username, role FROM mst_user WHERE username LIKE 'pm[_]%' ORDER BY username;
SELECT id, controller_ip, controller_port, usage, wb_side, pc_ip FROM mst_controller WHERE controller_port BETWEEN 59001 AND 59009 ORDER BY id;
