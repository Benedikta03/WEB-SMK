<?php
// Discover AP Information
header('Content-Type: application/json');

$config = [
    'mikrotik_ip' => '192.168.1.1',
    'mikrotik_token' => 'YOUR_MIKROTIK_TOKEN',
    'unifi_ip' => '192.168.1.10'
];

$input = json_decode(file_get_contents('php://input'), true);
$ip = isset($input['ip']) ? $input['ip'] : '';

if (empty($ip)) {
    echo json_encode(['success' => false, 'message' => 'IP is required']);
    exit;
}

$messages = [];

// Test MikroTik connectivity
$ch = curl_init("http://{$config['mikrotik_ip']}:8728/api/login");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => ['privilleges' => 'read', 'password' => $config['mikrotik_token']]
]);
curl_exec($ch);
curl_close($ch);

// Get interfaces
$ch = curl_init("http://{$config['mikrotik_ip']}:8728/api/interface/print");
curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true]);
$interfaces = curl_exec($ch);
curl_close($ch);

$xml = simplexml_load_string($interfaces);

if ($xml) {
    foreach ($xml->children() as $interface) {
        $ifaceType = (string)$interface->type;

        if ($ifaceType === 'wifi' || $ifaceType === 'wireless') {
            $ifaceName = (string)$interface->name;
            $mac = (string)$interface->mac-address;
            $isRunning = (string)$interface->running === 'true';

            if (strpos($mac, substr($ip, strrpos($ip, '.') + 1)) !== false ||
                strpos($ip, $interface->name) !== false) {
                // Get more details from the interface
                $ch = curl_init("http://{$config['mikrotik_ip']}:8728/api/interface/wireless/print");
                curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true]);
                $wireless = curl_exec($ch);
                curl_close($ch);

                $wirelessXml = simplexml_load_string($wireless);

                if ($wirelessXml) {
                    foreach ($wirelessXml->children() as $wireless) {
                        if ((string)$wireless->name === $ifaceName) {
                            $messages[] = "🔍 Interface: {$ifaceName}";
                            $messages[] = "📡 MAC Address: " . (string)$wireless->mac-address;
                            $messages[] = "📶 Signal Level: " . (string)$wireless->signal-strength . "%";
                            $messages[] = "🔋 TX Power: " . (string)$wireless->tx-power . "mW";
                            $messages[] = "📻 Channel: " . (string)$wireless->channel;
                            $messages[] = "📡 VLAN: " . (string)$wireless->vlan;
                            $messages[] = "🌡️ Temperature: " . (string)$wireless->temperature . "°C";
                            $messages[] = "📶 Status: " . (($isRunning) ? '● Online' : '○ Offline');
                            break;
                        }
                    }
                }
            }
        }
    }
}

// Test Unifi
$ch = curl_init("https://{$config['unifi_ip']}:8443/api/login");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_SSL_VERIFYPEER => false,
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => ['_json' => json_encode(['username' => 'admin', 'password' => 'YOUR_UNIFI_PASSWORD'])]
]);
curl_exec($ch);
$cookie = curl_getinfo($ch, CURLINFO_HEADER_OUT);
curl_close($ch);

$ch = curl_init("https://{$config['unifi_ip']}:8443/api/s/default/stat/device");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_SSL_VERIFYPEER => false,
    CURLOPT_COOKIE => $cookie
]);
$response = curl_exec($ch);
curl_close($ch);

$data = json_decode($response, true);

if ($data && isset($data['data'])) {
    foreach ($data['data'] as $device) {
        $mac = $device['mac'] ?? '';
        $deviceIp = $device['ip'] ?? '';
        $deviceName = lcfirst($device['name'] ?? '');

        if ($mac === strtoupper(substr($ip, 0, 8)) ||
            $deviceIp === $ip ||
            strpos($deviceName, lcfirst($ip)) !== false) {
            $messages[] = "\n📊 Unifi Controller Details:";
            $messages[] = "📍 Device Name: " . $device['name'];
            $messages[] = "📶 Device MAC: " . $mac;
            $messages[] = "🏠 AP Model: " . $device['model'];
            $messages[] = "📍 Current Location: " . $device['location'] ?? 'N/A';
            $messages[] = "⚡ Uptime: " . $device['uptime'] . ' seconds';
            $messages[] = "📶 Signal Strength: " . ($device['rx_power'] ?? 'N/A') . ' dBm';
            $messages[] = "🔋 TX Power: " . ($device['tx_power'] ?? 'N/A') . ' mW';
            $messages[] = "📶 Num Users: " . ($device['num_sta'] ?? 0);
        }
    }
}

$output = implode("\n", $messages);

echo json_encode([
    'success' => !empty($output),
    'message' => $output ?: 'No information found for this IP address',
    'ip' => $ip
]);