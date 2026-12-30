#!/bin/bash
# Samakan status grup jam-pelajaran dengan jadwal yang diatur di web (schedule.json).
# Tanpa berkas jadwal: Senin-Jumat 07:00-15:00.
F="${SCHEDULE_FILE:-/home/pihole/pihole/web-data/schedule.json}"
AKTIF=true; HARI="1 2 3 4 5"; MULAI="07:00"; SELESAI="15:00"
if [ -f "$F" ]; then
  AKTIF=$(jq -r '.aktif' "$F" 2>/dev/null || echo true)
  HARI=$(jq -r '.hari | map(tostring) | join(" ")' "$F" 2>/dev/null || echo "1 2 3 4 5")
  MULAI=$(jq -r '.mulai' "$F" 2>/dev/null || echo "07:00")
  SELESAI=$(jq -r '.selesai' "$F" 2>/dev/null || echo "15:00")
fi
NOW="${TEST_NOW:-$(date +%H:%M)}"
D="${TEST_DAY:-$(date +%u)}"
A=off
if [ "$AKTIF" = "true" ]; then
  for h in $HARI; do
    if [ "$h" = "$D" ] && { [[ "$NOW" > "$MULAI" ]] || [ "$NOW" = "$MULAI" ]; } && [[ "$NOW" < "$SELESAI" ]]; then A=on; fi
  done
fi
if [ -n "$DRY" ]; then echo "[uji] hari=$D jam=$NOW jadwal=$AKTIF $HARI $MULAI-$SELESAI -> $A"; exit 0; fi
/usr/local/bin/pihole-group.sh "$A"
