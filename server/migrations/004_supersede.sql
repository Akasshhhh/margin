-- 004: superseded versions keep their metadata for audit but lose their
-- content and file, so storage does not grow without bound.
alter table document_versions drop constraint if exists document_versions_status_check;
alter table document_versions
  add constraint document_versions_status_check
  check (status in ('processing', 'ready', 'failed', 'superseded'));

alter table document_versions alter column storage_path drop not null;
