-- AlterTable
ALTER TABLE "awb_bel_line" ADD COLUMN     "truck_code" VARCHAR(11);

-- AlterTable
ALTER TABLE "awb_jul_line" ADD COLUMN     "truck_code" VARCHAR(11);

-- AlterTable
ALTER TABLE "awb_jul_registration" ADD COLUMN     "truck_code" VARCHAR(11);

-- Existing trucks get a code: multi-DO trips on the registration, every other line on itself.
DO $$
DECLARE
  item record;
  code text;
BEGIN
  FOR item IN
    SELECT 'R' AS kind, id FROM "awb_jul_registration" WHERE "is_multi"
    UNION ALL
    SELECT 'J', l.id FROM "awb_jul_line" l JOIN "awb_jul_registration" r ON r.id = l."registration_id" WHERE NOT r."is_multi"
    UNION ALL
    SELECT 'B', id FROM "awb_bel_line"
  LOOP
    LOOP
      code := 'PR-' || (
        SELECT string_agg(substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + floor(random() * 32)::int, 1), '')
        FROM generate_series(1, 8)
      );
      EXIT WHEN NOT EXISTS (SELECT 1 FROM "awb_jul_registration" WHERE "truck_code" = code)
        AND NOT EXISTS (SELECT 1 FROM "awb_jul_line" WHERE "truck_code" = code)
        AND NOT EXISTS (SELECT 1 FROM "awb_bel_line" WHERE "truck_code" = code);
    END LOOP;

    IF item.kind = 'R' THEN
      UPDATE "awb_jul_registration" SET "truck_code" = code WHERE id = item.id;
    ELSIF item.kind = 'J' THEN
      UPDATE "awb_jul_line" SET "truck_code" = code WHERE id = item.id;
    ELSE
      UPDATE "awb_bel_line" SET "truck_code" = code WHERE id = item.id;
    END IF;
  END LOOP;
END $$;

-- CreateIndex
CREATE UNIQUE INDEX "awb_bel_line_truck_code_key" ON "awb_bel_line"("truck_code");

-- CreateIndex
CREATE UNIQUE INDEX "awb_jul_line_truck_code_key" ON "awb_jul_line"("truck_code");

-- CreateIndex
CREATE UNIQUE INDEX "awb_jul_registration_truck_code_key" ON "awb_jul_registration"("truck_code");
