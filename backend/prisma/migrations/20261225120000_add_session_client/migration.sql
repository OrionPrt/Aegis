-- CreateEnum
CREATE TYPE "SessionClient" AS ENUM ('WEB', 'EXTENSION');

-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "client" "SessionClient" NOT NULL DEFAULT 'WEB';
