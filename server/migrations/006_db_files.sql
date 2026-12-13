-- 006: storage_path and the cleanup queue are obsolete now that files live in
-- Postgres. Run only after backfilling existing files (scripts/backfill-files).
alter table document_versions drop column if exists storage_path;
drop table if exists cleanup_queue;
