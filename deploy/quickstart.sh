#!/usr/bin/env bash
# Self-host Skewstone on one server with Docker: builder, nginx and Caddy (automatic HTTPS). No Node on the host and
# no Cloudflare needed. Guide: docs-site/guide/vps.md
# Usage, from the repo: sudo ./deploy/quickstart.sh --site example.org --builder builder.example.org --email you@example.org
#   [--dir /srv/skewstone]  install folder (data, media, site, backups, .env)
#   [--tls internal]        Caddy signs the certificates (a private name, such as .test)
#   [--no-up]               prepare the folder and .env only
#   [--build]               build the image from this checkout instead of pulling GHCR
# When .env already exists, --site, --builder and --email can be omitted. They are read from that file.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR=/srv/skewstone SITE="" BUILDER="" EMAIL="" UP=1 TLS="" BUILD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2 ;;
    --site) SITE="$2"; shift 2 ;;
    --builder) BUILDER="$2"; shift 2 ;;
    --email) EMAIL="$2"; shift 2 ;;
    --build) BUILD=1; shift ;;
    --tls)
      if [ "${2:-}" != internal ]; then
        echo "Unknown --tls value: ${2:-<missing>} (the only value is internal)" >&2
        exit 2
      fi
      TLS=internal
      shift 2
      ;;
    --no-up) UP=0; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

# First KEY=value in the file. Values this script writes have no spaces.
env_value() {
  [ -f "$2" ] || return 0
  sed -n "s/^$1=//p" "$2" | head -n 1
}

ENV="$DIR/.env"
if [ -z "$SITE" ]; then SITE=$(env_value PUBLIC_HOST "$ENV"); fi
if [ -z "$BUILDER" ]; then BUILDER=$(env_value BUILDER_HOST "$ENV"); fi
if [ -z "$EMAIL" ]; then EMAIL=$(env_value SEED_ADMIN_EMAIL "$ENV"); fi
if [ -z "$SITE" ] || [ -z "$BUILDER" ] || [ -z "$EMAIL" ]; then
  echo "Usage: sudo $0 --site example.org --builder builder.example.org --email you@example.org [--dir /srv/skewstone] [--tls internal] [--build]" >&2
  exit 2
fi
command -v docker >/dev/null || { echo "Install Docker first: https://docs.docker.com/engine/install/" >&2; exit 1; }

mkdir -p "$DIR"/data/sites "$DIR"/data/edge "$DIR"/media/originals "$DIR"/media/renditions "$DIR"/site/releases/.bootstrap "$DIR"/backups
# nginx mounts the site folder read-only, so the empty first release must exist before it starts.
# nginx also mounts data/sites and data/edge. If those directories are missing, Docker creates them as root
# and the builder (uid 1000) cannot write the first site or the public-site include.
for f in redirects.map redirect-status.map cache-tags.map csp.map; do touch "$DIR/site/releases/.bootstrap/$f"; done
[ -e "$DIR/site/current" ] || ln -s releases/.bootstrap "$DIR/site/current"
# The builder runs as uid 1000 (node).
chown -R 1000:1000 "$DIR"/data "$DIR"/media "$DIR"/site "$DIR"/backups
chmod 700 "$DIR"/backups

# One line, replaced in place when the key is already there.
upsert_env() {
  key="$1"
  value="$2"
  file="$3"
  if grep -q "^${key}=" "$file"; then
    tmp=$(mktemp)
    awk -v k="$key" -v v="$value" 'BEGIN { FS = OFS = "=" } $1 == k { $0 = k "=" v } { print }' "$file" > "$tmp"
    cat "$tmp" > "$file"
    rm -f "$tmp"
  else
    printf '%s=%s\n' "$key" "$value" >> "$file"
  fi
}

if [ ! -f "$ENV" ]; then
  umask 077
  CADDY_LINE=""
  if [ "$TLS" = internal ]; then CADDY_LINE="CADDY_GLOBAL_OPTIONS=local_certs"; fi
  cat > "$ENV" <<CONF
