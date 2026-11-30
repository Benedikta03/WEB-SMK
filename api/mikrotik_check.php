<?php
// MikroTik API Check
header('Content-Type: application/json');

$config = [
    'mikrotik_ip' => '192.168.1.1',
    'mikrotik_token' => 'YOUR_MIKROTIK_TOKEN',
    'mikrotik_port' => 8728
];

$input = json_decode(file_get_contents('php://input'), true);
$ip = isset($input['ip']) ? $input['ip'] : '';

if (empty($ip)) {
    echo json_encode(['success' => false, 'message' => 'IP is required']);
    exit;
}

// Test MikroTik connectivity
function testMikroTik($ip) {
    global $config;

    $ch = curl_init();

    // MikroTik API login
    curl_setopt_array($ch, [
        CURLOPT_URL => "http://{$ip}:8728/api/login",
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => [
            'privilleges' => 'read',
            'password' => $config['mikrotik_token']
        ]
    ]);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    curl_close($ch);

    if ($httpCode !== 200) {
        return ['online' => false, 'message' => 'MikroTik not responding'];
    }

    // Get interface list to find wireless interfaces
    $ch = curl_init();
    curl_setopt_array($ch, [
        CURLOPT_URL => "http://{$ip}:8728/api/interface/print",
        CURLOPT_RETURNTRANSFER => true
    ]);

    $response = curl_exec($ch);
    curl_close($ch);

    $xml = simplexml_load_string($response);
    $interfaces = [];
    $wirelessInterfaces = [];

    if ($xml === false) {
        return ['online' => false, 'message' => 'Failed to parse MikroTik response'];
    }

    foreach ($xml->children() as $interface) {
        $interfaces[] = [
            'name' => (string)$interface->name,
            'type' => (string)$interface->type,
            'comment' => (string)$interface->comment
        ];

        if ((string)$interface->type === 'wifi' || (string)$interface->type === 'wireless') {
            $wirelessInterfaces[] = (string)$interface->name;
        }
    }

    // Check each wireless interface status
    foreach ($wirelessInterfaces as $wirelessName) {
        $ch = curl_init();
        curl_setopt_array($ch, [
            CURLOPT_URL => "http://{$ip}:8728/api/iface/wireless/print",
            CURLOPT_RETURNTRANSFER => true
        ]);

        $response = curl_exec($ch);
        $info = curl_getinfo($ch, CURLINFO_TOTAL_TIME);
        curl_close($ch);

        $xml = simplexml_load_string($response);

        if ($xml !== false) {
            foreach ($xml->children() as $iface) {
                if ((string)$iface->name === $wirelessName) {
                    return [
                        'online' => true,
                        'status' => (string)$iface->running === 'true' ? 'online' : 'offline',
                        'interface' => $wirelessName,
                        'mac' => (string)$iface->mac-address,
                        'tx' => (int)$iface->tx-power,
                        'rx' => (int)$iface->channel-width,
                        'responseTime' => round($info, 3) . 's'
                    ];
                }
            }
        }
    }

    return [
        'online' => true,
        'status' => 'online',
        'message' => 'AP is online but no wireless interface found in configuration'
    ];
}

// Test Unifi
function testUnifi($ip) {
    $ch = curl_init();

    curl_setopt_array($ch, [
        CURLOPT_URL => "https://{$ip}:8443/api/s/default/stat/device",
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_TIMEOUT => 10
    ]);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    curl_close($ch);

    if ($httpCode !== 200) {
        return ['online' => false, 'message' => 'Unifi controller not responding'];
    }

    $data = json_decode($response, true);

    if ($data && isset($data['data'])) {
        $devices = $data['data'];
        $device = reset($devices);

        return [
            'online' => true,
            'status' => $device['state'] === 'connected' || $device['state'] === 'up' ? 'online' : 'offline',
            'mac' => $device['mac'] ?? 'N/A',
            'tx' => $device['tx_power'] ?? 'N/A',
            'rx' => $device['rx_power'] ?? 'N/A',
            'responseTime' => round(curl_getinfo($ch, CURLINFO_TOTAL_TIME), 3) . 's'
        ];
    }

    return ['online' => false, 'message' => 'No AP devices found'];
}

// Get AP status based on IP
$status = [
    'online' => false,
    'status' => 'offline',
    'message' => 'Testing connection...'
];

// Check both MikroTik and Unifi
$mikrotikResult = testMikroTik($config['mikrotik_ip']);

if ($mikrotikResult['online']) {
    $status['online'] = true;
    $status['status'] = $mikrotikResult['status'];
    $status['mikrotik'] = [
        'ip' => $config['mikrotik_ip'],
        'status' => $mikrotikResult['status'],
        'interface' => $mikrotikResult['interface'] ?? 'N/A',
        'mac' => $mikrotikResult['mac'] ?? 'N/A',
        'tx' => $mikrotikResult['tx'] ?? 'N/A',
        'rx' => $mikrotikResult['rx'] ?? 'N/A',
    ];

    if ($mikrotikResult['status'] === 'offline') {
        $status['message'] = 'AP is disconnected from the network';
    } else {
        $status['message'] = 'AP is operational';
    }
} else {
    $unifiResult = testUnifi($config['unifi']['ip']);

    if ($unifiResult['online']) {
        $status['online'] = true;
        $status['status'] = $unifiResult['status'];
        $status['unifi'] = [
            'ip' => $config['unifi']['ip'],
            'status' => $unifiResult['status'],
            'mac' => $unifiResult['mac'] ?? 'N/A',
            'tx' => $unifiResult['tx'] ?? 'N/A',
            'rx' => $unifiResult['rx'] ?? 'N/A',
        ];

        if ($unifiResult['status'] === 'offline') {
            $status['message'] = 'AP is down but controller is reachable';
        } else {
            $status['message'] = 'AP is linked to Unifi controller';
        }
    } else {
        $status['status'] = 'offline';
        $status['message'] = 'Cannot connect to MikroTik or Unifi controller';
    }
}

echo json_encode($status);