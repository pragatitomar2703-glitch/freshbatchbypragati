# Database

The Rewards Club data lives in **Netlify Database**, a managed PostgreSQL database attached to the Netlify project. The rest of the site, including the menu and cart, uses no database.

| File | Purpose |
| --- | --- |
| `netlify/database/migrations/20261201040000_create-rewards-tables.sql` | **Source of truth.** Netlify applies the migrations in this folder automatically. Never edit an applied migration. |
| `database/schema.sql` | The same schema in one commented, re-runnable file, for reading or for a plain PostgreSQL 14+ server |
| `database/seed.sql` | Fictional sample members, stamps and a redemption, for local development and demos only |

## Schema

### Relationships

```
reward_members 1 ──< reward_stamps          (member_id, ON DELETE CASCADE)
reward_members 1 ──< reward_redemptions     (member_id, ON DELETE CASCADE)
reward_redemptions 1 ──< reward_stamps      (redemption_id, nullable: set when a full card is redeemed)
```

Customer and staff logins are stored in **Netlify Identity**, not in these tables. `identity_id` and `staff_identity_id` hold the Identity user ids.

### `reward_members`: one row per Rewards Club customer

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `SERIAL` | primary key |
| `identity_id` | `TEXT` | not null, **unique** (Netlify Identity user id) |
| `email` | `TEXT` | not null (copied from Identity at each update) |
| `full_name` | `TEXT` | not null |
| `phone` | `TEXT` | not null, **unique**: digits with country code, e.g. `919876543210` |
| `member_code` | `TEXT` | not null, **unique**: e.g. `FB-7K3Q9P` |
| `created_at` | `TIMESTAMPTZ` | not null, default `NOW()` |
| `updated_at` | `TIMESTAMPTZ` | not null, default `NOW()` |

### `reward_stamps`: stamp ledger (rows are never deleted by the app)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `SERIAL` | primary key |
| `member_id` | `INTEGER` | not null, → `reward_members.id`, cascade on delete |
| `purchase_amount` | `NUMERIC(10,2)` | not null, `CHECK (purchase_amount >= 0)` |
| `bill_reference` | `TEXT` | optional |
| `note` | `TEXT` | optional, shown to staff only |
| `staff_identity_id` | `TEXT` | not null (who issued it) |
| `staff_email` | `TEXT` | not null |
| `created_at` | `TIMESTAMPTZ` | not null, default `NOW()` |
| `redemption_id` | `INTEGER` | optional, → `reward_redemptions.id` (set when redeemed) |
| `voided_at` | `TIMESTAMPTZ` | optional (set when a stamp is removed) |
| `voided_by_email` | `TEXT` | optional |
| `void_reason` | `TEXT` | optional |

A stamp is **active** while `redemption_id` and `voided_at` are both `NULL`. The card shows active stamps, up to 6. "Lifetime stamps" counts every stamp that wasn't removed.

### `reward_redemptions`: one row per reward handed over

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `SERIAL` | primary key |
| `member_id` | `INTEGER` | not null, → `reward_members.id`, cascade on delete |
| `reward_note` | `TEXT` | optional |
| `staff_identity_id` | `TEXT` | not null |
| `staff_email` | `TEXT` | not null |
| `created_at` | `TIMESTAMPTZ` | not null, default `NOW()` |

### Indexes

| Index | Definition | Why |
| --- | --- | --- |
| `reward_stamps_bill_reference_key` | **unique** on `LOWER(bill_reference)` where `bill_reference IS NOT NULL AND voided_at IS NULL` | a bill earns one stamp; a removed stamp frees its bill reference |
| `reward_stamps_member_idx` | `(member_id, created_at DESC)` | card and history |
| `reward_stamps_created_idx` | `(created_at DESC)` | activity feed, 30-day totals |
| `reward_redemptions_member_idx` | `(member_id, created_at DESC)` | history |
| `reward_members_email_idx` | `(LOWER(email))` | staff search |
| plus the primary keys and the unique constraints on `identity_id`, `phone` and `member_code` | | |

### Functions, triggers and views

There are none. All rules live in the API (`netlify/server/index.mts`) and are enforced in transactions. Adding and redeeming lock the member row with `SELECT … FOR UPDATE`, so parallel requests can't overfill a card. `updated_at` is set by the API, not by a trigger.

The live preview database was checked against the migration on 2 December 2026. It has the same 3 tables, 26 columns and 11 indexes.

## Setup

### On Netlify (production and Deploy Previews): nothing to run

