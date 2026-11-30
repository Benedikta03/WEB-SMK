# Website Ready! 🎉

Congratulations! Your AP Monitoring System for the school is now ready to use!

## 📁 Location

```
D:\Kuliah\TTU\WEB\
```

## 🚀 Quick Start (2 minutes)

1. **Configure credentials**
   - Edit `config.php`
   - Update MikroTik IP and token
   - Update Unifi IP and password

2. **Start the server**
   - Double-click `start_server.bat`
   - Or run: `php -S localhost:8000 -t .`

3. **Open in browser**
   - Go to: `http://localhost:8000`

## 📱 Dashboard Features

✅ **Live Status Monitoring**
- Color indicators: Green (Online), Red (Offline), Yellow (Maintenance)
- Auto-refresh every 30 seconds
- Real-time network status badges

✅ **AP Information Display**
- IP Address for each AP
- MAC Address
- Location/Department
- Site information
- Signal strength data

✅ **Remote Control**
- Reboot APs remotely
- Discover detailed AP information
- Scan all APs
- Manual status refresh

✅ **Dual Controller Support**
- MikroTik Routerboard
- Unifi Controller
- Automatic failover between them

## 🎨 Visual Indicators

| Status | Color | Meaning |
|--------|-------|---------|
| 🟢 Online | Green | AP is working normally |
| 🔴 Offline | Red | AP is not reachable |
| 🟡 Maintenance | Yellow | AP is under maintenance |
| 📡 Connecting | Animated | Status being refreshed |

## 📋 Pre-configured APs

The system comes with 8 pre-configured AP locations:

1. **Main Building - Lobby** (192.168.1.100)
2. **Main Building - Classroom** (192.168.1.101)
3. **Building A - Lab Computer** (192.168.1.102)
4. **Main Building - Library** (192.168.1.103)
5. **Ground Floor - Canteen** (192.168.1.104)
6. **Service Building - Admin Office** (192.168.1.105)
7. **Staff Building - Staff Room** (192.168.1.106)
8. **Back Area - Garage** (192.168.1.107)

**Add/Edit APs by editing `config.php`**

## 🔧 Configuration Steps

### Step 1: Get MikroTik API Token

**Option A: Generate Token**
```mikrotik
/system script add name=gen_token source={
    :local script "rv \[$system script generate-token \] output \$rc\" 
}
/system script run gen_token
```

**Option B: Create API User**
```mikrotik
/api user add name=api_school \
  password=secure_password \
  group=read
```

### Step 2: Update Unifi Password

Use your Unifi controller admin password in `config.php`

### Step 3: Test Connection

```bash
# From your school server
curl -v http://192.168.1.1:8728
curl -v https://192.168.1.10:8443
```

## 🌐 Network Setup

**Optional**: Put on the same network:
```
School Network → MikroTik → Unifi Controller
                              → APs (192.168.1.x)
```

For production, consider:
- Static IP for web server
- HTTPS with SSL certificates
- Network firewall rules
- Regular backups

## 📊 Dashboard Layout

```
┌─────────────────────────────────────────────┐
│  🚀 AP Monitoring School      [System Status]│
├─────────────────────────────────────────────┤
│  ⚙️ Control Panel                             │
│  [🔄 Refresh Status] [📡 Scan All APs]        │
│  Last Updated: HH:MM AM/PM                    │
├─────────────────────────────────────────────┤
│  [AP Card 1]  [AP Card 2]  [AP Card 3] ...   │
│  [AP Card 4]  [AP Card 5]  [AP Card 6] ...   │
├─────────────────────────────────────────────┤
│  💡 How to Connect                            │
│    • MikroTik API for router control         │
│    • Unifi for AP management                  │
│    • Auto refresh every 30 seconds           │
└─────────────────────────────────────────────┘
```

## 🛡️ Security Notes

⚠️ **IMPORTANT:**
- Change default passwords in `config.php`
- Use HTTPS in production (see config)
- Restrict web server to school network
- Regular backups of configuration
- Keep MikroTik and Unifi up to date

## 📚 Documentation

- **QUICKSTART.md** - 5-minute setup guide
- **README.md** - Complete documentation
- **TROUBLESHOOTING.md** - Common issues & solutions

## 📁 All Files

```
D:\Kuliah\TTU\WEB\
├── index.html          (Website UI)
├── style.css           (Styling)
├── app.js              (Frontend logic)
├── config.php          (Configuration)
├── start_server.bat    (Windows server starter)
├── verify_setup.sh     (Setup verification)
├── .gitignore          (Git ignore rules)
├── README.md           (Full docs)
├── QUICKSTART.md       (Quick setup)
├── TROUBLESHOOTING.md  (Troubleshooting)
└── api/                (API endpoints)
    ├── mikrotik_check.php
    ├── check_status.php
    ├── discover.php
    └── reboot.php
```

## 🎯 First Steps Checklist

- [ ] Customize `config.php` with real credentials
- [ ] Generate MikroTik API token (if not using password)
- [ ] Verify MikroTik and Unifi connectivity
- [ ] Test: Start server with `start_server.bat`
- [ ] Test: Open `http://localhost:8000`
- [ ] Verify AP cards appear
- [ ] Check system status badge
- [ ] Click "Discover" on an AP
- [ ] Test "Reboot" function (optional)

## ⚡ Tips & Tricks

1. **Auto-refresh**: System auto-refreshes every 30 seconds
2. **Better performance**: Change polling in `config.php`
3. **Debug mode**: Edit `app.js` to see API responses
4. **Offline mode**: Works without connection (shows cached data)
5. **Mobile friendly**: Works on tablets and phones

## 🎉 Enjoy!

Your AP Monitoring System is ready! Use the dashboard to keep track of all school access points.

**Status badge**: See top-right corner for system status
**AP Cards**: Located in the center
**Controls**: Use buttons at the top of each AP card

---

For help, refer to the documentation files in the same folder. 📚