-- CreateEnum
CREATE TYPE "PosterTemplate" AS ENUM ('NEWS', 'RANKING');

-- DropForeignKey
ALTER TABLE "Post" DROP CONSTRAINT "Post_newsItemId_fkey";

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "ranking" JSONB,
ADD COLUMN     "template" "PosterTemplate" NOT NULL DEFAULT 'NEWS',
ALTER COLUMN "newsItemId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
