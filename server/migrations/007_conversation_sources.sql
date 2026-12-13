-- 007: a conversation can be scoped to any subset of the user's documents.
-- NULL means the whole library; an array selects specific sources.
alter table conversations add column if not exists document_ids uuid[];

update conversations
   set document_ids = array[document_id]
 where scope = 'document' and document_id is not null and document_ids is null;
