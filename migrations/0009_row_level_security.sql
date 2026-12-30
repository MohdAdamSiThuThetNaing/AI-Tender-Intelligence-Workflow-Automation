-- Row level security: the database itself checks which tenders a person may see.
-- lib/db.ts does the work of a signed-in person as the role tender_app and says who the person is.
-- Background work, sign-in, migrations and seeds keep the login role of the app, which sees everything.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'tender_app') then create role tender_app nologin nosuperuser nobypassrls; end if;
exception when duplicate_object or unique_violation then null; end $$;
do $$ begin
  if not pg_has_role(current_user, 'tender_app', 'member') then execute format('grant tender_app to %I', current_user); end if;
end $$;

create function app_user() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create function app_confidential() returns boolean language sql stable as $$ select coalesce(current_setting('app.see_confidential', true), '') = 'yes' $$;
-- The one rule. lib/auth.ts has the same rule for the application. Without a person nothing is visible.
create function app_may_see(confidential boolean, responsible_id uuid) returns boolean language sql stable as
$$ select app_user() is not null and (not confidential or app_confidential() or coalesce(responsible_id = app_user(), false)) $$;

-- These functions read with the rights of the owner. A policy could not notice a hidden tender otherwise.
create function app_sees_all(ids uuid[]) returns boolean language sql stable security definer set search_path = public, pg_temp as
$$ select app_user() is not null and not exists (select 1 from tenders t where t.id = any(ids) and not app_may_see(t.confidential, t.responsible_id)) $$;
create function app_intake_tenders(target uuid, result jsonb) returns uuid[] language sql immutable as
$$ select array(select (r->>'tenderId')::uuid from jsonb_array_elements(coalesce(result, '[]')) r where r->>'tenderId' is not null) || target $$;
create function app_sees_file(file uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as
$$ select app_user() is not null and not exists (select 1 from intakes i where i.document_id = file and not app_sees_all(app_intake_tenders(i.target_tender_id, i.result))) $$;

alter table tenders enable row level security;
create policy tenders_visible on tenders for all to tender_app using (app_may_see(confidential, responsible_id));

do $$ declare t text; begin
  foreach t in array array['requirements','assessments','decisions','changes','packages','submissions','outcomes','reminders','addenda'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for all to tender_app using (exists (select 1 from tenders t where t.id = tender_id))', t || '_visible', t);
  end loop;
end $$;

alter table answer_feedback enable row level security;
create policy answer_feedback_visible on answer_feedback for all to tender_app using (app_user() is not null and (tender_id is null or exists (select 1 from tenders t where t.id = tender_id)));

-- A file without a tender is the original upload. It follows the tenders that were read from it.
alter table documents enable row level security;
create policy documents_visible on documents for all to tender_app using (case when tender_id is null then app_sees_file(id) else exists (select 1 from tenders t where t.id = tender_id) end);
alter table chunks enable row level security;
create policy chunks_visible on chunks for all to tender_app using (exists (select 1 from documents d where d.id = document_id));

alter table intakes enable row level security;
create policy intakes_visible on intakes for all to tender_app using (app_sees_all(app_intake_tenders(target_tender_id, result)));
alter table mails enable row level security;
create policy mails_visible on mails for all to tender_app using (app_user() is not null and (intake_id is null or exists (select 1 from intakes i where i.id = intake_id)));
alter table agent_runs enable row level security;
create policy agent_runs_visible on agent_runs for all to tender_app using (app_sees_all(tender_ids));

-- Everybody's actions are written down, but an entry about a hidden tender cannot be read.
alter table audit_log enable row level security;
create policy audit_log_read on audit_log for select to tender_app using (app_user() is not null and (tender_id is null or exists (select 1 from tenders t where t.id = tender_id)));
create policy audit_log_write on audit_log for insert to tender_app with check (app_user() is not null);
