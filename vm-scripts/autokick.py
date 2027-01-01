#!/usr/bin/env python3
"""Auto-kick: putus sesi hotspot akun yang melanggar berulang.
Membaca violations.json (dibuat violations.py), menghitung peristiwa per akun
dalam jendela waktu, lalu memutus sesi lewat API MikroTik + kabar ke Telegram."""
import os, sys, json, time, urllib.request, urllib.parse

HOME = os.path.expanduser("~/pihole")
ENV_FILE = os.environ.get("BACKEND_ENV", f"{HOME}/backend.env")
VIOL = os.environ.get("VIOL_FILE", f"{HOME}/web/violations.json")
STATE = os.environ.get("KICK_STATE", f"{HOME}/autokick_state.json")
THRESH = int(os.environ.get("KICK_THRESH", "15"))      # peristiwa
WINDOW = int(os.environ.get("KICK_WINDOW", "10")) * 60  # detik
SKIP = {s for s in os.environ.get("KICK_SKIP", "").split(",") if s}
DRY = os.environ.get("DRY") == "1"
NOCOUNT = {"daftar-blokir"}  # iklan/pelacak: tidak dihitung
NOW = int(os.environ.get("NOW_TS", time.time()))

def load_env(path):
    d = {}
    try:
        for line in open(path):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                d[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return d

ENV = load_env(ENV_FILE)

def telegram(text):
    tok, chat = ENV.get("TG_TOKEN"), ENV.get("TG_CHAT")
    if not tok or not chat or DRY:
        print("[telegram dilewati]", text)
        return
    data = urllib.parse.urlencode({"chat_id": chat, "text": text}).encode()
    try:
        urllib.request.urlopen(f"https://api.telegram.org/bot{tok}/sendMessage", data, timeout=10)
    except Exception as e:
        print("telegram gagal:", e)

def kick(account):
    import routeros_api
    pool = routeros_api.RouterOsApiPool(
        os.environ.get("MT_HOST", "10.10.10.3"),
        username=os.environ.get("MT_USER", "pihole-bot"),
        password=ENV.get("MT_PASS", ""),
        port=int(os.environ.get("MT_PORT", "8728")),
        plaintext_login=True)
    try:
        res = pool.get_api().get_resource("/ip/hotspot/active")
        rows = res.get(user=account)
        for r in rows:
            res.remove(id=r["id"])
        return len(rows)
    finally:
        pool.disconnect()

def main():
    try:
        data = json.load(open(VIOL))
    except (OSError, ValueError) as e:
        print("violations.json tak terbaca:", e)
        return 0
    try:
        state = json.load(open(STATE))
    except (OSError, ValueError):
        state = {}

    count = {}
    for ev in data.get("peristiwa", []):
        acc = ev.get("akun", "")
        if not acc or acc.startswith("belum-login") or acc in SKIP or ev.get("kategori") in NOCOUNT:
            continue
        ts = int(ev.get("ts", 0))
        # hanya peristiwa dalam jendela DAN setelah kick terakhir akun itu
        if ts >= NOW - WINDOW and ts > state.get(acc, {}).get("last_kick", 0):
            count[acc] = count.get(acc, 0) + 1

    for acc, n in sorted(count.items()):
        if n < THRESH:
            continue
        print(f"{acc}: {n} peristiwa >= {THRESH} -> putus sesi" + (" (DRY)" if DRY else ""))
        if DRY:
            continue
        try:
            sesi = kick(acc)
        except Exception as e:
            st = state.setdefault(acc, {})
            if NOW - st.get("last_fail", 0) >= 300:  # jangan spam tiap menit
                telegram(f"⚠️ AUTO-KICK GAGAL untuk akun {acc} ({n} pelanggaran): {e}")
                st["last_fail"] = NOW
            continue
        st = state.setdefault(acc, {})
        st["last_kick"] = NOW
        st["jumlah_kick"] = st.get("jumlah_kick", 0) + 1
        telegram(f"⛔ Akun {acc} diputus otomatis: {n} pelanggaran dalam {WINDOW // 60} menit "
                 f"(sesi diputus: {sesi}, kick ke-{st['jumlah_kick']}). Akun bisa login lagi.")
    if not DRY:
        json.dump(state, open(STATE, "w"))
    return 0

if __name__ == "__main__":
    sys.exit(main())
