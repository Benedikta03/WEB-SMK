# Troubleshooting Guide

## Table of Contents
1. [Browser Issues](#browser-issues)
2. [MikroTik Connection Issues](#mikrotik-connection-issues)
3. [Unifi Connection Issues](#unifi-connection-issues)
4. [Server Issues](#server-issues)
5. [Data Display Issues](#data-display-issues)

## Browser Issues

### JavaScript not loading
**Problem**: Dashboard doesn't update
**Solution**:
- Clear browser cache (Ctrl+F5)
- Check browser console (F12) for JavaScript errors
- Disable browser extensions that might block scripts

### Dark mode not working
**Problem**: Colors look wrong or not responsive
**Solution**:
1. Clear browser cache
2. Update browser to latest version
3. Check screen resolution (min 1200px width recommended)

### AJAX requests failing
**Problem**: Status always shows offline
**Solution**:
- Check browser console for 404/500 errors
- Ensure PHP server is running
- Verify file permissions

## MikroTik Connection Issues

### Cannot connect to MikroTik API

#### Problem 1: Firewall blocking
**Check**:
```bash
# Test from web server/terminal
telnet 192.168.1.1 8728
# or
curl -v http://192.168.1.1:8728
```

**Solution**:
- Open ports 8728 (API) in MikroTik firewall
- Remove IP restrictions for API access
```mikrotik
/ip firewall filter add \
  chain=input \
  protocol=tcp \
  dst-port=8728 \
  action=accept
```

#### Problem 2: IPrestrict enabled
**Solution**:
Disable API IP restrictions or whitelist web server IP:
```mikrotik
/ip account set
# or whitelist IP
/ip hotspot ip-school set
```

#### Problem 3: Token invalid
**Solution**:
Regenerate token:
```mikrotik
/system script add name=gen_token source={:local script "rv \[$system script generate-token \] output \$rc\"}
/system script run gen_token
```
Update config.php with the new token

#### Problem 4: Token not set
**Solution**:
Define token as environment variable or add to config:
```php
$token = getenv('MIKROTIK_TOKEN') ?: 'your_token_here';
```

### MikroTik response timeouts
**Problem**: Long delays getting AP status

**Solution**:
1. Check MikroTik CPU/load
2. Limit polling interval
3. Add retry mechanism

## Unifi Connection Issues

### Cannot connect to Unifi controller

#### Problem 1: HTTPS certificate issues
**Solution**:
Already disabled SSL verification in code, but if problems persist:
```php
// Edit your_unifi_password: // Add comma for insecure TLS
// Or update curl option in api/reboot.php and api/discover.php:
CURLOPT_SSL_VERIFYPEER => false,
CURLOPT_SSL_VERIFYHOST => 0
```

#### Problem 2: Wrong credentials
**Solution**:
1. Verify username/password in config.php
2. Check Unifi controller version compatibility
3. Reset Unifi controller password if needed

#### Problem 3: APs not registered
**Solution**:
1. Ensure APs are powered on
2. Check Unifi controller network settings
3. Verify APs can reach controller - debug mode info:
   - Enter AP config mode
   - IP: 192.168.1.255
   - Login without password
   - Check IP settings

#### Problem 4: Port blocking
**Solution**:
Open port 8443:
```bash
# Check firewall
telnet unifi-controller-ip 8443
```

Ensure unifi-controller firewall allows port 8443

## Server Issues

### PHP not installed
**Problem**: "php command not found" in start_server.bat

**Solution**:
- Install PHP from php.net
- Add PHP to PATH environment variable
- Or use WAMP/XAMPP for Windows

### Permission denied
**Problem**: Cannot write to files

**Solution**:
1. Ensure files have read/write permissions
   ```bash
   # Or use Windows File Explorer
   Right-click api directory → Properties → Security → Edit
   ```
2. Disable antivirus temporarily for testing

### Port already in use
**Problem**: "Address already in use"

**Solution**:
```bash
# Find process using port 8000
netstat -ano | findstr :8000

# Kill process
taskkill /PID <process_id> /F

# Or use different port
php -S localhost:8080 -t .
```

### SAPI errors
**Problem**: "Build for cli" mismatch

**Solution**:
- Ensure use php-cli.exe not php.exe for Windows
- Or update start_server.bat to have full path

## Data Display Issues

### APs not showing
**Problem**: Dashboard empty after loading

**Solution**:
1. Check browser console for API errors
2. Verify AP IPs in config.php match your network
3. Check if APs are actually registered

### Status always offline
**Problem**: All APs show red

**Solution**:
1. Verify network connectivity between web server and APs
2. Check MikroTik/Unifi logging for errors
3. Test connectivity from web server:
   ```bash
   ping 192.168.1.100
   telnet 192.168.1.1 8728
   telnet 192.168.1.10 8443
   ```
4. Check if MikroTik/Unifi is reachable

### Signal strength not updating
**Problem**: Values don't change

**Solution**:
- Polling interval too short (default 30s, try 60s)
- MikroTik/Unifi response timeouts
- Reduce API queries

### Cookie issues
**Problem**: Authentication failures

**Solution**:
Clear cookie file after testing:
```bash
del curl_cookie.txt
```

## Network Issues

### APs on different subnet
**Problem**: Can't reach APs from web server

**Solution**:
1. Ensure web server is on same network/vLAN
2. Use reverse proxy or VPN between subnets
3. Configure SNAT/MASQUERADE on MikroTik

### Firewall blocking API calls
**Problem**: No response from MikroTik/Unifi

**Solution**:
Add firewall rules to allow API access:
```mikrotik
/ip firewall filter add \
  chain=input src-address=192.168.1.5 \
  protocol=tcp dst-port=8728 \
  action=accept
```

## Debug Info

### Enable Debug Mode
Edit `app.js`:
```javascript
console.debug = function(msg) {
    console.log('[DEBUG] ' + msg);
};

// Set to true to see detailed API responses
const DEBUG_MODE = true;
```

### Check logs
- Browser: F12 → Console
- MikroTik: /log print
- Unifi: Controller UI → System → Logs
- PHP Errors: Check web server error logs

## Getting Help

1. **Collect Information**:
   - MikroTik version (System → Routerboard → Routerboard)
   - Unifi controller version
   - Browser and OS
   - Network diagram
   - Error messages/logs

2. **Test Basic Connectivity**:
   ```bash
   ping <AP_IP>
   ping <MikroTik_IP>
   ping <Unifi_IP>
   ```

3. **Try Simple Test**:
   ```bash
   # Test MikroTik API
   curl -v http://<MikroTik_IP>:8728/api/system/resource
   ```

4. **Reset Configuration**:
   - Backup config.php first
   - Test with default settings
   - Add back IP addresses one by one

---

**Still having issues?**
- Check MikroTik API documentation
- Check Unifi API documentation
- Review GitHub issues (if available)
- Consult network administrator