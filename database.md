# Database

This is the starting point for database work. Read it before changing the
schema, migrations, policies, functions, or SQL tests. Update it with the
design decision first, then implement the matching SQL and tests. Executable
migrations live in [supabase/migrations](./supabase/migrations); do not edit an
already-applied migration. SQL regression tests live in
[supabase/tests](./supabase/tests).

## Current schema and rollout status

- [Payment due notifications](./supabase/migrations/20261225161200_payment_due_notifications.sql):
  creates accounting-only in-app reminders for open payment records at 3 and 1
  calendar days before their due date. The refresh RPC is scoped by
  `organization_memberships.cashbook_role = 'accountant'`; it inserts exact
  snapshots for active reminders and removes stale records when a payment is
  paid, changed or deleted. The authenticated user can read only own reminders,
  mark them read and delete them; direct inserts are denied.

- [Identity foundation](./supabase/migrations/20261118163700_identity_foundation.sql):
  Supabase Auth identities, organizations, departments, and both membership
  tables. RLS permits active administrators to read within their organization;
  other active members see assigned departments. Membership changes are not
  available to application users.
- [Manual payments](./supabase/migrations/20261118164700_manual_payments.sql):
  creates `public.payments` with no rows and no API access.
- [Payment access](./supabase/migrations/20261119110000_payment_access.sql):
  adds server-owned revision/actor metadata, department-scoped RLS for the
  payment screen, and the append-only `public.payment_audit` table.
- [Organization payment access](./supabase/migrations/20261119120000_organization_payment_access.sql):
  switches only payments to explicitly assigned organization-wide roles.
  The owner applied the migrations and individual role assignments manually;
  the matching frontend deployment and production flow verification remain.
  The browser test mode was removed; its records are never imported.
- [Payment remaining balance](./supabase/migrations/20261119143000_payment_remaining_balance.sql):
  adds an exact remaining balance and the `partially_paid` status. Existing
  paid records are backfilled to zero remaining; unpaid records are backfilled
  to their full amount.
- [Payment creator labels](./supabase/migrations/20261126100000_payment_creator_labels.sql):
  the migration and operator assignments must be applied before deploying the
  frontend. Hosted activation is not verified.
- [Historical payment creator labels](./supabase/migrations/20261126110000_historical_payment_creator_labels.sql):
  enables a separate operator-assigned historical display label. Migration,
  operator activation and hosted verification are pending.
- Payment method is stored as `check`, `cash`, or `bank`. Historical rows stay
  null because their method cannot be inferred; new rows must specify a method.
- [Manual cashbook](./supabase/migrations/20261124140000_cashbook.sql):
  independent, organization-scoped TL entries with accountant-only writes and
  append-only auditing. Migration and operator activation require hosted
  application before the new frontend is used; not yet verified in production.
- [Cashbook transaction types](./supabase/migrations/20261124160000_cashbook_entry_types.sql):
  restricts transaction types to the owner-approved, alphabetically ordered
  choices. The SQL Editor companion refuses to reclassify any existing records.
- [Additional cashbook transaction types](./supabase/migrations/20261126094000_cashbook_additional_entry_types.sql):
  adds `Araç Giderleri` and `Yevmiyeci Ödemesi` without changing existing rows.
  The owner reports applying the equivalent SQL manually; hosted state and
  migration history have not been independently verified.
- [Cheque register](./supabase/migrations/20261208210000_check_management.sql):
  independent organization-scoped incoming/outgoing cheque records. All active
  members read; the trusted accounting account creates and edits; organization
  admins delete. Migration and operator activation must precede deployment.

## Approved account names and retained history

The owner approved an accessible Settings page where the signed-in account
holder can enter a first and last name and see the account email. Names are
stored in Supabase Auth user metadata as `first_name` and `last_name`; they
are not authorization data and do not change payment creator labels or note
author emails. Settings does not offer a password change or theme preference.

The same account may pass between successive employees. An Auth-table trigger
records name changes and server timestamps in a restricted append-only history;
neither authenticated users nor administrators receive a history-reading
interface or database grant until a separate access decision. History retains
the account ID without cascading on account deletion. It cannot prove which
individual performed an operation or retroactively attribute financial records.
Account handover requires an independently managed password reset and session
revocation. Existing name metadata before activation cannot be reconstructed.
Writes use a narrow database RPC that compares the expected account ID with
the authenticated caller before updating Auth metadata and capturing history
in the same transaction. This prevents a stale form from changing a different
account after an account switch.

