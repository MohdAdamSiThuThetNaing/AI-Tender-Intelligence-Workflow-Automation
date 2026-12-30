-- What an administrator needs to know: problems over time, errors, sign-ins and backups.
create table problems (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  state text not null check (state in ('warn','bad')),
  text text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  told_at timestamptz,       -- the channel was told that it started
  told_end_at timestamptz    -- the channel was told that it is over
);
create unique index problems_open on problems (name) where ended_at is null;
create index on problems (started_at desc);

create table app_errors (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('api','page','browser','background')),
  place text not null,
  message text not null,
  ref text,                  -- the error number that the person saw last
  count int not null default 1,
  user_id uuid references users(id),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  fixed_at timestamptz
);
create unique index app_errors_open on app_errors (source, place, message) where fixed_at is null;

-- Only accounts that exist are named. Somebody may type a password into the email field.
create table sign_ins (
  id bigint generated always as identity primary key,
  user_id uuid references users(id),
  result text not null check (result in ('ok','wrong','blocked','off')),
  created_at timestamptz not null default now()
);
create index on sign_ins (created_at desc);

create table backups (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'running' check (status in ('running','done','failed')),
  file text,
  size bigint,
  error text,
  user_id uuid references users(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index backups_running on backups ((true)) where status = 'running';

-- No policy: a person never reads or writes these tables directly. The application does it after it checked the right.
alter table problems enable row level security;
alter table app_errors enable row level security;
alter table sign_ins enable row level security;
alter table backups enable row level security;
