-- ViralLens schema (D-001, D-004, D-005, D-006, D-009, D-011)
create extension if not exists vector;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  active_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  version int not null,
  status text not null check (status in ('processing', 'ready', 'failed')),
  storage_path text not null,
  original_filename text not null,
  page_count int,
  extraction_warnings jsonb not null default '[]'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

alter table documents
  drop constraint if exists documents_active_version_fk;
alter table documents
  add constraint documents_active_version_fk
  foreign key (active_version_id) references document_versions(id) on delete set null;

create table if not exists chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  version_id uuid not null references document_versions(id) on delete cascade,
  page int not null,
  ord int not null,
  content text not null,
  content_type text not null default 'prose' check (content_type in ('prose', 'table')),
  bbox jsonb,
  start_offset int,
  end_offset int,
  embedding vector(1536) not null
);

create index if not exists chunks_version_idx on chunks(version_id);
create index if not exists chunks_document_idx on chunks(document_id);
create index if not exists chunks_user_idx on chunks(user_id);
create index if not exists documents_user_idx on documents(user_id);
create index if not exists sessions_token_idx on sessions(token_hash);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  document_id uuid references documents(id) on delete set null,
  scope text not null default 'all' check (scope in ('all', 'document')),
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists citations (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references messages(id) on delete cascade,
  chunk_id uuid references chunks(id) on delete set null,
  document_id uuid,
  version_id uuid,
  page int,
  quote text
);

create table if not exists cleanup_queue (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null,
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  done_at timestamptz
);

create index if not exists cleanup_pending_idx on cleanup_queue(created_at) where done_at is null;
