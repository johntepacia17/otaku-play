-- AlterEnum
ALTER TYPE "PosterTemplate" ADD VALUE 'ANNIVERSARY';

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "anniversary" JSONB;
