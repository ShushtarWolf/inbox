-- Optional source photo for the public news list. Existing rows stay NULL.
ALTER TABLE "NewsArticle" ADD COLUMN "imageUrl" TEXT;