Apply `20261211140000_account_name_history.sql` before deploying the Settings
frontend. The save RPC checks the history trigger before changing names; the
UI must show an error rather than claim success if it is unavailable. Test constraints,
atomic history capture, anonymous/authenticated denial, and trigger behavior in
a disposable Supabase database with `supabase/tests/account_name_history.sql`.
Hosted migration, integration, and real-account verification remain pending.

## Approved firm directory (`public.firms`)

The owner approved replacing the UI-only Firmalar prototype with an
organization-scoped, persistent contact directory at `/firms`, with search,
create, edit and permanent admin-only deletion. This does not link, create,
modify or delete payment, cheque, cashbook or note records. No sample companies
are inserted and no financial balances or integrations are added.

Contract: required trimmed `name` (1–200 characters); optional trimmed
`contact_person` (200), `phone` (50), `email` (254, basic email format when
nonempty), `address` (2,000), `tax_office` (200), `tax_number` (50), and `notes`
(2,000). Optional fields are non-null strings defaulting to empty; tax numbers
and telephone numbers are text, retaining leading zeros. There is no assumed
country-specific tax checksum or global uniqueness of company names/numbers.
The browser also validates these fields; PostgreSQL enforces trusted limits
and nonblank names. Records include UUID `id`, `organization_id`, server-owned
`created_by`, `updated_by`, `created_at`, `updated_at` and positive `revision`.
Identity, organization and creation metadata are immutable; updates increment
revision. Updates/deletes match the last-seen revision; conflicts preserve
the open editor. Directory deletion is explicitly permanent with confirmation,
not financial-history deletion, and does not add an audit feature.

All active organization members read. Active admins and the separately assigned
`organization_memberships.firms_role = 'accountant'` insert/update. Only active
admins delete. Payment/check/cashbook roles do not implicitly grant directory
write access. The firms role is assigned only by a database owner, with at most
one active directory accountant per organization. The companion operator
resolves the already-designated confirmed accounting account and its single
active membership, refuses ambiguity or replacement of another accountant,
and creates no users/memberships or business records.

Apply `20261209142000_firm_directory.sql` in version order, then
`supabase/operators/enable_firms.sql` as database owner before deploying.
Record migration history when using SQL Editor, following the manual procedure
below; do not rerun an already-applied migration. Verify target, backups,
account and organization first. Hosted migration/activation remain unverified.
Run `supabase/tests/firms.sql` only in a disposable database to check constraints,
metadata, revisions, member/accountant/admin permissions, cross-organization,
inactive and anonymous denial, and protection against membership-role escalation.
No new environment variables, public signup, external service, or client-side
account configuration are required. The UI requires an explicit company
selection for multiple memberships, fails closed on incomplete/invalid reads,
and clears company/account-scoped state on logout/account change.

## Approved shared notes (`public.notes`)

The owner approved an organization-scoped, column-free card board at `/notes`
in place of the disabled Departments navigation item. This does not remove
department tables or permissions. All active organization members can read
notes in their organization and create their own; only the original author,
while still an active member, can update or permanently delete a note.
Organization admins have no implicit permission to change another author's
note. Notes are not financial records; deletion is explicitly permanent,
confirmed in the UI, and does not create an audit-history feature.

Each note has a required trimmed title (1–200 characters), required trimmed
description (1–10,000 characters), organization, server-assigned author,
author email, creation/update timestamps, and positive revision. The owner
explicitly approved displaying the creator's email instead of an unavailable
account name. The email is a server-stamped snapshot from `auth.users` at
creation, not browser input or a public user directory. It is visible only to
authorized readers of that note. Identity, organization, author email and
creation time are immutable; updates increment revision and stamp update time.
Revision-checked updates/deletes report conflicts and preserve open form input.
Client caches clear on logout/account change, and incomplete or invalid reads
must not display partial lists. Organizations are selected explicitly when
multiple memberships exist; notes do not combine companies.

Apply `20261209140000_shared_notes.sql` through the reviewed migration process
before deploying the frontend. No seed data, additional roles, environment
variables, external service, or author-name operator assignment is needed.
Verify member read/create, owner-only update/delete (including denial for
admins), immutable metadata, cross-organization and inactive-member denial,
anonymous denial, and stale-revision handling using `supabase/tests/notes.sql`
in a disposable database. Never run regression fixtures in production.
Hosted migration and real-account verification remain pending.

