-- 002: indexes for delete/chat paths, and the embedding model that produced
-- each vector so a model change cannot silently mix incompatible vectors.
create index if not exists citations_document_idx on citations(document_id);
create index if not exists citations_message_idx on citations(message_id);
create index if not exists messages_conversation_idx on messages(conversation_id);

alter table chunks
  add column if not exists embedding_model text not null default 'openai/text-embedding-3-small';

create index if not exists chunks_embedding_model_idx on chunks(embedding_model);