- Netlify Database is already provisioned on this project.
- Migrations run automatically on every deploy. On **production**, pending migrations run before the deploy is published; if one fails, the deploy isn't published. Each **Deploy Preview** gets its own copy of the production data, and migrations run there first.
- The connection (`NETLIFY_DB_URL`) is provided automatically. There's no connection string to configure.

### On a new Netlify project

Connecting the repository to a new project creates a new, empty database on the first deploy and applies the migrations. Existing members are **not** copied (see "Moving data" below).

### Local development

`netlify dev` starts a local Postgres for the API. If the tables are missing (the API logs `relation "reward_members" does not exist`), apply the migrations once:

```bash
netlify db migrations apply     # applies netlify/database/migrations/ to the local database
netlify db status               # shows applied and pending migrations
netlify db reset                # wipes the LOCAL database (tables and data)
```

### Plain PostgreSQL (outside Netlify)

```bash
createdb freshbatch
psql "postgresql://USER:PASSWORD@HOST:5432/freshbatch" -f database/schema.sql
```

`schema.sql` is idempotent (`IF NOT EXISTS`), so it's safe to run more than once. To point the API at that database, set `NETLIFY_DB_URL` to its connection string. The API also needs Netlify Identity, so it's designed to run on Netlify.

## Sample data

`database/seed.sql` adds three fictional members:

| Code | Name | Card |
| --- | --- | --- |
| `FB-SAMPL1` | Asha Sample | 1 reward redeemed, 2 active stamps, 8 lifetime |
| `FB-SAMPL2` | Rohan Sample | 5 active stamps (one from a reward), plus 1 removed stamp |
| `FB-SAMPL3` | Meera Sample | just joined, empty card |

```bash
psql "$DATABASE_URL" -f database/seed.sql
# remove it again:
psql "$DATABASE_URL" -c "DELETE FROM reward_members WHERE identity_id LIKE 'sample-%'"
```

- **Never load it into production.** The script refuses to run if any real member exists.
- It's safe to re-run: it doesn't create duplicates.
- Nobody can sign in as these members (they aren't Identity users). Staff can find them on `/admin` by searching "sample".
- It was tested against both the migration and `schema.sql`, including re-running it, the cleanup and the safety guard.

## Backup and restoration

Netlify Database is managed Postgres, so the standard PostgreSQL tools work with a connection string that has write access. Read-only access is enough for a backup.

```bash
# Back up data and schema
pg_dump "$DATABASE_URL" --no-owner --no-privileges -Fc -f freshbatch-$(date +%F).dump

# Data only (the schema comes from the migrations)
pg_dump "$DATABASE_URL" --data-only --no-owner -t reward_members -t reward_redemptions -t reward_stamps -f freshbatch-data.sql

# Restore into an empty database that already has the schema (migrations applied, or schema.sql run)
pg_restore --data-only --no-owner -d "$TARGET_DATABASE_URL" freshbatch-2026-12-02.dump
# then move each id sequence past the restored ids:
psql "$TARGET_DATABASE_URL" -c "SELECT setval(pg_get_serial_sequence('reward_members','id'), COALESCE(MAX(id),1)) FROM reward_members;
  SELECT setval(pg_get_serial_sequence('reward_redemptions','id'), COALESCE(MAX(id),1)) FROM reward_redemptions;
  SELECT setval(pg_get_serial_sequence('reward_stamps','id'), COALESCE(MAX(id),1)) FROM reward_stamps;"
```

Restore order when loading tables one by one: `reward_members` → `reward_redemptions` → `reward_stamps`. The stamps reference both of the other tables.

To inspect data without changing it: `netlify db connect --query "SELECT COUNT(*) FROM reward_members"`.

### Moving data to a different Netlify project

Data stays with the Netlify project it was created in. Linking GitHub to the **existing** project keeps everything. To move, back up from the old project, deploy the new project once (which creates the tables), restore with `--data-only` as above, and invite staff to the new project's Identity again. Member `identity_id`s refer to the old project's Identity users. Those customers would need new accounts, and their rows would need re-linking, so moving is best avoided.

## Changing the schema

1. Add a **new** migration with a later timestamp, for example `netlify/database/migrations/20270115090000_add-member-birthday.sql`.
2. Update `database/schema.sql` to match, including its `Current as of migration:` line. `npm run check` fails until you do.
3. Push a branch and open a pull request. The Deploy Preview applies the migration to its own database branch. Merge once it's checked.

Never edit, rename or delete a migration that has already been applied; deploys fail if the history doesn't match. Fix mistakes with a new migration.
