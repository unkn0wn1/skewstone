#!/bin/sh
# Substitute the hostnames, watch the current symlink and the live maps, then run nginx
# in the foreground. The empty site/current bootstrap is only for the pre-move paths
# (public-site.default.conf). After the move, edge/public-site.conf names the v2 release.
set -eu
TEMPLATE=/etc/nginx/templates/default.conf.template
OUT=/etc/nginx/conf.d/default.conf
SITE=/var/lib/sitebuilder/site
CURRENT="$SITE/current"
# Same path write_public_site uses. Present after the v2 move; absent on a pre-move install.
PUBLIC_SITE_SRC=/etc/nginx/sites-edge/public-site.conf

# Bootstrap only when the pre-move include will be served. The site volume is read-only
# in Compose, and after the move nothing reads site/current.
if [ ! -e "$CURRENT" ] && [ ! -f "$PUBLIC_SITE_SRC" ]; then
  if ! mkdir -p "$SITE/releases/.bootstrap" 2>/dev/null; then
    echo "site/current is missing and the site volume is not writable." >&2
    echo "The installer should create an empty bootstrap release (see prepareInstallDir)." >&2
    exit 1
  fi
  for f in redirects.map redirect-status.map cache-tags.map csp.map; do
    : > "$SITE/releases/.bootstrap/$f"
  done
  ln -s releases/.bootstrap "$CURRENT"
fi

export PUBLIC_HOST="${PUBLIC_HOST:-_}"
export BUILDER_HOST="${BUILDER_HOST:-builder.localhost}"
# Preview links host (G12). Unset means a name nothing resolves to, so the block is inert.
export PREVIEW_HOST="${PREVIEW_HOST:-preview.localhost}"
# Only substitute our host variables, not nginx's $uri and friends.
envsubst '${PUBLIC_HOST} ${BUILDER_HOST} ${PREVIEW_HOST}' < "$TEMPLATE" > "$OUT"

# The builder writes sites-edge/public-site.conf after the move. Until that file exists, the
# pre-move paths in public-site.default.conf keep the public site up. A failed nginx -t puts the
# previous include back, so a bad write does not become the running config.
PUBLIC_SITE=/etc/nginx/public-site.conf
PUBLIC_SITE_DEFAULT=/etc/nginx/public-site.default.conf
write_public_site() {
  src=$PUBLIC_SITE_DEFAULT
  if [ -f "$PUBLIC_SITE_SRC" ]; then src=$PUBLIC_SITE_SRC; fi
  if [ ! -f "$src" ]; then
    echo "public site include is missing ($src)" >&2
    return 1
  fi
  envsubst '${PUBLIC_HOST}' < "$src" > "$PUBLIC_SITE.new"
  mv "$PUBLIC_SITE.new" "$PUBLIC_SITE"
}

# Stamp of the four maps nginx reads from the live release. A missing file is
# its own stamp so `set -eu` does not end the watcher. `stat -c` is busybox.
# The inode changes on every atomic rename, so a same-second, same-size rewrite still counts.
map_stamp() {
  stamp=
  for name in redirects.map redirect-status.map cache-tags.map csp.map; do
    if part=$(stat -c '%i %Y %s' "$CURRENT/$name" 2>/dev/null); then
      stamp="${stamp}${name} ${part};"
    else
      stamp="${stamp}${name} missing;"
    fi
  done
  printf '%s' "$stamp"
}

# Multisite edge (ADR 0025): the builder rewrites sites-edge/sites.conf after site or domain changes, and each
# other site has its own live maps. nginx reads both only at reload, so they join the stamp. Absent dirs stamp empty.
EDGE=/etc/nginx/sites-edge
SITES=/var/lib/sitebuilder/sites
edge_stamp() {
  stamp=
  for f in "$EDGE"/*.conf "$SITES"/*/current "$SITES"/*/current/*.map; do
    [ -e "$f" ] || continue
    if [ -L "$f" ]; then part=$(readlink "$f" 2>/dev/null || true); else part=$(stat -c '%i %Y %s' "$f" 2>/dev/null || true); fi
    stamp="${stamp}${f} ${part};"
  done
  printf '%s' "$stamp"
}

# Test first. A failed test or reload is logged and does not stop the loop.
# The previous public-site include is put back when the test fails, so nginx keeps the last good file.
reload_nginx() {
  if ! nginx -t; then
    echo "nginx -t failed; not reloading" >&2
    if [ -f "$PUBLIC_SITE.prev" ]; then cp "$PUBLIC_SITE.prev" "$PUBLIC_SITE"; fi
    return 1
  fi
  if ! nginx -s reload; then
    echo "nginx reload failed" >&2
    if [ -f "$PUBLIC_SITE.prev" ]; then cp "$PUBLIC_SITE.prev" "$PUBLIC_SITE"; fi
    return 1
  fi
  echo "nginx reloaded"
}

# Copy first, so the include the template names exists before nginx starts.
if [ -f "$PUBLIC_SITE" ]; then cp "$PUBLIC_SITE" "$PUBLIC_SITE.prev"; fi
write_public_site
prev=$(readlink "$CURRENT" 2>/dev/null || true)
prev_maps=$(map_stamp)
prev_edge=$(edge_stamp)
(
  while sleep 2; do
    now=$(readlink "$CURRENT" 2>/dev/null || true)
    maps=$(map_stamp)
    edge=$(edge_stamp)
    if [ "$now" != "$prev" ] || [ "$maps" != "$prev_maps" ] || [ "$edge" != "$prev_edge" ]; then
      # A failed nginx -t keeps the running config and retries on the next tick (logged each time).
      if [ -f "$PUBLIC_SITE" ]; then cp "$PUBLIC_SITE" "$PUBLIC_SITE.prev"; fi
      write_public_site || true
      if reload_nginx; then
        prev=$now
        prev_maps=$maps
        prev_edge=$edge
      fi
    fi
  done
) &

exec nginx -g 'daemon off;'