# Written by deploy/quickstart.sh. Back up SITEBUILDER_SECRET_KEY somewhere other than this server.
SITEBUILDER_SECRET_KEY=$(head -c 32 /dev/urandom | base64)
SITEBUILDER_ORIGIN=https://$BUILDER
PUBLIC_HOST=$SITE
BUILDER_HOST=$BUILDER
SITEBUILDER_DATA_DIR=$DIR/data
SITEBUILDER_MEDIA_HOST_DIR=$DIR/media
SITEBUILDER_SITE_DIR=$DIR/site
SITEBUILDER_BACKUP_HOST_DIR=$DIR/backups
SITEBUILDER_ENV_FILE=$ENV
# Caddy owns ports 80 and 443; nginx listens on loopback only.
SITEBUILDER_HTTP_PORT=127.0.0.1:8080
SITEBUILDER_REAL_IP_CONF=./proxy-real-ip.conf
SEED_ADMIN_EMAIL=$EMAIL
$CADDY_LINE
# Agent gateway (MCP). On by default; set SITEBUILDER_AGENT_GATEWAY=0 to turn it off. Recreate the builder after changing it.
# SITEBUILDER_AGENT_GATEWAY=0
# Optional: Cloudflare Access in front of the builder (recommended if you use Cloudflare).
# SITEBUILDER_ACCESS_TEAM_DOMAIN=
# SITEBUILDER_ACCESS_AUD=
CONF
  echo "Wrote $ENV"
else
  echo "Keeping the existing $ENV"
  if [ "$TLS" = internal ]; then upsert_env CADDY_GLOBAL_OPTIONS local_certs "$ENV"; fi
fi
[ "$UP" = 1 ] || exit 0

# Image tags match package.json (0.4.0), not the git tag (v0.4.0).
if [ -z "${SITEBUILDER_IMAGE:-}" ]; then
  VERSION=$(sed -n 's/^  "version": "\([^"]*\)".*/\1/p' "$ROOT/package.json" | head -n 1)
  if [ "$BUILD" = 1 ]; then
    export SITEBUILDER_IMAGE=sitebuilder:local
  else
    export SITEBUILDER_IMAGE="ghcr.io/unkn0wn1/skewstone:${VERSION}"
  fi
fi

COMPOSE=(docker compose --env-file "$ENV" -f "$ROOT/deploy/docker-compose.yml" --profile https)
if [ "$BUILD" = 0 ] && ! "${COMPOSE[@]}" pull builder; then
  # A checkout of main can be ahead of the last published image, or the package may not be public yet.
  echo "Could not pull $SITEBUILDER_IMAGE. Building it from this checkout instead (needs about 3 GB of memory or swap)." >&2
  BUILD=1
  export SITEBUILDER_IMAGE=sitebuilder:local
fi
if [ "$BUILD" = 1 ]; then
  # The image has no .git directory. The commit is what makes an upgrade re-render when package.json did not change.
  if COMMIT=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null); then
    export SITEBUILDER_BUILD_COMMIT="$COMMIT"
  fi
  COMPOSE+=(-f "$ROOT/deploy/docker-compose.build.yml")
  "${COMPOSE[@]}" up -d --build
else
  "${COMPOSE[@]}" pull
  "${COMPOSE[@]}" up -d
fi
echo "Waiting for the builder..."
for _ in $(seq 1 90); do
  "${COMPOSE[@]}" exec -T builder node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null && break
  sleep 2
done
# First admin and the first site, under sites/<id>/. Prints a one-off password the first time.
"${COMPOSE[@]}" exec -T builder node --import tsx scripts/seed.ts
# The site and its public include are written after the process started, so start again to serve them.
"${COMPOSE[@]}" restart builder
echo "Waiting for the builder..."
for _ in $(seq 1 90); do
  "${COMPOSE[@]}" exec -T builder node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null && break
  sleep 2
done
echo
echo "Done. Sign in at https://$BUILDER and turn on two-factor sign-in on Your account."
echo "Your public site will be at https://$SITE after the first publish."
if grep -q '^CADDY_GLOBAL_OPTIONS=local_certs$' "$ENV"; then
  echo "Caddy signed the certificates. The browser warns until you trust the root in the Caddy volume."
fi
