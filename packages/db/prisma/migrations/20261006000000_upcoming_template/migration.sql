-- AlterEnum
ALTER TYPE "PosterTemplate" ADD VALUE 'UPCOMING';

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "upcoming" JSONB;