## Approved manual cashbook (`public.cashbook_entries`)

The cashbook is independent of payments. Each record belongs to one organization
and contains a finite `entry_on` date, nonblank `description` (up to 2,000
characters), one approved `entry_type` and exact
TL `incoming` / `outgoing` decimal values. Exactly one direction must be positive;
the other must be zero. Both must be below `1000000000000` with at most two
fractional digits. Unconstrained `numeric` plus checks rejects excess precision
instead of rounding it. API reads cast money to text; the UI uses `bigint`.
Transaction types (Turkish alphabetical order) are `Araç Giderleri`, `Avans`,
`Diğer`, `Fazla Mesai`, `Gelen Para`, `Kasa (Devir)`, `Maaş Ödemesi`,
`Mutfak Masrafı`, `Yemek`, `Yevmiyeci Ödemesi`, and `Yol Ücreti`. Both the
app and PostgreSQL enforce this closed set. Before
applying the type constraint, review existing rows; the migration fails safely
and lists any unrecognized values instead of changing financial records.
The selected month's balance is incoming minus outgoing, with no carry-forward.
The existing November 2026–December 2027 month bar is preserved.

All active organization members can read their organization's cashbook.
Only active memberships with `cashbook_role = 'accountant'` can insert, update,
or delete; organization admins and payment managers have no implicit write
permission. At most one accountant is assigned per organization. Membership
roles cannot be changed through the browser. The owner-approved account is
resolved by the operator SQL from an existing Auth user, not by comparing a
browser-provided email. Activation fails if the account is missing, unconfirmed,
or does not have exactly one active organization membership; it never creates
an account, organization, or membership.

`id`, organization, revision, timestamps and actors are server-owned.
Updates/deletes filter by the last-seen revision; conflicts preserve the open
form and reload the data. Every mutation writes full old/new row snapshots to
append-only `cashbook_audit`. Only active organization admins can read the audit;
API roles cannot alter it. No sample transactions are inserted.

Deployment: apply `20261124140000_cashbook.sql` after all existing migrations,
then run [enable_cashbook.sql](./supabase/operators/enable_cashbook.sql) as the
database owner. The operator script only replaces cashbook-role assignments in
the resolved organization; payment and administrator roles remain unchanged.
For an already-installed cashbook, run
[cashbook_entry_types.sql](./supabase/operators/cashbook_entry_types.sql) in
SQL Editor before deploying the matching frontend. It replaces the initial
free-text check with the approved choices and records migration `20261124160000`.
It first lists any existing unapproved types and aborts without changing rows;
review those records rather than silently reclassifying them.
Then apply `20261126094000_cashbook_additional_entry_types.sql` through the
normal migration process before deploying the matching frontend. This migration
can also be applied when the equivalent constraint was installed manually; it
does not modify records. Verify the target and migration history first. Do not
rerun the older type operator after applying the additional types: it only knows
the previous list and may reject existing new-type records or remove the new
choices when none exist.
For SQL Editor deployment, wrap both files in one transaction and record version
`20261124140000` in `supabase_migrations.schema_migrations`, following the manual
deployment procedure below. Do not run regression-test fixtures in production.
Deploy the matching frontend afterward. No new environment variables, secret
keys, or external services are required. Hosted application and account flows
must still be verified after deployment.

## Approved cheque register (`public.checks`)

This is a manual, organization-scoped register, separate from payments and the
cashbook. `direction` is `issued` or `received`. Each row has a required
counterparty name and cheque number, optional bank and handover date, positive
exact `numeric` amount below `1000000000000` with at most two fractional digits,
currency `TRY` only, required finite cheque and due dates, a direction-specific
manually selected status, optional actual completion date, and optional notes
(up to 2,000 characters). Check numbers are not assumed globally unique.
Amounts are read as text and handled as integer minor units; cheque amounts are
always in Turkish lira, with no currency conversion.

Issued statuses are `preparing`, `issued`, `paid`, `returned`, and `cancelled`.
Received statuses are `portfolio`, `deposited`, `collected`, `endorsed`,
`dishonored`, and `returned`. Paid/collected rows require an actual
`completed_on` date; other statuses require it to be null. Statuses are
manually editable, with no automatic transition, payment, collection, or
cashbook side effect. A handover date is informational and does not imply a
status.

