-- 005: store the uploaded PDF alongside its version.
-- A free host has no persistent disk, and a database commit can never leave a
-- file behind, so the bytes live where the metadata does.
create table if not exists document_files (
  version_id uuid primary key references document_versions(id) on delete cascade,
  bytes bytea not null,
  mime text not null default 'application/pdf',
  created_at timestamptz not null default now()
);
