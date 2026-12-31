/**
 * The notes app's schema as the course builds it, each step tagged with the lesson that adds it.
 * The numbered steps are the lessons' migration files verbatim; the demo steps add rows.
 */
export const MIGRATIONS: { id: string; lesson: number; sql: string }[] = [
  {
    id: "001_schema",
    lesson: 9,
    sql: `-- schema.sql

create table users (
  id serial primary key,
  email text not null unique,
  password_hash text not null,
  name text not null
);

create table notes (
  id serial primary key,
  user_id integer not null references users (id) on delete cascade,
  text text not null
);

create table sessions (
  token_hash text primary key,
  user_id integer not null references users (id) on delete cascade,
  expires_at timestamptz not null
);
`,
  },
  {
    id: "002_add_created_at",
    lesson: 9,
    sql: `-- 002_add_created_at.sql

alter table notes
  add column created_at timestamptz not null default now();
`,
  },
  {
    id: "demo-base",
    lesson: 9,
    sql: `-- demo data
insert into users (email, password_hash, name) values
  ('rafi@example.com', 'not-a-real-hash', 'Rafi'),
  ('demo@example.com', 'not-a-real-hash', 'demo'),
  ('acme_admin@example.com', 'not-a-real-hash', 'acme_admin');
insert into notes (user_id, text, created_at) values
  (1, 'Read about database indexes', '2026-01-05 09:00+00'),
  (1, 'Buy milk and tea', '2026-01-07 18:30+00'),
  (2, 'Globex demo on Friday', '2026-02-02 11:15+00'),
  (2, 'Try the search endpoint', '2026-02-20 14:00+00'),
  (3, 'Acme launch checklist', '2026-03-03 08:45+00'),
  (3, 'Renew the Acme domain', '2026-03-18 16:20+00');
`,
  },
  {
    id: "003_add_role",
    lesson: 15,
    sql: `-- 003_add_role.sql

alter table users
  add column role text not null default 'user'
  check (role in ('user', 'admin'));
`,
  },
  {
    id: "demo-admin",
    lesson: 15,
    sql: `-- demo data: one admin
update users set role = 'admin' where email = 'acme_admin@example.com';
`,
  },
  {
    id: "004_password_resets",
    lesson: 17,
    sql: `-- 004_password_resets.sql

create table password_resets (
  id serial primary key,
  user_id integer not null references users (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
`,
  },
  {
    id: "005_notes_updated_at",
    lesson: 19,
    sql: `alter table notes add column updated_at timestamptz;
`,
  },
  {
    id: "006_attachments",
    lesson: 22,
    sql: `alter table notes add column attachment_path text, add column attachment_type text;
`,
  },
  {
    id: "007_processed_events",
    lesson: 25,
    sql: `create table processed_events (id text primary key, type text not null, received_at timestamptz not null default now());
`,
  },
  {
    id: "008_notes_search",
    lesson: 28,
    sql: `alter table notes add column search tsvector generated always as (to_tsvector('english', text)) stored;
create index notes_search_idx on notes using gin (search);
`,
  },
  {
    id: "009_credits_and_pins",
    lesson: 29,
    sql: `alter table users add column credits integer not null default 10;
alter table notes add column pinned boolean not null default false;
`,
  },
  {
    id: "010_notes_user_created_index",
    lesson: 30,
    sql: `create index notes_user_created_idx on notes (user_id, created_at, id);
`,
  },
  {
    id: "011_idempotency_keys",
    lesson: 31,
    sql: `create table idempotency_keys (
  user_id integer not null references users(id) on delete cascade,
  key text not null,
  request_hash text not null,
  status integer not null,
  body jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
`,
  },
  {
    id: "012_google_sign_in",
    lesson: 35,
    sql: `alter table users add column google_sub text unique;
`,
  },
  {
    id: "013_notes_body",
    lesson: 37,
    sql: `alter table notes add column body text;
`,
  },
  {
    id: "014_notes_body_backfill",
    lesson: 37,
    sql: `update notes set body = text where body is null;
alter table notes alter column body set not null;
alter table notes alter column text drop not null;
alter table notes drop column search;
alter table notes add column search tsvector generated always as (to_tsvector('english', body)) stored;
create index notes_search_idx on notes using gin (search);
`,
  },
  {
    id: "015_notes_drop_text",
    lesson: 37,
    sql: `alter table notes drop column text;
`,
  },
  {
    id: "016_refresh_tokens",
    lesson: 40,
    sql: `create table refresh_tokens (
  id serial primary key,
  user_id integer not null references users(id) on delete cascade,
  family_id uuid not null,
  token_hash text not null unique,
  used_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index refresh_tokens_family_idx on refresh_tokens (family_id);
`,
  },
  {
    id: "017_soft_delete_and_audit",
    lesson: 41,
    sql: `alter table notes add column deleted_at timestamptz;
create index notes_live_idx on notes (user_id, created_at, id) where deleted_at is null;

create table audit_log (
  id serial primary key,
  user_id integer references users(id) on delete set null,
  action text not null,
  entity text not null,
  entity_id integer not null,
  at timestamptz not null default now(),
  details jsonb not null default '{}'
);
`,
  },
  {
    id: "018_payments",
    lesson: 45,
    sql: `create table payments (
  id serial primary key,
  user_id integer not null references users(id) on delete cascade,
  stripe_session_id text not null unique,
  credits integer not null,
  created_at timestamptz not null default now()
);
`,
  },
  {
    id: "019_orgs",
    lesson: 46,
    sql: `create table orgs (
  id serial primary key,
  name text not null,
  -- set only on each user's personal org, used when a request names no org
  personal_user_id integer unique references users(id) on delete cascade
);

create table memberships (
  user_id integer not null references users(id) on delete cascade,
  org_id integer not null references orgs(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  primary key (user_id, org_id)
);

-- a personal org for every user who exists now
insert into orgs (name, personal_user_id) select 'Personal', id from users;
insert into memberships (user_id, org_id, role) select personal_user_id, id, 'owner' from orgs;

-- and for every user who signs up later
create function add_personal_org() returns trigger language plpgsql as $$
declare
  org integer;
begin
  insert into orgs (name, personal_user_id) values ('Personal', new.id) returning id into org;
  insert into memberships (user_id, org_id, role) values (new.id, org, 'owner');
  return null;
end $$;
create trigger users_personal_org after insert on users for each row execute function add_personal_org();

-- each note moves into its author's personal org
alter table notes add column org_id integer references orgs(id) on delete cascade;
update notes set org_id = orgs.id from orgs where orgs.personal_user_id = notes.user_id;
alter table notes alter column org_id set not null;

-- copies still on the old code (T37) insert notes without org_id: put those in the author's personal org
create function notes_default_org() returns trigger language plpgsql as $$
begin
  if new.org_id is null then
    select id into new.org_id from orgs where personal_user_id = new.user_id;
  end if;
  return new;
end $$;
create trigger notes_default_org before insert on notes for each row execute function notes_default_org();
drop index notes_live_idx;
create index notes_org_live_idx on notes (org_id, created_at, id) where deleted_at is null;
`,
  },
  {
    id: "demo-orgs",
    lesson: 46,
    sql: `-- demo data: two shared orgs, on top of the personal ones
insert into orgs (name) values ('Acme'), ('Globex');
insert into memberships (user_id, org_id, role)
select u.id, o.id, m.role
from (values
  ('acme_admin@example.com', 'Acme', 'owner'),
  ('demo@example.com', 'Globex', 'owner'),
  ('rafi@example.com', 'Globex', 'member')
) as m (email, org, role)
join users u on u.email = m.email
join orgs o on o.name = m.org;
-- acme_admin's notes move to Acme, demo's to Globex
update notes set org_id = m.org_id
from memberships m join orgs o on o.id = m.org_id and o.personal_user_id is null
where m.user_id = notes.user_id and m.role = 'owner';
`,
  },
  {
    id: "020_notes_rls",
    lesson: 46,
    sql: `-- a role that sees only the org named in app.org_id
alter table notes enable row level security;
create policy notes_in_org on notes
  using (org_id = nullif(current_setting('app.org_id', true), '')::integer);
do $$ begin
  if not exists (select from pg_roles where rolname = 'notes_reader') then
    create role notes_reader nologin;
  end if;
end $$;
grant select on notes to notes_reader;
`,
  },
  {
    id: "021_outbox",
    lesson: 47,
    sql: `create table outbox (
  id bigserial primary key,
  topic text not null,
  -- json, not jsonb, keeps the text as written, so the event's fields stay in order
  payload json not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

-- the relay only looks for rows that haven't been sent
create index outbox_unsent_idx on outbox (id) where sent_at is null;
`,
  },
];
