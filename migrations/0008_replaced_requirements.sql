-- A requirement that an addendum replaced. It leaves the score and the lists, but it is kept, and a person can bring it back.
alter table requirements add column replaced_at timestamptz;
alter table requirements add column replaced_by uuid references users(id);
alter table requirements add column replaced_addendum uuid references addenda(id);
alter table requirements add column replaces uuid references requirements(id); -- set on the requirement that was added in its place
