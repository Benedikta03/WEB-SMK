# AP Monitoring System for Schools

A web-based Access Point monitoring system for schools that connects to MikroTik and Unifi controllers.

## 📁 Folder Structure

```
D:\Kuliah\TTU\WEB\
├── index.html          # Main dashboard
├── style.css           # Dashboard styling
├── app.js              # Frontend JavaScript
├── config.php          # Configuration file
├── api/                # API endpoints
│   ├── mikrotik_check.php
│   ├── check_status.php
│   ├── discover.php
│   └── reboot.php
└── README.md           # Documentation
```

## 🚀 Features

- ✅ **Real-time AP Status Monitoring**
  - Live status indicators (Green = Online, Red = Offline, Yellow = Maintenance)
  - Automatic polling every 30 seconds

- 📱 **AP Information Display**
  - IP Addresses
  - MAC Addresses
  - Location/Department
  - Signal Strength
  - TX/RX Power
  - Site information

- 🎮 **Control Functions**
  - Reboot AP remotely
  - Discover detailed information
  - Scan all APs
  - Manual refresh

- 🔌 **Multi-Controller Support**
  - MikroTik Routerboard integration
  - Ubiquiti Unifi Controller integration
  - Supports both simultaneously

## ⚙️ Setup Instructions

### 1. Configure MikroTik

Access your MikroTik router and add API access:

```bash
# Login to MikroTik via WinBox or Terminal
/api system identity set name=School

# Create API user
/api user add name=api_user password=your_secure_password group=read

# Optional: Set a token (preferred approach)
/system script add name=gen_token source={:local script "rv \[$system script generate-token \] output \$rc\"}
/system script run gen_token
```

### 2. Configure Unifi Controller

1. Backup your Unifi controller
2. Open `/config/unifi_http_8443/openwrt` (or equivalent)
3. Enable HTTP/HTTPS port 8443
4. Login with admin credentials

### 3. Configure Web Application

Edit `config.php` with your actual credentials:

```php
'mikrotik' => [
    'ip' => '192.168.1.1',        // Your MikroTik IP
    'token' => 'your_api_token',  // Your MikroTik token
    'port' => 8728
],
'unifi' => [
    'ip' => '192.168.1.10',       // Your Unifi IP
    'username' => 'admin',
    'password' => 'your_unifi_password',
    'port' => 8443
]
```

### 4. Set Up PHP Environment

**Option A: Built-in PHP Server (for testing)**

```bash
cd D:\Kuliah\TTU\WEB
php -S localhost:8000
```

**Option B: Apache/Nginx**

Deploy to your web server and ensure PHP is enabled.

**Option C: XAMPP/WAMP**

1. Place files in `htdocs` or `www` folder
2. Start Apache server
3. Access via `http://localhost`

### 5. Verify Connection

1. Open `index.html` in your browser
2. Check the system status badge (top right)
3. All APs should display their status

## 📋 AP Configuration

Edit `config.php` to add/remove APs:

```php
'aps' => [
    '192.168.1.100' => ['location' => 'Main Building', 'site' => 'Main'],
    '192.168.1.101' => ['location' => 'Classroom B', 'site' => 'Main'],
    // Add more APs as needed
]
```

## 🎨 Status Indicators

- **🟢 Green** - AP is Online and operational
- **🔴 Red** - AP is Offline
- **🟡 Yellow** - AP is under maintenance or in maintenance mode

## 🔧 Troubleshooting

### MikroTik Connection Issues

1. **Firewall** - Ensure ports 8728 (API) are open
2. **IPrestrict** - Disable API IP restrictions or add web server IP
3. **Token** - Regenerate token and update config.php
4. **HTTPS** - Ensure curl can reach MikroTik

### Unifi Connection Issues

1. **HTTPS** - Ensure SSL certificate is valid or disable verification (already done in code)
2. **Unifi AP Connect** - Verify APs are registered to the controller
3. **Port** - Ensure port 8443 is accessible

### Browser Issues

1. **Cache** - Clear browser cache for updated JavaScript
2. **HTTPS vs HTTP** - Use same protocol throughout
3. **Permissions** - Ensure PHP has read permissions for all files

## 🛠️ Maintenance

### Automatic Updates

The system polls for status updates every 30 seconds automatically.

### Manual Refresh

Click the "🔄 Refresh Status" button for immediate updates.

### Performance Tuning

Adjust polling interval in `config.php`:

```php
'polling_interval' => 60000, // 60 seconds
```

## 🔒 Security Recommendations

1. **HTTPS** - Deploy behind SSL/TLS for production
2. **Firewall** - Restrict web server to school network only
3. **Token** - Use strong, unique tokens
4. **Backup** - Regular backup of configuration
5. **Admin Access** - Change default admin passwords

## 📚 API References

- [MikroTik API Documentation](https://wiki.mikrotik.com/wiki/Manual:API)
- [Ubiquiti Unifi API](https://unifi.ui.com/api/unifi-controller)

## 📞 Support

For issues:
1. Check browser console (F12) for errors
2. Verify all credentials in `config.php`
3. Confirm network connectivity
4. Review system logs

## 📝 Version History

- **v1.0.0** - Initial release
  - MikroTik and Unifi support
  - Status indicators
  - AP control functions
  - Real-time monitoring

---

**Note**: This system is designed for school environments. Test thoroughly in your network before full deployment.