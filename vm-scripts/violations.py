import json, os, re, subprocess, sys, time, urllib.request
import routeros_api

HOME = os.path.expanduser("~/pihole")
CACHE = HOME + "/ip_user.json"
CATS = [
    ("sosmed", r"instagram|facebook|fbcdn|tiktok"),
    ("game",   r"roblox|rbxcdn|garena|mobilelegends|moonton|steam"),
    ("judol",  r"slot|gacor|togel|judi|casino|maxwin|poker"),
    ("porn",   r"porn|xxx|xvideos|xnxx"),
]
BLOCKED = ("GRAVITY", "REGEX", "DENYLIST", "EXTERNAL_BLOCKED")
MINUTES = int(sys.argv[1]) if len(sys.argv) > 1 else 60

def env(path):
    d = {}
    for line in open(path):
        if "=" in line:
            k, v = line.rstrip("\n").split("=", 1)
            d[k] = v
    return d

def ph_call(method, path, sid=None, body=None):
    req = urllib.request.Request("http://localhost" + path, method=method,
                                 data=json.dumps(body).encode() if body else None)
    req.add_header("Content-Type", "application/json")
    if sid:
        req.add_header("sid", sid)
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read().decode() or "{}")

def category(domain):
    for name, rx in CATS:
        if re.search(rx, domain):
            return name
    return "daftar-blokir"

def base(domain):
    p = domain.rstrip(".").split(".")
    if len(p) >= 3 and p[-2] in ("co", "or", "go", "ac", "sch", "web"):
        return ".".join(p[-3:])
    return ".".join(p[-2:])

# 1. IP -> akun dari MikroTik (disimpan agar sesi lama tetap dikenali)
mt = env(HOME + "/backend.env")
pool = routeros_api.RouterOsApiPool("10.10.10.3", username="pihole-bot",
                                    password=mt["MT_PASS"], plaintext_login=True)
try:
    active = pool.get_api().get_resource("/ip/hotspot/active").get()
finally:
    pool.disconnect()
try:
    ip_user = json.load(open(CACHE))
except Exception:
    ip_user = {}
for s in active:
    ip_user[s["address"]] = s["user"]
json.dump(ip_user, open(CACHE, "w"))
ip_user["10.10.10.3"] = "belum-login (DNS lewat router)"

# 2. Kueri diblokir dari Pi-hole
pw = subprocess.check_output(["docker", "exec", "pihole", "printenv",
                              "FTLCONF_webserver_api_password"], text=True).strip()
sid = ph_call("POST", "/api/auth", body={"password": pw})["session"]["sid"]
try:
    qs = ph_call("GET", "/api/queries?length=2000", sid).get("queries", [])
finally:
    ph_call("DELETE", "/api/auth", sid)

since = time.time() - MINUTES * 60
events = {}
for q in qs:
    if q["time"] < since or not str(q["status"]).startswith(BLOCKED):
        continue
    ip = q["client"]["ip"]
    b = base(q["domain"])
    key = (ip, b, int(q["time"] // 60))
    if key not in events:
        events[key] = {"ts": key[2] * 60, "waktu": time.strftime("%H:%M", time.localtime(q["time"])),
                       "ip": ip, "akun": ip_user.get(ip, "tidak dikenal"),
                       "domain": b, "kategori": category(q["domain"])}

rows = sorted(events.values(), key=lambda e: e["waktu"])
print("Jendela: %d menit terakhir. Peristiwa (kueri dikelompokkan per IP, domain induk, menit): %d" % (MINUTES, len(rows)))
for e in rows:
    print(e["waktu"], e["akun"], e["ip"], e["kategori"], e["domain"])
summary = {}
for e in rows:
    summary.setdefault(e["akun"], {}).setdefault(e["kategori"], 0)
    summary[e["akun"]][e["kategori"]] += 1
print("Ringkasan per akun:", json.dumps(summary, ensure_ascii=False))

os.makedirs(HOME + "/web", exist_ok=True)
json.dump({"dibuat": time.strftime("%Y-%m-%d %H:%M:%S"), "menit": MINUTES,
           "peristiwa": rows, "ringkasan": summary},
          open(os.environ.get("VIOL_OUT", HOME + "/web/violations.json"), "w"), ensure_ascii=False)
