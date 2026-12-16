-- Test lane for the unmanned weighbridge Postman collection. Run docs/postman/tcs-e2e/setup.sql first (accounts, DOs).
-- Safe to run again. Never run it on a production plant database.

SET NOCOUNT ON;
SET XACT_ABORT ON;

-- Same tester IP as tcs-e2e/setup.sql: POST /api/gate/tap names the controller by the caller's IP.
DECLARE @tester_ip NVARCHAR(50) = '127.0.0.1';
-- The test truck (plate_number in Postman) and its tare range for the over-tare case.
DECLARE @plate NVARCHAR(30) = 'A 8264 NA';
DECLARE @now DATETIME2 = SYSUTCDATETIME();

BEGIN TRANSACTION;

-- 1. All controllers at one IP are one board with readers 1-9. Other WB rows at the tester IP (except WB9 of
-- tcs-e2e) would take readers this lane needs, so they are switched off, not deleted.
UPDATE mst_controller
SET is_active = 0, updated_at = @now
WHERE controller_ip = @tester_ip AND usage LIKE 'WB%' AND usage NOT IN ('WB8', 'WB9') AND is_active = 1;

-- 2. Lane WB8: side A entry reader 1, kiosk data reader 2, capture reader 3; side B entry reader 4.
-- Its indicator is the simulator (INDICATORS lane WB8), its cameras the CCTV simulator on port 8765.
DELETE FROM awb_cctv_log WHERE controller_id IN (SELECT id FROM mst_controller WHERE controller_port IN (59011, 59012));
DELETE FROM mst_controller WHERE controller_port IN (59011, 59012);

INSERT mst_controller (controller_ip, controller_port, usage, wb_side, pc_ip, is_wb_controller, sensor_count, gate_config, cctv_ip, cctv_stream_port, is_active, created_at, updated_at)
VALUES
  (@tester_ip, 59011, 'WB8', 'side_a', NULL, 1, 0, '{"reader":1,"kiosk_reader":2,"capture_reader":3}', '127.0.0.1', 8765, 1, @now, @now),
  (@tester_ip, 59012, 'WB8', 'side_b', NULL, 1, 0, '{"reader":4}', '127.0.0.1', 8765, 1, @now, @now);

-- The truck leaves by the barrier on the other side.
DECLARE @side_a INT = (SELECT id FROM mst_controller WHERE controller_port = 59011);
DECLARE @side_b INT = (SELECT id FROM mst_controller WHERE controller_port = 59012);

UPDATE mst_controller SET gate_config = '{"reader":1,"kiosk_reader":2,"capture_reader":3,"exit_controller_id":' + CAST(@side_b AS NVARCHAR) + '}' WHERE id = @side_a;
UPDATE mst_controller SET gate_config = '{"reader":4,"exit_controller_id":' + CAST(@side_a AS NVARCHAR) + '}' WHERE id = @side_b;

-- 3. Over tare: FAME (PM-DO-FAME) checks the tare, and the test truck's tare must be 4000-6000 kg.
UPDATE mst_commodity SET check_tare = 1, updated_at = @now WHERE code = '8010-50.40102' AND source = 'SAP';
UPDATE mst_vehicle SET tare_min_kg = 4000, tare_max_kg = 6000, updated_at = @now WHERE plate_number = @plate AND is_active = 1;

-- 4. An old lane session from an earlier run would keep the lane busy.
DELETE FROM awb_wb_lane WHERE lane = 'WB8';

COMMIT;

SELECT id, controller_ip, controller_port, usage, wb_side, gate_config, is_active FROM mst_controller WHERE controller_ip = @tester_ip ORDER BY id;
