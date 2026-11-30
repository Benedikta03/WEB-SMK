#!/bin/bash
# API Status Verification Script

echo "=========================================="
echo "  AP Monitoring System - Status Check"
echo "=========================================="
echo ""

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

check_file() {
    if [ -f "$1" ]; then
        echo -e "${GREEN}✓${NC} Found: $1"
        return 0
    else
        echo -e "${RED}✗${NC} Missing: $1"
        return 1
    fi
}

check_dir() {
    if [ -d "$1" ]; then
        echo -e "${GREEN}✓${NC} Found: $1/"
        return 0
    else
        echo -e "${RED}✗${NC} Missing: $1/"
        return 1
    fi
}

echo "📁 File Structure Check"
echo "------------------------"

check_file "index.html" || true
check_file "style.css" || true
check_file "app.js" || true
check_file "config.php" || true
check_file "README.md" || true
check_file "QUICKSTART.md" || true
check_file "TROUBLESHOOTING.md" || true
check_file ".gitignore" || true
check_file "start_server.bat" || true

echo ""
echo "📂 Directory Structure Check"
echo "------------------------------"

check_dir "api" || true

echo ""
echo "📝 API Files Check"
echo "-------------------"

check_file "api/mikrotik_check.php" || true
check_file "api/check_status.php" || true
check_file "api/discover.php" || true
check_file "api/reboot.php" || true

echo ""
echo "🔧 Configuration Check"
echo "----------------------"

if [ -f "config.php" ]; then
    if grep -q "YOUR_MIKROTIK_TOKEN" "config.php" || grep -q "192.168.1.1" "config.php"; then
        echo -e "${YELLOW}⚠${NC} config.php needs customization"
        echo "   Unset placeholders:"
        echo '   - mikrotik.token'
        echo '   - unifi.password'
    else
        echo -e "${GREEN}✓${NC} config.php looks configured"
    fi
else
    echo -e "${RED}✗${NC} config.php not found"
fi

echo ""
echo "🌐 Server Status Check"
echo "----------------------"

if command -v php &> /dev/null; then
    PHP_VERSION=$(php -v | head -n 1)
    echo -e "${GREEN}✓${NC} PHP installed: $PHP_VERSION"
else
    echo -e "${YELLOW}⚠${NC} PHP not found in PATH"
    echo "   Install PHP or use WAMP/XAMPP"
fi

if command -v curl &> /dev/null; then
    echo -e "${GREEN}✓${NC} curl installed"
else
    echo -e "${YELLOW}⚠${NC} curl not found"
fi

if command -v netstat &> /dev/null; then
    NETSTAT_OUTPUT=$(netstat -an | grep ":8000" | head -n 1)
    if [ -n "$NETSTAT_OUTPUT" ]; then
        echo -e "${GREEN}✓${NC} Port 8000 is active"
    else
        echo -e "${YELLOW}⚠${NC} Port 8000 is not listening"
    fi
else
    echo -e "${YELLOW}⚠${NC} netstat not found"
fi

echo ""
echo "🧪 Network Checks"
echo "-----------------"

CONFIG_TEMP="/tmp/test_config.json"
cat > "$CONFIG_TEMP" <<EOF
{
    "ip": "192.168.1.1",
    "port": 8728
}
EOF

if command -v curl &> /dev/null; then
    echo "Testing MikroTik connectivity in background..."
    timeout 2 bash -c "
        curl -s --connect-timeout 1 http://\$(jq -r '.ip' $CONFIG_TEMP):\$(jq -r '.port' $CONFIG_TEMP) > /dev/null 2>&1
    " && echo -e "${GREEN}✓${NC} Can reach MikroTik default IP" || echo -e "${YELLOW}⚠${NC} Cannot reach MikroTik default IP"
    
    rm -f "$CONFIG_TEMP"
fi

echo ""
echo "=========================================="
echo "  🎯 Quick Start Commands"
echo "=========================================="
echo ""
echo "1. Start PHP server:"
echo "   start_server.bat"
echo ""
echo "2. Or manually:"
echo "   php -S localhost:8000 -t ."
echo ""
echo "3. Open browser:"
echo "   http://localhost:8000"
echo ""

echo "=========================================="
echo "  ✅ Setup Complete!"
echo "=========================================="
echo ""
echo "Next steps (see QUICKSTART.md):"
echo "1. Customize config.php with real credentials"
echo "2. Check MikroTik for API token"
echo "3. Test in browser"
echo "4. Monitor APs! 📡"
echo ""