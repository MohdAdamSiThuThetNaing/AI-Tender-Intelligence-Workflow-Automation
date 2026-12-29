-- A person confirmed that a file belongs to the chosen tender, although it names another one.
alter table intakes add column confirmed_target boolean not null default false;