Every active organization member can read its checks. The single active
membership assigned `checks_role = 'accountant'` can insert and update; only
active organization admins can delete. Admins who are not the assigned
accountant remain read-only except for deletion. The checks role is independent
of payment and cashbook permissions, cannot be changed through the browser, and
is assigned to the confirmed accounting account by trusted operator SQL. A
partial unique index allows at most one checks accountant per organization.
Anonymous users and the service role have no table access.

Identity and organization are immutable. Revisions and actor/time metadata are
server-stamped; edits and admin deletes use the last-seen revision and report
conflicts. `public.checks_audit` records append-only full old/new row snapshots
for inserts, updates, and deletes. Only active organization admins can read
audit rows; API roles cannot modify them. There are no sample records, links to
payments/firms, or external financial side effects.

Deployment: apply `20261208210000_check_management.sql` after existing
migrations, then apply
`20261208211000_checks_try_only.sql`. The latter adds a database constraint and
stops without changing data if non-TRY cheque rows already exist; review those
rows rather than converting or relabeling amounts automatically. Then run
[enable_checks.sql](./supabase/operators/enable_checks.sql) as database owner.
The operator resolves the existing confirmed accounting Auth account and its
single active organization membership, fails on missing or ambiguous
identity/membership, and assigns only the checks role; it creates no account,
membership, or financial data. Verify the actual organization and role
assignment before deploying the matching frontend. Test member read-only,
accountant create/edit, admin delete, cross-organization denial, and audit
immutability in a disposable database before production use.

## Manual payments (`public.payments`)

| Columns | Contract |
| --- | --- |
| `id`, `organization_id`, `department_id` | UUID record ID and required organization scope. Historical department IDs remain unchanged; new payments have a null department. If present, the composite foreign key requires the department to belong to the same organization. |
| `detail`, `notes` | Nonblank detail, up to 200 characters; optional notes, up to 2,000 characters. |
| `payment_type` | `tax`, `credit`, `invoice`, `salary`, `insurance`, `rent`, or `other`. |
| `payment_method` | `check`, `cash`, or `bank` for new payments. Existing rows may be null; their historical method is unknown. |
| `amount`, `remaining_amount`, `currency` | Positive `amount` and `remaining_amount` from zero through `amount`, both exact `numeric` values below `1000000000000` with at most two fractional digits; `TRY` by default, with `EUR` and `USD` also supported. A check rejects excess precision without silently rounding it. New unpaid records default the remaining balance to the full amount; paid records default it to zero. |
| `due_on`, `paid_on`, `status` | Optional finite due date; status is `paid`, `unpaid`, or `partially_paid`. A partial balance strictly between zero and the total automatically selects `partially_paid`; zero does not change status. `paid` requires zero remaining and a finite actual payment date; `unpaid` requires no actual payment date; `partially_paid` requires a positive balance below the total and its actual payment date is optional. The due date is independent of status. |
| `created_at`, `created_by` | Set by trigger on insert to the transaction time and `auth.uid()`; never client-supplied or changed later. |
| `revision`, `updated_at`, `updated_by` | Set by trigger: revision starts at 1 and increments on every update. |

### Access contract

| Role | Read | Insert / update | Delete |
| --- | --- | --- | --- |
| Active organization `admin` | All organization payments | Yes | Yes |
| Active member with payment role `manager` | All organization payments | Yes | Yes |
| Active member with payment role `viewer` | All organization payments | No | No |
| Other members, `anon`, `service_role` | No | No | No |

- The nullable `payment_role` is explicitly assigned by a trusted operator.
  A regular membership or department role alone grants no payment access.
  Organization/department membership policies for other features are unchanged.
- `authenticated` may insert only `organization_id` and editable business
  columns; new payments cannot specify a department. It may update only business
  columns. Record ID, organization, historical department and metadata cannot
  be changed by clients. Existing records and audit rows are not rewritten.
- New payment inserts require `payment_method`; legacy rows with a null method
  remain readable and can be assigned a method when edited.
- Authenticated writers may insert and update `remaining_amount`; the database
  enforces its bounds and sets `partially_paid` when a balance is strictly
  between zero and the total. A zero balance does not automatically set
  `paid`; status counts remain based on the manually selected status.
