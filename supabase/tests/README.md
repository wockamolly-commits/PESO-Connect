# SQL tests (local database only)

SQL tests run against a local Supabase Postgres that mirrors the production
`public` schema. Never run them against production.

`supabase/migrations` is not a complete history (the first migration assumes
`public.users` already exists), so the local stack is NOT built from it. Instead
the production schema (no data) is dumped read-only and loaded into the stack.

## One-time setup

Supabase CLI: these steps were run with **3.5.0** (`npx supabase --version`).
`supabase/config.toml` names the local mail server section `[local_smtp]`; a CLI
that still expects the older `[inbucket]` section name refuses to parse the
file, so use 3.5.0 or newer.

Docker Desktop must be running. Pick a dump path outside the repo
(for example `$TMPDIR/prod_schema.sql`); never commit the dump.

1. Dump the production schema only (read-only, no data):

   ```bash
   npx supabase db dump --linked --schema public -f "<dump-path>/prod_schema.sql"
   ```

2. Start the local stack. `supabase start` applies everything in
   `supabase/migrations`, which fails on the incomplete history. Move that folder
   aside for the first start, then put it back:

   ```bash
   mv supabase/migrations ../migrations_aside
   npx supabase start
   mv ../migrations_aside supabase/migrations
   ```

   The command prints the local DB URL
   (`postgresql://postgres:postgres@127.0.0.1:54322/postgres`). The DB container
   is `supabase_db_PESO-Connect`.

3. Load the dump into a clean `public` schema. `psql` is not installed on the
   host, so run it inside the DB container:

   ```bash
   P="docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres"
   echo 'drop schema public cascade; create schema public; grant usage on schema public to postgres, anon, authenticated, service_role; grant all on schema public to postgres, service_role;' | $P -v ON_ERROR_STOP=1
   $P -v ON_ERROR_STOP=1 < "<dump-path>/prod_schema.sql"
   ```

4. Verify (expects `3`):

   ```bash
   echo "select count(*) from pg_trigger where tgrelid='public.jobseeker_profiles'::regclass and not tgisinternal" | $P -At
   ```

5. Apply the school migrations (`202612090002` to `202612090009`), one file at a
   time, in the order given in `supabase/migrations/README.md`:

   ```bash
   $P -v ON_ERROR_STOP=1 < supabase/migrations/<file>.sql
   ```

## Running tests

Run each `*.sql` test with `psql -v ON_ERROR_STOP=1 -f`; each file wraps itself
in `BEGIN; ... ROLLBACK;` and fails via `RAISE EXCEPTION`. With the container
form (the file is piped in on stdin):

```bash
docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/<file>.sql
```

`legacy_map.test.sql` reads migration 0008 from inside the container; copy it in
first (in Git Bash set `MSYS_NO_PATHCONV=1` so the container path is not rewritten):

```bash
MSYS_NO_PATHCONV=1 docker cp supabase/migrations/202612090008_map_legacy_schools.sql supabase_db_PESO-Connect:/tmp/map_legacy_schools.sql
```

The tests create their own fixtures and roll back, so they pass on an empty
directory and on one that holds the seeded schools, and leave nothing behind.

## Stopping the stack

```bash
npx supabase stop
```

To start again later, `npx supabase start` fails on the migrations folder in the
same way; repeat step 2 (the loaded database persists in the Docker volume, so
steps 1 and 3 are only needed to refresh the schema).

## Signup trigger in fixtures

Migration `202612100004` creates `on_auth_user_created` on `auth.users`, which inserts the
`public.users` row for every new auth user. Test files that insert their own
`public.users` fixtures drop that trigger at the start of their transaction (it comes
back on ROLLBACK). New tests can either do the same or rely on the trigger (pass
`raw_user_meta_data` with the role, as `signup_role.test.sql` does).
