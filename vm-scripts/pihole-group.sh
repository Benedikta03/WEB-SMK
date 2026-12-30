#!/bin/bash
# Pemakaian: pihole-group.sh on|off  (menyalakan atau mematikan grup jam-pelajaran di Pi-hole)
set -euo pipefail
G="jam-pelajaran"
ACTION="${1:?pakai: on atau off}"
case "$ACTION" in on) EN=true;; off) EN=false;; *) echo "pakai: on atau off"; exit 1;; esac
PW=$(/usr/bin/docker exec pihole printenv FTLCONF_webserver_api_password)
SID=$(curl -s -X POST http://localhost/api/auth -H "Content-Type: application/json" \
  -d "$(jq -n --arg p "$PW" '{password:$p}')" | jq -r .session.sid)
[ -n "$SID" ] && [ "$SID" != "null" ] || { echo "$(date '+%F %T') LOGIN GAGAL"; exit 1; }
trap 'curl -s -X DELETE http://localhost/api/auth -H "sid: $SID" >/dev/null' EXIT
BODY=$(curl -s "http://localhost/api/groups/$G" -H "sid: $SID" | jq -c --argjson e "$EN" '.groups[0] | {name, comment, enabled: $e}')
RES=$(curl -s -X PUT "http://localhost/api/groups/$G" -H "sid: $SID" -H "Content-Type: application/json" -d "$BODY" | jq -c '.groups[0] | {name, enabled}')
echo "$(date '+%F %T') $ACTION -> $RES"
