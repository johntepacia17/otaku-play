-- AlterEnum
ALTER TYPE "PosterTemplate" ADD VALUE 'CURATED_LIST';

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "curatedList" JSONB,
ADD COLUMN     "posterPages" INTEGER NOT NULL DEFAULT 1;
