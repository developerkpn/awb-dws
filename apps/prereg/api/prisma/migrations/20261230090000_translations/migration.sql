-- AlterTable
ALTER TABLE "mst_user" ADD COLUMN     "language" VARCHAR(5) NOT NULL DEFAULT 'id';

-- CreateTable
CREATE TABLE "mst_translation" (
    "text_key" VARCHAR(120) NOT NULL,
    "language" VARCHAR(5) NOT NULL,
    "text" VARCHAR(1000) NOT NULL,
    "default_text" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mst_translation_pkey" PRIMARY KEY ("text_key","language")
);
