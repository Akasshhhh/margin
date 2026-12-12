-- 003: citations must not be able to dangle on a deleted document.
delete from citations c
 where c.document_id is not null
   and not exists (select 1 from documents d where d.id = c.document_id);

alter table citations
  drop constraint if exists citations_document_fk;
alter table citations
  add constraint citations_document_fk
  foreign key (document_id) references documents(id) on delete cascade;
