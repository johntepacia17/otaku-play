-- CreateEnum
CREATE TYPE "NewsStatus" AS ENUM ('NEW', 'SKIPPED', 'QUEUED', 'DRAFTED');

-- CreateEnum
CREATE TYPE "PostStatus" AS ENUM ('GENERATING', 'READY', 'APPROVED', 'PUBLISHING', 'PUBLISHED', 'FAILED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ImageSource" AS ENUM ('ANILIST', 'JIKAN', 'MAL_ARTICLE', 'WEB', 'UPLOAD');

-- CreateTable
CREATE TABLE "NewsItem" (
    "id" TEXT NOT NULL,
    "guid" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "thumbnailUrl" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "bodyText" TEXT,
    "relatedAnime" JSONB,
    "status" "NewsStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NewsItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Post" (
    "id" TEXT NOT NULL,
    "newsItemId" TEXT NOT NULL,
    "status" "PostStatus" NOT NULL DEFAULT 'GENERATING',
    "tag" TEXT NOT NULL DEFAULT 'NEWS',
    "headline" TEXT,
    "highlight" TEXT,
    "subtitle" TEXT,
    "caption" TEXT,
    "hashtags" TEXT[],
    "imageUrl" TEXT,
    "imageCredit" TEXT,
    "posterPath" TEXT,
    "fbPostId" TEXT,
    "canvaDesignUrl" TEXT,
    "error" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImageCandidate" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "source" "ImageSource" NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "matchScore" DOUBLE PRECISION,
    "matchReason" TEXT,
    "selected" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ImageCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentRun" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "transcript" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "NewsItem_guid_key" ON "NewsItem"("guid");

-- CreateIndex
CREATE INDEX "NewsItem_status_publishedAt_idx" ON "NewsItem"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "Post_status_createdAt_idx" ON "Post"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Post_newsItemId_idx" ON "Post"("newsItemId");

-- CreateIndex
CREATE INDEX "ImageCandidate_postId_idx" ON "ImageCandidate"("postId");

-- CreateIndex
CREATE INDEX "AgentRun_postId_idx" ON "AgentRun"("postId");

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImageCandidate" ADD CONSTRAINT "ImageCandidate_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
