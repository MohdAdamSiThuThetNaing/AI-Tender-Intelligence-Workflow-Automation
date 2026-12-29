-- 1. How long a tender has waited in its stage, and the reminders that were sent about it.
alter table tenders add column stage_since timestamptz not null default now();
update tenders set stage_since = updated_at;
create function tender_stage_moved() returns trigger language plpgsql as $$
begin if new.stage is distinct from old.stage then new.stage_since := now(); end if; return new; end $$;
create trigger tender_stage before update on tenders for each row execute function tender_stage_moved();
create table reminders (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id),
  kind text not null check (kind in ('pursuit','formal','closing','addendum')),
  step integer not null,
  episode timestamptz not null,                 -- the wait that this reminder belongs to
  people text not null,
  text text not null,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','dropped')),
  channel text,
  error text,
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (tender_id, kind, episode, step)
);
-- 2. What each addendum changed. A person has to read it before the work goes on.
create table addenda (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id),
  filename text not null,
  changes jsonb not null default '[]',          -- [{field, old, new, quote}]
  added jsonb not null default '[]',            -- [{id, text, mandatory}] new requirements
  recheck jsonb not null default '[]',          -- [{id, text, because}] older requirements that are close to a new one
  items jsonb not null default '[]',            -- [{list, text}] for example evaluation criteria
  after_go boolean not null default false,
  created_at timestamptz not null default now(),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz
);
create index on addenda (tender_id);
-- 5. The cost of making a bid.
alter table tenders add column bid_hours numeric(7,1) check (bid_hours >= 0);
alter table tenders add column bid_value numeric(14,2) check (bid_value >= 0);
-- 6. Who decides while a person is away.
create table absences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  stand_in_id uuid not null references users(id),
  from_date date not null,
  to_date date not null,
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (user_id <> stand_in_id), check (to_date >= from_date)
);
create index on absences (stand_in_id) where ended_at is null;
alter table decisions add column for_user_id uuid references users(id);
