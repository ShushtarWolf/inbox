-- Hide the three clubs explicitly requested from the public directory, sitemap,
-- and other catalog surfaces. Their direct /clubs/:slug pages remain available.
UPDATE "Club"
SET "isUnlisted" = TRUE
WHERE "slug" IN ('club-985130', 'club-6a9617', 'iust-tennis');
