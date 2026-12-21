-- Store the news translation API key pasted by an admin.
ALTER TABLE "NewsSyncState" ADD COLUMN "aiApiKey" TEXT;