- Clients update/delete with `id = … and revision = <seen revision>`. Zero
  affected rows means the record changed, was deleted, or is not permitted; the
  UI reports a conflict and reloads. Row locks make concurrent edits of the
  same revision succeed at most once.
- `amount` and `remaining_amount` are read as text and written as decimal
  strings. Overview paid/unpaid amounts use the remaining balance; record
  counts use the selected status.
- `public.payment_audit` stores one row per insert/update/delete with the actor,
  time, and full old/new row JSON. A `security definer` trigger writes it;
  API roles have no write privileges. Only active organization admins can read it.
  Deleting a payment removes it from the table, but the audit history keeps it.
- The **İşlem Yapan** column normally identifies the account that created the
  record, not its last editor or necessarily the person who performed the
  real-world payment. `created_by` remains server-stamped and unchanged on
  edits. A null actor or an actor without an assigned label is displayed as
  `Bilinmiyor`, unless the separately documented historical assignment applies.
- `public.payment_creator_labels` maps an organization membership to an
  operator-assigned display label. Payment readers may read only their
  accessible organizations' labels; API roles cannot modify them. The
  application never derives another user's label from email or client input.
  Labels are current account labels rather than historical snapshots.
- On the owner's 2026-11-26 request, payments created through
  `2026-11-26 09:53:14.682 UTC` in the accounting account's organization
  are displayed as `Muhasebe`, including records with another or unknown
  creator. This is an administrative display assignment, not a rewrite or
  verification of the creator. `public.payment_historical_creator_labels`
  records the organization, cutoff, label and assignment time separately;
  it does not change payments, revisions or audit history. Newer payments
  continue to use their server-recorded creator and account label. Only payment
  readers can read the assignment for their organization; API roles cannot
  write it.

Deployment: apply `20261126100000_payment_creator_labels.sql` before the
matching frontend. Then, as database owner, verify the target organization and
the three Auth user IDs and set the labels for their existing memberships using
the SQL Editor, replacing the placeholders below. Do not send credentials or
run test fixtures in production. Review each mapping before execution.

```sql
insert into public.payment_creator_labels (organization_id, user_id, display_name)
values
  ('<organization-uuid>', '<muhasebe-user-uuid>', 'Muhasebe'),
  ('<organization-uuid>', '<erkan-user-uuid>', 'Erkan'),
  ('<organization-uuid>', '<kesim-user-uuid>', 'Kesim')
on conflict (organization_id, user_id) do update set display_name = excluded.display_name;
```

The foreign key rejects missing memberships. Verify the three assignments and
the actual payment flow after deployment; labels are not populated by the
migration and no existing payment history is changed.

For the owner's historical assignment, apply
`20261126110000_historical_payment_creator_labels.sql` and run
[assign_historical_payment_creator.sql](./supabase/operators/assign_historical_payment_creator.sql)
as the database owner before deploying the matching frontend. The operator
script resolves the confirmed accounting account and its single active
organization, assigns its current account label and the fixed historical
cutoff, and stops on ambiguity or an existing conflicting assignment. It
does not rewrite payments. Review the target organization and resulting
assignment before enabling the frontend; do not run test fixtures in production.
The Erkan and Kesim account labels still require the verified assignments above.

Use a database owner only for migrations and disposable SQL tests; no product
workflow should use owner credentials. Automated collections, settlements,
currency conversion, and storage are out of scope.

## Local SQL validation

Use Node.js, a Docker-compatible runtime, and a disposable local Supabase
database. Run the same validation as GitHub Actions from the repository root:

```sh
npx --yes supabase@3.2.0 db start
for test in supabase/tests/*.sql; do
  docker exec -i supabase_db_efe-financial-operations \
    psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 < "$test" || exit 1
done
npx --yes supabase@3.2.0 stop --no-backup
```

Run these commands only on a disposable stack: `stop --no-backup` removes
local data. SQL tests roll back their fixtures and are never run against
hosted databases. Never use reset as a hosted deployment step.

## Automated schema deployment

[GitHub Actions](./.github/workflows/ci.yml) applies and tests the SQL
migrations in a fresh local Supabase database on pull requests and pushes to
`main`. When enabled, successful application and SQL checks on `main` are
followed directly by production migration deployment; there is no staging
project or staging migration step. The production job previews pending
migrations and applies them in version order, using Supabase migration history
to skip versions already applied. It never pushes seed data, custom roles,
Vault secrets, or hosted Auth configuration. This is a direct production
schema change, not production activation of the application.

