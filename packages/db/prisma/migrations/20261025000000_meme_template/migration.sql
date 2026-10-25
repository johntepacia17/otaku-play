-- AlterEnum
ALTER TYPE "PosterTemplate" ADD VALUE 'MEME';

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "meme" JSONB;
