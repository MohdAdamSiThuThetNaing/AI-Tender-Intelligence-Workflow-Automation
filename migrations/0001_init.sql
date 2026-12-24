create extension if not exists pgcrypto;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  role text not null check (role in ('administrator','portfolio_leader','tender_coordinator','project_manager','reviewer','executive')),
  portfolio text,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

create table settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

create sequence tender_no;

create table tenders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default 'TND-' || lpad(nextval('tender_no')::text, 4, '0'),
  title text not null,
  reference text,
  client text,
  source text,
  publication_date date,
  closing_at timestamptz,
  closing_has_time boolean not null default false,
  timezone text,
  timezone_assumed boolean not null default false,
  location text,
  project_type text,
  portfolio text,
  scope text,
  submission_instructions text,
  lists jsonb not null default '{}',            -- deliverables, evaluation, qualifications, insurance, risks (each item keeps its quote)
  evidence jsonb not null default '{}',         -- field -> {documentId, quote, page, provider}
  confirmed_fields text[] not null default '{}',
  documents_complete boolean not null default false,
  confidential boolean not null default false,
  stage text not null default 'identified' check (stage in ('identified','pursuit','administration','go_no_go','proposal','submission','awaiting','won','lost','withdrawn','declined')),
  responsible_id uuid references users(id),
  score numeric(5,1),
  recommendation text check (recommendation in ('Go','Hold','No-Go')),
  pursuit_decision text check (pursuit_decision in ('pursue','decline','more_info')),
  formal_decision text check (formal_decision in ('go','no_go','hold')),
  folder_name text,
  folder_path text,
  compliance_reviewed_by uuid references users(id),
  compliance_reviewed_at timestamptz,
  sync_status text not null default 'none' check (sync_status in ('none','pending','synced','failed')),
  version integer not null default 1,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on tenders (stage);
create index on tenders (closing_at);

create table documents (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid references tenders(id),
  filename text not null,
  mime text,
  size integer not null,
  sha256 text not null,
  content bytea not null,
  text text,
  kind text not null default 'original' check (kind in ('original','addendum','correspondence','assessment','approval','working','compliance','submission','handover')),
  version integer not null default 1,
  parse_status text not null default 'pending' check (parse_status in ('pending','ok','needs_ocr','password','corrupt','unsupported')),
  parse_error text,
  sp_path text,
  sp_status text not null default 'none' check (sp_status in ('none','pending','synced','failed')),
  uploaded_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index on documents (tender_id);
create index on documents (sha256);

create table chunks (
  id bigint generated always as identity primary key,
  document_id uuid not null references documents(id) on delete cascade,
  page integer,
  body text not null,
  tsv tsvector generated always as (to_tsvector('english', body)) stored
);
create index on chunks using gin (tsv);

create table intakes (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references intakes(id),
  document_id uuid references documents(id),
  filename text not null,
  target_tender_id uuid references tenders(id),   -- a person chose this tender
  force_new boolean not null default false,       -- a person said it is not a duplicate
  status text not null default 'queued' check (status in ('queued','processing','done','needs_review','failed','dismissed')),
  category text,
  confidence numeric(4,3),
  reason text,
  provider text,
  result jsonb not null default '[]',           -- [{tenderId, code, outcome, note}]
  error text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table requirements (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id),
  text text not null,
  category text,
  mandatory boolean not null default true,
  document_id uuid references documents(id),
  quote text,
  page integer,
  status text not null default 'unknown' check (status in ('met','not_met','unknown')),
  rationale text,
  decided_by uuid references users(id),         -- set when a person overrides the AI status
  response text,
  owner_id uuid references users(id),
  created_at timestamptz not null default now()
);
create index on requirements (tender_id);

create table assessments (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id),
  score numeric(5,1),
  recommendation text not null,
  explanation text not null,
  criteria jsonb not null,
  risks jsonb not null default '[]',
  gaps jsonb not null default '[]',
  missing jsonb not null default '[]',
  actions jsonb not null default '[]',
  provider text not null,
  created_at timestamptz not null default now()
);
create index on assessments (tender_id, created_at desc);

create table decisions (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id),
  kind text not null check (kind in ('pursuit','formal')),
  decision text not null,
  comments text,
  user_id uuid not null references users(id),
  assessment_id uuid references assessments(id),
  created_at timestamptz not null default now()
);

create table changes (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id),
  field text not null,
  old_value text,
  new_value text,
  document_id uuid references documents(id),
  quote text,
  origin text not null,                          -- addendum | document | register | person
  status text not null default 'applied' check (status in ('applied','conflict','rejected')),
  created_at timestamptz not null default now()
);
create index on changes (tender_id);

create table packages (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references tenders(id),
  kind text not null check (kind in ('proposal','project')),
  content jsonb not null,
  delivery_status text not null default 'not_sent' check (delivery_status in ('not_sent','pending','sent','failed')),
  delivery_ref text,
  created_at timestamptz not null default now(),
  unique (tender_id, kind)
);

create table submissions (
  tender_id uuid primary key references tenders(id),
  submitted_at timestamptz not null,
  method text not null,
  confirmation text,
  document_ids uuid[] not null default '{}',
  user_id uuid not null references users(id),
  created_at timestamptz not null default now()
);

create table outcomes (
  tender_id uuid primary key references tenders(id),
  outcome text not null check (outcome in ('won','lost','withdrawn')),
  feedback text,
  reasons text,
  lessons text,
  user_id uuid not null references users(id),
  created_at timestamptz not null default now()
);

create table jobs (
  id bigint generated always as identity primary key,
  type text not null,
  payload jsonb not null default '{}',
  dedupe_key text,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts integer not null default 0,
  max_attempts integer not null default 4,
  run_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create unique index jobs_dedupe on jobs (dedupe_key) where status = 'queued';
create index on jobs (status, run_at);

create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references users(id),
  actor text not null,
  action text not null,
  tender_id uuid references tenders(id),
  document_id uuid references documents(id),
  detail jsonb not null default '{}'
);
create index on audit_log (tender_id, at desc);

-- The audit log is append-only, even for application code.
create function audit_is_append_only() returns trigger language plpgsql as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_no_change before update or delete on audit_log for each row execute function audit_is_append_only();
