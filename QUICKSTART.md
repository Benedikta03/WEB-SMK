# Quick Start Guide

Get your AP Monitoring System up and running in 5 minutes!

## Prerequisites ✅
- Windows 10/11
- PHP installed (or XAMPP/WAMP)
- Access to MikroTik and Unifi controllers
- School LAN with IP addresses for APs

## Step 1: Start Server 🚀

Double-click `start_server.bat` or run:
```bash
cd D:\Kuliah\TTU\WEB
start_server.bat
```

## Step 2: Configure Credentials 🔧

Open `config.php` and update:
```php
'mikrotik' => [
    'ip' => '192.168.1.1',              // Your MikroTik IP
    'token' => 'YOUR_MIKROTIK_TOKEN',   // Your API token
    'port' => 8728
],
'unifi' => [
    'ip' => '192.168.1.10',             // Your Unifi IP
    'username' => 'admin',
    'password' => 'YOUR_PASSWORD'       // Your password
]
```

## Step 3: Test Connectivity 📡

Open browser and go to:
```
http://localhost:8000
```

Should see:
- ✓ Green dot (system online)
- AP cards with locations and IPs
- Status indicators

## Step 4: Add APs (If needed) ⚙️

Edit `config.php` AP section:
```php
'aps' => [
    '192.168.1.100' => ['location' => 'Lobby', 'site' => 'Main'],
    '192.168.1.101' => ['location' => 'Classroom B', 'site' => 'Building A'],
    // Add more APs like this
]
```

## Quick Setup for MikroTik 🔐

### Create API Token (Recommended)

```mikrotik
/system script add name=gen_token source={
    :local script "rv \[$system script generate-token \] output \$rc\" 
}
/system script run gen_token
```

### Login via WinBox
1. Settings → SSH → Console Terminal OR just use Terminal
2. Login with admin
3. Check token by running the script above
4. Copy the token to config.php

## Quick Setup for Unifi 🔌

1. Backup controller is recommended
2. No special config needed beyond username/password
3. Make sure APs are connected to controller

## How It Works ⚡

- Every 30 seconds, the dashboard checks all APs
- Green = Online ✓ | Red = Offline ✗ | Yellow = Maintenance
- Click "Discover" to get detailed info
- Click "Reboot" to restart AP remotely
- All connections are cached to avoid overload

## Typical Network Setup 🌐

```
                    ┌─────────────────┐
                    │  Internet       │
                    │                 │
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  MikroTik       │
                    │  Routerboard    │ ← API port 8728
                    │                 │
                    └─┬──────────────┘
                      │
        ┌─────────────┼─────────────┐
        │             │             │
   ┌────▼────┐  ┌────▼────┐   ┌────▼────┐
   │ Unifi   │  │ AP #1   │   │ AP #2   │
   │ Control │  │ Lobby   │   │ Class  │
   │         │  │ (1.100) │   │ (1.101) │
   └─────────┘  └─────────┘   └─────────┘
```

## First Checklist ✓

Before testing, verify:
- [ ] PHP is installed and in PATH
- [ ] MikroTik API token created
- [ ] Unifi controller accessible
- [ ] Firewall allows port 8728
- [ ] Web server reachable at localhost:8000
- [ ] APs have static IPs (or known IPs)

## Troubleshooting Fast Track 🆘

**Issue**: Empty dashboard
→ Restart PHP server, clear browser cache

**Issue**: All APs offline
→ Check MikroTik/Unifi logs and connectivity

**Issue**: Connection timeout
→ Open ports 8728 and 8443 in firewall

**Issue**: Wrong APs showing
→ Update IPs in config.php

## Next Steps 🚀

1. Customize AP names and locations in UI
2. Adjust polling interval in config.php
3. Set up for production HTTPS
4. Create shortcuts to dashboard
5. Share with IT team

## Production Deployment 🏢

For school network deployment:

1. **Set static IP** for web server
2. **Optional HTTPS** - Use Let's Encrypt
3. **Restrict access** to school network only
4. **Schedule maintenance** (midnight school hours)
5. **Backup** configuration regularly

## Help & Support 📞

- See README.md for detailed documentation
- See TROUBLESHOOTING.md for common issues
- Check browser console (F12) for errors
- Review MikroTik/Unifi logs

---

**You're ready!** Open the dashboard and start monitoring! 🎉