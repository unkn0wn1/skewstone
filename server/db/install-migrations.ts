// The install-level database (install.db, ADR 0021). Small, separate from any site file, and created by phase 1 of
// multisite. Its migrations live in code rather than as Nitro server assets so the CLI, the tests and the server all
// load the same list without a second asset directory. Same runner and rules as the site file: additive, re-runnable.
import type { MigrationFile } from './migrate'

export const INSTALL_MIGRATIONS: MigrationFile[] = [
  {
    name: '0000_install.sql',
    sql: `
CREATE TABLE identities (
  id text PRIMARY KEY NOT NULL,
  email text NOT NULL,
  name text NOT NULL,
  password_hash text,
  status text NOT NULL CHECK (status IN ('invited', 'active', 'deactivated')),
  platform_operator integer NOT NULL DEFAULT 0,
  created_at text NOT NULL,
  last_login_at text
);
--> statement-breakpoint
CREATE UNIQUE INDEX identities_email ON identities (email);
--> statement-breakpoint
CREATE TABLE sites (
  id text PRIMARY KEY NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  status text NOT NULL CHECK (status IN ('provisioning', 'active', 'archived', 'deleted')),
  storage_ref text NOT NULL CHECK (storage_ref IN ('legacy', 'v2')),
  template_id text,
  created_at text NOT NULL,
  deleted_at text,
  last_published_at text,
  primary_host text
);
--> statement-breakpoint
CREATE UNIQUE INDEX sites_slug ON sites (slug);
--> statement-breakpoint
CREATE TABLE memberships (
  identity_id text NOT NULL REFERENCES identities(id),
  site_id text NOT NULL REFERENCES sites(id),
  role text NOT NULL CHECK (role IN ('publisher', 'editor', 'admin')),
  status text NOT NULL CHECK (status IN ('invited', 'active', 'removed')),
  invited_by text,
  created_at text NOT NULL,
  PRIMARY KEY (identity_id, site_id)
);
--> statement-breakpoint
CREATE INDEX memberships_site ON memberships (site_id);
--> statement-breakpoint
CREATE TABLE sessions (
  id text PRIMARY KEY NOT NULL,
  identity_id text NOT NULL REFERENCES identities(id),
  created_at text NOT NULL,
  last_seen_at text NOT NULL,
  expires_at text NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_identity ON sessions (identity_id);
--> statement-breakpoint
CREATE TABLE auth_tokens (
  id text PRIMARY KEY NOT NULL,
  identity_id text NOT NULL REFERENCES identities(id),
  site_id text REFERENCES sites(id),
  purpose text NOT NULL CHECK (purpose IN ('invite', 'reset')),
  created_at text NOT NULL,
  expires_at text NOT NULL,
  used_at text
);
--> statement-breakpoint
CREATE TABLE domains (
  id text PRIMARY KEY NOT NULL,
  site_id text NOT NULL REFERENCES sites(id),
  hostname text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('builtin', 'custom')),
  role text NOT NULL CHECK (role IN ('primary', 'redirect')),
  status text NOT NULL CHECK (status IN ('pending', 'verifying', 'active', 'failed', 'removed')),
  verification text,
  cert_status text,
  edge_ref text,
  created_at text NOT NULL,
  verified_at text
);
--> statement-breakpoint
CREATE UNIQUE INDEX domains_active_hostname ON domains (hostname) WHERE status = 'active';
--> statement-breakpoint
CREATE INDEX domains_site ON domains (site_id);
--> statement-breakpoint
CREATE TABLE slug_tombstones (
  slug text PRIMARY KEY NOT NULL,
  released_at text NOT NULL
);
--> statement-breakpoint
CREATE TABLE trusted_keys (
  id text PRIMARY KEY NOT NULL,
  publisher text NOT NULL,
  public_key text NOT NULL,
  official integer NOT NULL DEFAULT 0,
  created_at text NOT NULL
);
--> statement-breakpoint
CREATE TABLE install_settings (
  key text PRIMARY KEY NOT NULL,
  value text NOT NULL,
  updated_at text NOT NULL
);
--> statement-breakpoint
CREATE TABLE audit_events (
  id integer PRIMARY KEY AUTOINCREMENT,
  at text NOT NULL,
  actor_identity_id text,
  site_id text,
  action text NOT NULL,
  detail text NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
CREATE TABLE schema_versions (
  site_id text PRIMARY KEY NOT NULL REFERENCES sites(id),
  schema_version text NOT NULL,
  migrated_at text NOT NULL,
  last_error text
);
`,
  },
  {
    // Install-wide backups (ADR 0028): one row per run, ok, failed or skipped, with the reason.
    name: '0001_backup_runs.sql',
    sql: `
CREATE TABLE backup_runs (
  id text PRIMARY KEY NOT NULL,
  started_at text NOT NULL,
  finished_at text,
  state text NOT NULL CHECK (state IN ('running', 'ok', 'failed', 'skipped')),
  reason text,
  path text,
  bytes integer,
  files integer,
  encrypted integer NOT NULL DEFAULT 0,
  trigger text NOT NULL
);
--> statement-breakpoint
CREATE INDEX backup_runs_started ON backup_runs (started_at);
`,
  },
  {
    // Optional TOTP two-factor sign-in. The site file does not keep a copy.
    name: '0002_totp.sql',
    sql: `
ALTER TABLE identities ADD totp text;
`,
  },
  {
    // Agent tokens belong to a person (ADR 0031). site_ids is a JSON array of site ids, or NULL for every site the
    // person can open. A site file keeps a stub row per token for its foreign keys.
    name: '0003_agent_tokens.sql',
    sql: `
CREATE TABLE agent_tokens (
  id text PRIMARY KEY NOT NULL,
  identity_id text NOT NULL REFERENCES identities(id),
  name text NOT NULL,
  secret_hash text NOT NULL,
  prefix text NOT NULL,
  access text NOT NULL CHECK (access IN ('read', 'draft')),
  rules text NOT NULL DEFAULT '[]',
  limits text,
  ip_allow text,
  site_ids text,
  status text NOT NULL CHECK (status IN ('active', 'paused', 'revoked')),
  paused_reason text,
  expires_at text,
  created_at text NOT NULL,
  created_by text NOT NULL,
  created_site_id text NOT NULL,
  last_used_at text,
  last_used_ip text,
  revoked_at text
);
--> statement-breakpoint
CREATE UNIQUE INDEX agent_tokens_secret_hash ON agent_tokens (secret_hash);
--> statement-breakpoint
CREATE INDEX agent_tokens_identity ON agent_tokens (identity_id);
`,
  },
  {
    // ADR 0036. A null expiry was the old "blank means never", not a choice. Set those to 90 days from this
    // run (TOKEN_DEFAULT_EXPIRY_DAYS). Applied once: a null written later is the deliberate "does not expire".
    // The WHERE leaves a row that already has an expiry.
    name: '0004_agent_token_expiry.sql',
    sql: `
UPDATE agent_tokens
SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+90 days')
WHERE expires_at IS NULL;
`,
  },
  {
    // Preview links on the preview host: which site a link secret belongs to, by the SHA-256 the site file stores.
    // Written when a link is made; existing links are copied in on the first preview-host request or link creation (backfillPreviewLinkSites).
    name: '0005_preview_link_sites.sql',
    sql: `
CREATE TABLE preview_link_sites (
  secret_hash text PRIMARY KEY NOT NULL,
  site_id text NOT NULL REFERENCES sites(id),
  link_id text NOT NULL
);
--> statement-breakpoint
CREATE INDEX preview_link_sites_site ON preview_link_sites (site_id);
`,
  },
  {
    // The role value editor became designer (18 Dec 2026). Rebuild the check so a later insert cannot put editor back.
    // Running the statements again is safe: editor rows are already designer, and the new table accepts that.
    name: '0006_role_designer.sql',
    sql: `
CREATE TABLE memberships_role_designer (
  identity_id text NOT NULL REFERENCES identities(id),
  site_id text NOT NULL REFERENCES sites(id),
  role text NOT NULL CHECK (role IN ('publisher', 'designer', 'admin')),
  status text NOT NULL CHECK (status IN ('invited', 'active', 'removed')),
  invited_by text,
  created_at text NOT NULL,
  PRIMARY KEY (identity_id, site_id)
);
--> statement-breakpoint
INSERT INTO memberships_role_designer (identity_id, site_id, role, status, invited_by, created_at)
SELECT identity_id, site_id, CASE role WHEN 'editor' THEN 'designer' ELSE role END, status, invited_by, created_at
FROM memberships;
--> statement-breakpoint
DROP TABLE memberships;
--> statement-breakpoint
ALTER TABLE memberships_role_designer RENAME TO memberships;
--> statement-breakpoint
CREATE INDEX memberships_site ON memberships (site_id);
`,
  },
  {
    // The last site this browser session opened. Null until they open /s/<slug>, /api/v1/s/<slug> or /agent/s/<slug>.
    // A deleted site clears it. Short addresses use it; a token never does.
    name: '0007_session_last_site.sql',
    sql: `
ALTER TABLE sessions ADD last_site_id text REFERENCES sites(id) ON DELETE SET NULL;
`,
  },
  {
    // App connections (OAuth). The connection is an agent_tokens row. Codes and tokens are separate hashes.
    name: '0008_oauth_connectors.sql',
    sql: `
ALTER TABLE agent_tokens ADD kind text NOT NULL DEFAULT 'bearer' CHECK (kind IN ('bearer', 'oauth'));
--> statement-breakpoint
ALTER TABLE agent_tokens ADD client_id text;
--> statement-breakpoint
ALTER TABLE agent_tokens ADD client_name text;
--> statement-breakpoint
ALTER TABLE agent_tokens ADD redirect_host text;
--> statement-breakpoint
CREATE TABLE oauth_clients (
  client_id text PRIMARY KEY NOT NULL,
  client_name text,
  redirect_uris text NOT NULL,
  created_at text NOT NULL,
  created_ip text
);
--> statement-breakpoint
CREATE TABLE oauth_transactions (
  id text PRIMARY KEY NOT NULL,
  client_id text NOT NULL,
  client_name text,
  redirect_uri text NOT NULL,
  redirect_host text NOT NULL,
  code_challenge text NOT NULL,
  state text,
  resource text NOT NULL,
  site_id text NOT NULL,
  scope text,
  created_at text NOT NULL,
  expires_at text NOT NULL
);
--> statement-breakpoint
CREATE TABLE oauth_credentials (
  id text PRIMARY KEY NOT NULL,
  token_id text REFERENCES agent_tokens(id),
  client_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('code', 'access', 'refresh')),
  secret_hash text NOT NULL,
  family_id text NOT NULL,
  replaced_by text,
  expires_at text NOT NULL,
  resource text NOT NULL,
  code_challenge text,
  redirect_uri text,
  exchanged_at text,
  rejected_at text,
  created_at text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX oauth_credentials_hash ON oauth_credentials (secret_hash);
--> statement-breakpoint
CREATE TABLE oauth_cimd_cache (
  url text PRIMARY KEY NOT NULL,
  document text NOT NULL,
  expires_at text NOT NULL
);
`,
  },
  {
    // Site disable records who removed the membership and when (ADR 0035). Putting it back needs override_site_disable.
    name: '0009_membership_disable.sql',
    sql: `
ALTER TABLE memberships ADD disabled_by text;
--> statement-breakpoint
ALTER TABLE memberships ADD disabled_at text;
`,
  },
  {
    // Install mailer secrets (ADR 0037). Ciphertext is AES-256-GCM with SITEBUILDER_SECRET_KEY.
    // Non-secret mail fields stay in install_settings.
    name: '0010_install_secrets.sql',
    sql: `
CREATE TABLE install_secrets (
  name text PRIMARY KEY NOT NULL,
  ciphertext text NOT NULL
);
`,
  },
  {
    // Company sign-in (OpenID Connect). Provider rows and the client secret name live here.
    // identity_links and oidc_transactions are created now so PR 2 does not need another migration.
    name: '0011_oidc.sql',
    sql: `
CREATE TABLE oidc_providers (
  id text PRIMARY KEY NOT NULL,
  display_name text NOT NULL,
  issuer text NOT NULL,
  client_id text NOT NULL,
  scopes text NOT NULL,
  allowed_domains text NOT NULL,
  create_accounts integer NOT NULL DEFAULT 0,
  trust_email integer NOT NULL DEFAULT 0,
  enabled integer NOT NULL DEFAULT 1,
  entra_tenant text,
  require_hd integer NOT NULL DEFAULT 0,
  created_at text NOT NULL,
  updated_at text NOT NULL
);
--> statement-breakpoint
CREATE TABLE identity_links (
  identity_id text NOT NULL REFERENCES identities(id),
  provider_id text NOT NULL REFERENCES oidc_providers(id),
  issuer text NOT NULL,
  subject text NOT NULL,
  email_at_link text NOT NULL,
  linked_at text NOT NULL,
  PRIMARY KEY (identity_id, provider_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX identity_links_issuer_subject ON identity_links (issuer, subject);
--> statement-breakpoint
CREATE TABLE oidc_transactions (
  state text PRIMARY KEY NOT NULL,
  provider_id text NOT NULL REFERENCES oidc_providers(id),
  nonce text NOT NULL,
  pkce_verifier text NOT NULL,
  next_path text,
  invite_token_hash text,
  created_at text NOT NULL,
  expires_at text NOT NULL
);
`,
  },
  {
    // Bind the OIDC callback to the browser that started sign-in. Only the SHA-256 of the cookie is stored.
    name: '0012_oidc_binder.sql',
    sql: `
ALTER TABLE oidc_transactions ADD COLUMN binder_hash text;
`,
  },
  {
    // ADR 0054: publishPerHour is an alert threshold, default 30. Tokens that stored the old default 10
    // would otherwise alert at 10. Demo tokens keep 10: their prefix is sbt_d plus three hex digits of the
    // sandbox id (ADR 0023). A normal token can start sbt_d by chance, so LIKE 'sbt_d%' is too wide. Applied once.
    name: '0013_publish_alert_default.sql',
    sql: `
UPDATE agent_tokens
SET limits = json_set(limits, '$.publishPerHour', 30)
WHERE limits IS NOT NULL
  AND CAST(json_extract(limits, '$.publishPerHour') AS INTEGER) = 10
  AND prefix NOT GLOB 'sbt_d[0-9a-f][0-9a-f][0-9a-f]';
`,
  },
]
