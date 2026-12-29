-- People can be switched off without losing the history of what they did.
alter table users add column active boolean not null default true;
alter table users add column must_change boolean not null default false;  -- a password that an administrator made
alter table users add column last_login_at timestamptz;
-- For the monthly AI budget and the audit log page.
create index agent_runs_started on agent_runs (started_at);
create index audit_log_at on audit_log (at desc);