One-time setup in GitHub **Settings → Environments**:

1. Create or configure the `production` environment and restrict deployments
   to `main`. This job runs automatically after successful CI and local SQL checks;
   required reviewers add a manual approval gate. Enable the workflow only
   after confirming the production target, backups, and recovery procedure.
2. Set `SUPABASE_DB_URL` as a secret in the `production` environment, using
   the Supabase direct connection (if reachable from the runner) or
   **session-mode** pooler URL (port `5432`, not transaction mode). Use a
   percent-encoded password and `sslmode=verify-full` with a trusted server
   certificate. Do not put the database URL in repository variables,
   frontend configuration, or chat.
3. Set the repository Actions variable `ENABLE_DATABASE_DEPLOYMENTS` to
   `true` only when ready to deploy directly to production. Run **Foundation
   checks** from `main` or wait for the next push. A failed local SQL check
   blocks deployment. If production schema/history has drift, investigate
   before retrying; do not auto-repair migration history or reset the database.

## Manual production application (owner-approved path)

The owner chose to apply migrations in the Supabase SQL Editor instead of the
automated workflow. Run the migration files in version order inside one
transaction, and record each version in `supabase_migrations.schema_migrations`
so a later `supabase db push` does not try to reapply them. Never run
`supabase/tests/*.sql` against production. If `ENABLE_DATABASE_DEPLOYMENTS`
is later enabled, first confirm the recorded history matches the files.
The organization-wide migration and the new frontend are incompatible with
the old frontend/schema respectively: coordinate a short maintenance window,
apply the migration and reviewed role assignments, then deploy the frontend.
Verify both before reopening access; do not enter sample financial data in production.

## Supabase production activation (partially applied)

1. This repository has no staging project. The automated schema deployment
   above applies migrations directly to production after local SQL checks;
   enable backups and review the production recovery plan before turning it
   on. The owner applied the migrations manually. Production Auth and
   application payment flows still require separate verification.
2. The hosted `Efehazirgiyim Project` Auth core settings are applied: public
   signup and anonymous sign-ins are disabled, email/password login remains
   enabled, minimum password length is 12, the Site URL is
   `https://app.efehazirgiyim.com`, and the only allowed redirect is
   `https://app.efehazirgiyim.com/auth/callback`. Do not allow localhost or
   arbitrary preview domains on production Auth. Local `config.toml` remains
   for local development and does not configure hosted Auth.
3. Configure production SMTP and paste the contents of
   [invite.html](./supabase/templates/invite.html) and
   [recovery.html](./supabase/templates/recovery.html) into the matching hosted
   Auth email templates. Until then, password recovery and email delivery are
   not verified. The fragment keeps the one-time token out of HTTP request
   URLs; the app consumes it only after the user submits a new password.
4. Three Auth user records have been created directly in the Supabase
   Dashboard. Verify each identity and its organization/payment role
   before granting membership. The user accounts alone grant no database
   membership; do not share passwords.
