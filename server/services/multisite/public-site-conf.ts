// The public site nginx maps and server block. renderPublicSiteConf fills in the paths.
// deploy/public-site.default.conf is this text with the pre-move container paths, so nginx can
// start before the builder has written edge/public-site.conf.
const PUBLIC_SITE_CONF = `
map $uri $redirect_to {
  include __CURRENT__/redirects.map;
}

map $uri $redirect_status {
  include __CURRENT__/redirect-status.map;
  default 0;
}

# Tags are "<site id>:<tag>". The release map lists each page and each feed, then \`~^/media/\` and a last \`~^/\` catch-all, so every
# response (scripts, sitemap, robots, 404s) carries this site's own tags. The bare "shell" default below is only
# reached by a release written before the map had a catch-all. Static locations use $cache_tags too.
map $uri $cache_tags {
  include __CURRENT__/cache-tags.map;
  default "shell";
}

map $uri $content_csp {
  include __CURRENT__/csp.map;
  default "default-src 'self'; frame-ancestors 'none';";
}

# HSTS only on requests that reached us over TLS: X-Forwarded-Proto from the TLS terminator in front (Cloudflare, Caddy,
# tailscale serve), or this server's own scheme. A plain-http request gets an empty value, and nginx skips an empty header.
# max-age only: no includeSubDomains, no preload.
map $http_x_forwarded_proto $forwarded_proto {
  "" $scheme;
  default $http_x_forwarded_proto;
}

map $forwarded_proto $strict_transport_security {
  https "max-age=31536000";
  default "";
}

# Keep preview-link secrets out of the access log (G12): /s/<link> is written instead, on the preview host and on the builder refusal.
map $request_uri $preview_log_uri {
  "~^/s/[^/?]+(?<preview_rest>.*)$" "/s/<link>$preview_rest";
  default $request_uri;
}

log_format preview_redacted '$remote_addr - [$time_local] "$request_method $preview_log_uri" $status $body_bytes_sent';

# 404 and 410 must not be stored at the edge. A page publish purges page-<id>,
# not a 404 that was cached under Cache-Tag: shell before the page existed.
map $status $edge_cache_control {
  default "public, max-age=0, s-maxage=86400";
  404 "no-store";
  410 "no-store";
}

# Public site, served from the current release.
server {
  listen 80;
  server_name __SERVER_NAME__;
  root __CURRENT__;
  gzip on;
  gzip_types text/css application/javascript application/json image/svg+xml;
  charset utf-8;
  # Stay on the visitor-facing scheme/host when adding a trailing slash.
  absolute_redirect off;

  # \`return\` only accepts a literal status code, so 301/302 are branched here
  # rather than \`return $redirect_status\`. Default 0 means "no redirect".
  if ($redirect_status = 302) {
    return 302 $redirect_to;
  }
  if ($redirect_status = 301) {
    return 301 $redirect_to;
  }

  add_header Cache-Tag $cache_tags always;
  add_header Content-Security-Policy $content_csp always;
  add_header X-Frame-Options "DENY" always;
  add_header Cache-Control $edge_cache_control always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  add_header Strict-Transport-Security $strict_transport_security always;
  add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;

  location / {
    try_files $uri $uri/ $uri/index.html =404;
  }

  location = /embed.js {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location = /header.js {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location = /search.js {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location = /search/index.json {
    default_type application/json;
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location = /hero.js {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location = /thermometer.js {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  # Liquid Glass (ADR 0027): written into a release only when a page has a glass hook.
  location = /glass.js {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location = /glass-engine.js {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location = /glass.css {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=300, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location = /analytics.js {
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=0, s-maxage=3600" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }

  location ~* ^/media/(.+\\.svg)$ {
    alias __MEDIA__/renditions/$1;
    default_type image/svg+xml;
    types { }
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
    add_header Content-Security-Policy "default-src 'none'; style-src 'unsafe-inline'; sandbox" always;
  }

  location ~* ^/media/(.+\\.(?:pdf|docx|xlsx|pptx|odt|csv|txt))$ {
    alias __MEDIA__/renditions/$1;
    default_type application/octet-stream;
    types {
      application/pdf pdf;
      application/vnd.openxmlformats-officedocument.wordprocessingml.document docx;
      application/vnd.openxmlformats-officedocument.spreadsheetml.sheet xlsx;
      application/vnd.openxmlformats-officedocument.presentationml.presentation pptx;
      application/vnd.oasis.opendocument.text odt;
      text/csv csv;
      text/plain txt;
    }
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
    add_header Content-Disposition "attachment" always;
  }

  location /media/ {
    alias __MEDIA__/renditions/;
    add_header Cache-Tag $cache_tags always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security $strict_transport_security always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()" always;
  }
}
`.slice(1)

export interface PublicSiteConf {
  /** Live release directory nginx should use as root, with no trailing slash. */
  current: string
  /** Media directory nginx aliases /media/ from, with no trailing slash. */
  media: string
  /** Defaults to the envsubst token the entrypoint replaces. */
  serverName?: string
}

/** The public-site include. Same block the template used to hardcode, with this install's paths. */
export function renderPublicSiteConf(opts: PublicSiteConf): string {
  const current = nginxDir(opts.current)
  const media = nginxDir(opts.media)
  const serverName = opts.serverName ?? '${PUBLIC_HOST}'
  if (serverName !== '${PUBLIC_HOST}' && !/^[A-Za-z0-9._:-]+$/.test(serverName)) {
    throw new Error('Refusing to write this server name into nginx config.')
  }
  return PUBLIC_SITE_CONF.replaceAll('__CURRENT__', current).replaceAll('__MEDIA__', media).replaceAll('__SERVER_NAME__', serverName)
}

/** Absolute, and free of characters that would change the nginx config around it. */
function nginxDir(p: string): string {
  const path = p.replace(/\/+$/, '')
  if (!path.startsWith('/') || /[\s;'"\`$\\{}]/.test(path)) throw new Error('Refusing to write this path into nginx config.')
  return path
}
