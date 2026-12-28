-- One row for each piece of work that an agent did.
create table agent_runs (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent in ('watcher','analyst','assistant')),
  label text not null,
  summary text,
  status text not null default 'running' check (status in ('running','done','failed')),
  error text,
  provider text,
  tender_ids uuid[] not null default '{}',
  user_id uuid references users(id),
  test boolean not null default false,
  tokens_in integer not null default 0,
  tokens_out integer not null default 0,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on agent_runs (agent, started_at desc);
