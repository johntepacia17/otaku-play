-- AlterEnum
ALTER TYPE "PosterTemplate" ADD VALUE 'RECOMMENDATION';

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "recommendation" JSONB;
