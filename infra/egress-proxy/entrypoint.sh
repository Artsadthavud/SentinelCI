#!/bin/sh
set -eu

ALLOWLIST_FILE="/etc/squid/dynamic/allowed-domains.txt"
POLL_INTERVAL="${EGRESS_WATCH_INTERVAL:-3}"

echo "[egress-proxy] Waiting for ${ALLOWLIST_FILE}..."
waited=0
while [ ! -s "${ALLOWLIST_FILE}" ]; do
  if [ "${waited}" -ge 60 ]; then
    echo "[egress-proxy] Timed out waiting for ${ALLOWLIST_FILE}" >&2
    exit 1
  fi
  sleep 1
  waited=$((waited + 1))
done

last_hash="$(sha256sum "${ALLOWLIST_FILE}" | awk '{print $1}')"
echo "[egress-proxy] Loaded initial allowlist (sha256=${last_hash})"

# A PID file left by an unclean stop survives a container restart and makes Squid
# exit with "Squid is already running". No Squid runs yet at this point, so remove it.
rm -f /run/squid.pid

# Run Squid as a child process (PID > 1) so `squid -k reconfigure` accepts its PID file
squid -NYCd 1 &
SQUID_PID=$!

# Background watcher: reload Squid whenever allowed-domains.txt changes
(
  while true; do
    sleep "${POLL_INTERVAL}"
    if [ ! -s "${ALLOWLIST_FILE}" ]; then
      continue
    fi
    current_hash="$(sha256sum "${ALLOWLIST_FILE}" | awk '{print $1}')"
    if [ "${current_hash}" != "${last_hash}" ]; then
      echo "[egress-proxy] Detected allowlist change (sha256=${current_hash}), validating config..."
      if squid -k parse >/dev/null 2>&1; then
        if squid -k reconfigure; then
          echo "[egress-proxy] Squid reconfigured successfully"
          last_hash="${current_hash}"
        else
          echo "[egress-proxy] Warning: squid -k reconfigure failed" >&2
        fi
      else
        echo "[egress-proxy] Warning: squid -k parse failed; skipping reload" >&2
      fi
    fi
  done
) &
WATCHER_PID=$!

trap 'kill "${WATCHER_PID}" 2>/dev/null || true; kill -TERM "${SQUID_PID}" 2>/dev/null || true; wait "${SQUID_PID}" 2>/dev/null || true; exit 0' INT TERM

wait "${SQUID_PID}"
