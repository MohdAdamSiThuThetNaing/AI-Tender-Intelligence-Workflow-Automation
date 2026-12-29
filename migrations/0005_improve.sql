-- The Improvement Agent. Its own work is listed with the work of the other agents.
alter table agent_runs drop constraint agent_runs_agent_check;
alter table agent_runs add constraint agent_runs_agent_check check (agent in ('watcher','analyst','assistant','improver'));
-- What a person said about an answer. The words are sent on purpose, so that the assistant can get better.
create table answer_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  tender_id uuid references tenders(id),
  asked text not null check (asked in ('watcher','analyst','assistant')),
  question text not null,
  answer text not null,
  good boolean not null,
  note text,
  created_at timestamptz not null default now()
);
create index on answer_feedback (created_at desc) where not good;
-- One check of one agent: how well it does now, and what the Improvement Agent suggests.
create table improvements (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent in ('watcher','analyst','assistant')),
  status text not null default 'queued' check (status in ('queued','running','fine','ready','dropped','failed','approved','rejected')),
  base_version integer not null default 0,       -- the version of the lessons that was tested
  rules_before jsonb not null default '[]',
  rules_after jsonb,
  why text,
  cases jsonb not null default '[]',             -- [{key, kind, label, expected, tenderId, seen, before, after, got}]
  note text,                                     -- why it stopped, or the reason of the person who decided
  provider text,
  asked_by uuid references users(id),            -- null: started by itself
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  decided_by uuid references users(id),
  decided_at timestamptz
);
create index on improvements (agent, created_at desc);
create unique index improvements_one_at_a_time on improvements (agent) where status in ('queued','running','ready');
-- Every version of the lessons. Version 0 is the built-in prompt without lessons.
create table lesson_versions (
  agent text not null check (agent in ('watcher','analyst','assistant')),
  version integer not null check (version > 0),
  rules jsonb not null,
  note text,
  improvement_id uuid references improvements(id),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  primary key (agent, version)
);