5. The Vercel Production environment now has the three public `VITE_` values
   from [local development](./README.md#9-local-development). The exact
   production Supabase origin is in the `connect-src` allowlist in
   `vercel.json`. Never put database credentials or secret keys in these
   variables. The Vercel project and app domain have served the application.
6. The owner created the organization, departments, initial administrator, and
   payment role assignments. Users without an active membership and an explicit
   payment role (or admin role) have no payment access. The application cannot
   change memberships.

Historical operator example for an empty target only; do not rerun it on the
existing organization:

```sql
begin;
with new_org as (
  insert into public.organizations (name) values ('EFE Hazır Giyim')
  returning id
), initial_departments as (
  insert into public.departments (organization_id, name)
  select id, d.name from new_org
  cross join (values ('Muhasebe'), ('Finans'), ('Satın Alma'), ('Satış'), ('Yönetim')) d(name)
)
insert into public.organization_memberships (organization_id, user_id, role, active)
select id, '<verified-auth-user-uuid>'::uuid, 'admin', true from new_org;
commit;
```

In-app invitations, audited membership administration, remote payments, and
private document storage are deferred. Do not import browser test records.

## Deferred full-platform proposal

### Financial domain

For the originally requested full platform, use one canonical
`financial_records` table with a `direction` of `payment` or
`collection`, and one `settlements` ledger for actual payments/receipts. This
avoids maintaining two implementations of balances, permissions, and auditing.
Direction-specific forms expose supplier/beneficiary versus customer wording.

Read-only `payments` and `collections` views provide separate query surfaces.
They must use `security_invoker = true` so underlying RLS remains effective.
Mutations go through narrow, authorized RPCs, not writable views.

No separate approval workflow, bank integration, tax accounting, foreign exchange
conversion, or native mobile app is included in the initial scope.

### Full-platform entities (not migrated)

This is the retained full-platform proposal. It is not the final schema for the
narrowed manual-payment MVP. In particular, manual payment state and actual
payment date must be modeled directly for the initial table. Collections,
settlements, and derived financial calculations remain deferred.

Unless stated otherwise, identifiers are UUIDs. Business tables include
`organization_id`, `created_at`, `updated_at`, `created_by`, and `updated_by`
where applicable. Actor fields are assigned by the database, not trusted from
request payloads. Timestamps use `timestamptz`; business dates use `date`.

| Table | Principal columns and purpose |
| --- | --- |
| `organizations` | `id`, `name`, `timezone`, `default_currency`, `archived_at` |
| `profiles` | `user_id` referencing `auth.users`, `display_name`; authentication credentials remain in Auth |
| `organization_memberships` | `id`, `organization_id`, `user_id`, `organization_role_id`, `status`; unique organization/user |
| `departments` | `id`, `organization_id`, `name`, `archived_at`; organization-local unique name |
| `roles` | `id`, `key`, `scope` (`organization` or `department`); system-managed role definitions |
| `permissions` | `id`, unique `key`; explicit capabilities such as `records.read` and `settlements.create` |
| `role_permissions` | `role_id`, `permission_id`; unique pair |
| `department_memberships` | `organization_id`, `department_id`, `organization_membership_id`, `role_id`; unique membership/department |
| `business_contacts` | `id`, `organization_id`, `name`, `contact_type` (`supplier`, `customer`, `both`, `other`), optional contact details, `archived_at` |
| `financial_categories` | `id`, `organization_id`, `name`, `direction`, `archived_at` |
| `currencies` | ISO currency `code`, supported `minor_units`; system-managed reference data |
| `financial_records` | `id`, `organization_id`, `department_id`, `direction`, `contact_id`, `category_id`, `description`, `amount numeric(20,4)`, `currency_code`, optional `invoice_date`, `due_date`, `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `archived_at`, `version` |
| `settlements` | `id`, `organization_id`, `financial_record_id`, `entry_type` (`settlement` or `reversal`), positive `amount numeric(20,4)`, `occurred_on`, `notes`, optional `reverses_settlement_id`, `idempotency_key`, creation actor/time |
| `documents` | `id`, `organization_id`, `department_id`, optional `financial_record_id`, `storage_path`, original filename, declared/detected MIME metadata, `size_bytes`, upload state, upload actor/time, `archived_at` |
| `audit_logs` | `id`, `organization_id`, optional `department_id`, actor, action, entity type/id, changed fields, event time, request correlation identifier |
| `user_invitations` | `id`, `organization_id`, normalized email, requested organization role and department assignments, status, invited Auth user id when available, inviter/time; no invitation tokens |

### Relationships and integrity

- Every department membership requires an active organization membership.
- Composite foreign keys include `organization_id` to prevent cross-organization
  contact, department, category, record, settlement, and document references.
- A linked document must also match its record's department.
- Role scope must match the membership type; category direction must match the
  record direction. These invariants are enforced in the database.
- Financial amount is positive and respects the selected currency's precision.
  Settlement currency is inherited from its parent record and cannot differ.
- Financial records reference a department; users may belong to multiple
  departments. Archived departments accept no new operational records.
- Financial history is not cascade-deleted. Referenced entities are archived;
  settled records are corrected through controlled changes and ledger reversals.
- Financial indexes begin with organization/department where useful, followed
  by due date, direction, contact, and creation time. Ledger and audit indexes
  cover parent/entity identifiers and time. Search indexes follow actual queries.
- Calendar and table queries use the same permission-filtered database queries.

### Balance, dates, and status

```text
settled_amount = SUM(settlement entries) - SUM(reversal entries)
remaining_amount = record.amount - settled_amount
```

Amounts and statuses are calculated in PostgreSQL, not independently maintained
in editable columns.

- Settlement state: unpaid/unreceived, partial, or paid/collected.
- Due state: upcoming, due today, or overdue while a balance remains.
- Lifecycle state: active, cancelled, or archived.
- Partial overdue records display both properties rather than losing one.
- Actual completion date is the date the effective settlement ledger reaches
  the record amount; settlement history retains every individual actual date.
  It is null again if a correction reopens the balance.
- Reversals retain the original entry and reason. Each original entry can be
  fully reversed once; a corrected amount is entered as a new settlement.
- Initial policy: reject overpayments/overcollections. Credits and advances
  require a later explicit model.
- Record currency/direction cannot change after ledger entries exist. Changes
  to amount cannot reduce it below the effective settled total.
- Cancellation requires a zero effective settled amount and a reason.
- Due-state calculations use the organization's date, not the browser timezone.

### Concurrent updates

Settlement RPCs lock the parent record before checking and inserting ledger
entries. This prevents simultaneous requests from exceeding its amount.
Organization-scoped idempotency keys prevent duplicate settlements on retries.
Record edits use a version check and report conflicts rather than overwriting
another employee's changes. Record edits and reversals share the parent-lock
discipline. All related changes and audit entries commit or roll back together.

### Proposed initial access matrix

| Capability | Organization admin | Department manager | Department editor | Department viewer |
| --- | --- | --- | --- | --- |
| Read financial records | All organization departments | Assigned departments | Assigned departments | Assigned departments |
| Create/edit records and add settlements | Yes | Assigned departments | Assigned departments | No |
| Reverse settlements, cancel/archive records | Yes | Assigned departments | No | No |
| Upload documents | All departments | Assigned departments | Assigned departments | No |
| Read documents | All departments | Assigned departments | Assigned departments | Assigned departments |
| Read financial audit history | Organization-wide | Assigned departments | No | No |
| Manage users, departments, and access | Yes | No | No | No |
| Manage organization settings | Yes | No | No | No |

The organization member role alone grants no financial department access.
Initial roles are fixed and seeded; an arbitrary permission/role editor is not
part of phase one. Prevent removing or suspending the last active administrator.
Users cannot change their own roles through profile or membership endpoints.

Proposed contact policy: active users with at least one authorized department
can read the organization-wide business-contact directory. Managers and admins
can maintain it. Contact visibility does **not** grant visibility into related
transactions. This sharing policy requires architectural approval.

### Database enforcement

- Enable RLS on every exposed business table, including memberships, documents,
  configuration, and audit logs. Explicitly grant only required operations.
- Apply organization isolation and current permission checks to both reads and
  writes; write policies include `WITH CHECK`.
- Never authorize using editable user metadata or frontend route guards.
- Restrict membership, role, invitation, and configuration writes to authorized
  administrative operations.
- Revoke direct financial ledger writes. Allow only specific audited RPCs.
- Prefer invoker functions. Where a definer function is necessary, fix its
  `search_path`, qualify objects, restrict execution grants, validate the caller
  and every target identifier, and avoid dynamic SQL.
- Keep authorization helpers in a non-exposed schema and design them to avoid
  recursive membership RLS evaluation.
- Audit triggers record financial and administrative changes. Application users
  cannot insert, rewrite, or delete audit entries. Never log passwords, tokens,
  service credentials, or document bodies.
- Audit logs are application-append-only, not tamper-proof against database
  owners. External immutable retention is a separate future requirement.

### Document storage

- Use a private Supabase Storage bucket, never public invoice URLs.
- Suggested object path:
  `organization-id/department-id/document-id/random-object-name`.
- Storage RLS checks active membership, department permissions, and matching
  document metadata; guessing a path must not grant access.
- Downloads use authenticated access or short-lived signed URLs after an
  authorization check. Signed URLs remain usable until expiry, so keep expiry
  short and never persist them in database records.
- Uploads have explicit pending/ready/failed states. Failed uploads are visible
  as failures; bounded cleanup removes orphaned pending uploads.
- Validate allowed formats and file size on trusted infrastructure, not just
  the file picker. Treat client MIME metadata as untrusted; do not render
  executable attachments inline. Initial scope: PDF, JPEG, and PNG, up to 10 MiB.
- Camera capture is offered where supported, alongside a standard file input.
- Malware scanning is not supplied automatically by Storage. If mandatory,
  choose a scanner before enabling production uploads; otherwise document the
  residual risk and restrict file formats and download behavior.
