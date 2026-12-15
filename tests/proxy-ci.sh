#!/usr/bin/env bash
set -euo pipefail
# A loopback-only TLS fixture exercises the actual web build and API handlers.
# No live Firebase credential or authenticated requests are needed.
scratch=$(mktemp -d)
export XDG_DATA_HOME="$scratch/data" XDG_CONFIG_HOME="$scratch/config"
export ATTENDANCE_DOMAIN=https://localhost:8443
export FIREBASE_PROJECT_ID=ci-proxy-fixture FIREBASE_API_KEY=fixture-public-key
export FIREBASE_APP_ID=fixture-app FIREBASE_AUTH_DOMAIN=ci-proxy-fixture.firebaseapp.com
node --input-type=module -e "
  import {connectAdmin} from './dist/api/server/firebase.js';
  import {createApi} from './dist/api/server/api.js';
  createApi(connectAdmin(false)).listen(3000,'127.0.0.1')
" &
api_pid=$!
trap 'kill "$api_pid" "${proxy_pid:-}" 2>/dev/null || true' EXIT
{
  echo '{'
  echo '  admin off'
  echo '  skip_install_trust'
  echo '  auto_https disable_redirects'
  echo '}'
  sed "s|/srv/attendance/current/dist/web|$PWD/dist/web|" deploy/Caddyfile
} > "$scratch/Caddyfile"
caddy validate --config "$scratch/Caddyfile"
caddy run --config "$scratch/Caddyfile" >"$scratch/caddy.log" 2>&1 &
proxy_pid=$!
export NODE_EXTRA_CA_CERTS="$XDG_DATA_HOME/caddy/pki/authorities/local/root.crt"
for attempt in {1..30}; do
  if curl -fsS --cacert "$NODE_EXTRA_CA_CERTS" "$ATTENDANCE_DOMAIN/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
node scripts/check-deployment.ts "$ATTENDANCE_DOMAIN" "$FIREBASE_PROJECT_ID"
