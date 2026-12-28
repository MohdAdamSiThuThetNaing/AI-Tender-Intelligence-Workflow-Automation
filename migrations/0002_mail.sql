-- Emails that the tender watcher found in the connected mailbox.
create table mailboxes (
  provider text not null,
  mailbox text not null,
  cursor text,                                   -- where the next check continues (Microsoft Graph delta link)
  started_at timestamptz not null default now(), -- older emails are not read
  next_at timestamptz not null default now(),    -- also the lease: only one worker checks at a time
  last_ok_at timestamptz,
  last_error text,
  failures integer not null default 0,
  primary key (provider, mailbox)
);
create table mails (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  mailbox text not null,
  external_id text not null,
  message_id text,                               -- stays the same when the email is moved to another folder and back
  subject text not null,
  sender_name text,
  sender_email text,
  preview text,
  received_at timestamptz not null,
  intake_id uuid references intakes(id),
  problem text,                                  -- why the email could not be fetched
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, mailbox, external_id)
);
create unique index on mails (provider, mailbox, message_id) where message_id is not null;
create index on mails (received_at desc);
