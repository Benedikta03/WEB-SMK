import json, os, subprocess, sys, time, urllib.parse, urllib.request

HOME = os.path.expanduser("~/pihole")
STATE = HOME + "/alert_state.json"
VIOL = HOME + "/web/violations.json"
THRESH = int(os.environ.get("ALERT_THRESH", 5))        # jumlah peristiwa
WINDOW = int(os.environ.get("ALERT_WINDOW", 10))       # menit
COOLDOWN = int(os.environ.get("ALERT_COOLDOWN", 5)) * 60
INSTANT_CATS = {"malware"}
SKIP = ("belum-login", "tidak dikenal")
NOCOUNT = {"daftar-blokir"}  # iklan/pelacak: tercatat di web, tidak dihitung

def env():
    d = {}
    for line in open(HOME + "/backend.env"):
        if "=" in line:
            k, v = line.rstrip("\n").split("=", 1)
            d[k] = v
    return d

CFG = env()

def send(text):
    url = "https://api.telegram.org/bot%s/sendMessage" % CFG["TG_TOKEN"]
    data = urllib.parse.urlencode({"chat_id": CFG["TG_CHAT"], "text": text}).encode()
    with urllib.request.urlopen(urllib.request.Request(url, data=data), timeout=15) as r:
        return json.loads(r.read().decode()).get("ok", False)

def load_state():
    try:
        return json.load(open(STATE))
    except Exception:
        return {}

def alert(state, key, text):
    now = time.time()
    if now - state.get(key, 0) < COOLDOWN:
        print("cooldown:", key)
        return
    ok = send(text)
    print("kirim:", key, "ok" if ok else "GAGAL")
    if ok:
        state[key] = now

def cats_text(c):
    return ", ".join("%s %d" % (k, v) for k, v in sorted(c.items()))

def check():
    state = load_state()
    now = time.time()
    # Layanan: berkas data basi atau Pi-hole tidak sehat
    try:
        age = now - os.path.getmtime(VIOL)
    except OSError:
        age = 10**9
    if age > 180:
        alert(state, "svc-stale", "LAYANAN: data pelanggaran tidak diperbarui %d menit. Cek violations.py dan API MikroTik." % (age // 60))
    try:
        health = subprocess.check_output(["docker", "inspect", "-f", "{{.State.Health.Status}}", "pihole"], text=True).strip()
    except Exception:
        health = "tidak-ada"
    if health != "healthy":
        alert(state, "svc-pihole", "LAYANAN: container Pi-hole berstatus %s." % health)
    # Peristiwa dalam jendela
    try:
        events = json.load(open(VIOL))["peristiwa"]
    except Exception:
        events = []
    try:
        kicks = json.load(open(HOME + "/autokick_state.json"))
    except Exception:
        kicks = {}
    recent = [e for e in events if e.get("ts", 0) >= now - WINDOW * 60 and not e["akun"].startswith(SKIP) and e.get("kategori") not in NOCOUNT
              and e.get("ts", 0) > kicks.get(e["akun"], {}).get("last_kick", 0)]
    per = {}
    for e in recent:
        per.setdefault(e["akun"], []).append(e)
    for akun, evs in per.items():
        cats = {}
        for e in evs:
            cats[e["kategori"]] = cats.get(e["kategori"], 0) + 1
        if any(k in INSTANT_CATS for k in cats):
            alert(state, "mal:" + akun, "MALWARE: akun %s mengakses domain berbahaya (%s)." % (akun, cats_text(cats)))
        if len(evs) >= THRESH:
            alert(state, "thr:" + akun, "PELANGGAR BERULANG: akun %s, %d peristiwa dalam %d menit (%s). Kandidat diputus." % (akun, len(evs), WINDOW, cats_text(cats)))
    json.dump(state, open(STATE, "w"))

def digest():
    out = "/tmp/digest.json"
    subprocess.run([HOME + "/../venv/bin/python", HOME + "/violations.py", "1440"],
                   env=dict(os.environ, VIOL_OUT=out), stdout=subprocess.DEVNULL, check=True)
    events = json.load(open(out))["peristiwa"]
    per = {}
    for e in events:
        if e["akun"].startswith(SKIP) or e.get("kategori") in NOCOUNT:
            continue
        per.setdefault(e["akun"], {})
        per[e["akun"]][e["kategori"]] = per[e["akun"]].get(e["kategori"], 0) + 1
    if not per:
        send("RINGKASAN HARIAN: tidak ada pelanggaran tercatat dalam 24 jam terakhir.")
        return
    lines = ["RINGKASAN HARIAN (24 jam terakhir):"]
    for akun, c in sorted(per.items(), key=lambda x: -sum(x[1].values())):
        lines.append("- %s: %d peristiwa (%s)" % (akun, sum(c.values()), cats_text(c)))
    send("\n".join(lines))

mode = sys.argv[1] if len(sys.argv) > 1 else "check"
check() if mode == "check" else digest()
