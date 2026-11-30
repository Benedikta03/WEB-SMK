<?php
// Get All AP Status
header('Content-Type: application/json');

$config = [
    'mikrotik_ip' => '192.168.1.1',
    'mikrotik_token' => 'YOUR_MIKROTIK_TOKEN',
    'mikrotik_port' => 8728,
    'unifi_ip' => '192.168.1.10',
    'unifi_user' => 'admin',
    'unifi_pass' => 'YOUR_UNIFI_PASSWORD'
];

$apConfig = [
    '192.168.1.100' => ['location' => 'Main Building', 'site' => 'Main'],
    '192.168.1.101' => ['location' => 'Main Building', 'site' => 'Main'],
    '192.168.1.102' => ['location' => 'Building A', 'site' => 'Building A'],
    '192.168.1.103' => ['location' => 'Main Building', 'site' => 'Main'],
    '192.168.1.104' => ['location' => 'Ground Floor', 'site' => 'Ground Floor'],
    '192.168.1.105' => ['location' => 'Service Building', 'site' => 'Service Building'],
    '192.168.1.106' => ['location' => 'Staff Building', 'site' => 'Staff Building'],
    '192.168.1.107' => ['location' => 'Back Area', 'site' => 'Back Area']
];

$aps = [];

// Function to check MikroTik
function checkMikroTik($ip, $token, $apConfig) {
    global $aps;

    $status = [];

    try {
        // Login to MikroTik
        $ch = curl_init("http://{$ip}:8728/api/login");
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => ['privilleges' => 'read', 'password' => $token]
        ]);
        curl_exec($ch);
        curl_close($ch);

        // Get interfaces
        $ch = curl_init("http://{$ip}:8728/api/interface/print");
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

                    // Find AP configuration
                    foreach ($apConfig as $apIp => $info) {
                        if (strpos($mac, substr($ip, strrpos($ip, '.') + 1)) !== false ||
                            strpos($apIp, $ip) !== false) {
                            $aps[] = [
                                'name' => 'AP ' . $apIp,
                                'location' => $info['location'],
                                'site' => $info['site'],
                                'ip' => $apIp,
                                'mac' => $mac,
                                'status' => $isRunning ? 'online' : 'offline',
                                'type' => 'MikroTik'
                            ];
                            break;
                        }
                    }
                }
            }
        }

    } catch (Exception $e) {
        $status['error'] = $e->getMessage();
    }

    return $status;
}

// Function to check Unifi
function checkUnifi($ip, $user, $pass, $apConfig) {
    $status = [];

    try {
        $ch = curl_init("https://{$ip}:8443/api/login");
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => [
                '_json' => json_encode([
                    'username' => $user,
                    'password' => $pass
                ])
            ]
        ]);
        curl_exec($ch);
        $cookie = curl_getinfo($ch, CURLINFO_HEADER_OUT);
        curl_close($ch);

        // Get device stats
        $ch = curl_init("https://{$ip}:8443/api/s/default/stat/device");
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
                $state = $device['state'] ?? '';
                $isUp = $device['state_up'] ?? false;

                foreach ($apConfig as $apIp => $info) {
                    if ($mac === strtoupper(substr($apIp, 0, 8)) ||
                        ($device['ip'] ?? '') === $apIp ||
                        lcfirst($device['name'] ?? '') === lcfirst($apIp)) {
                        $aps[] = [
                            'name' => $device['name'] . ' (' . $apIp . ')',
                            'location' => $info['location'],
                            'site' => $info['site'],
                            'ip' => $apIp,
                            'mac' => $mac,
                            'status' => ($state === 'connected' || $state === 'up' || $isUp) ? 'online' : 'offline',
                            'type' => 'Unifi'
                        ];
                        break;
                    }
                }
            }
        }

    } catch (Exception $e) {
        $status['error'] = $e->getMessage();
    }

    return $status;
}

// Check both MikroTik and Unifi
checkMikroTik($config['mikrotik_ip'], $config['mikrotik_token'], $apConfig);
checkUnifi($config['unifi_ip'], $config['unifi_user'], $config['unifi_pass'], $apConfig);

$sentinel Status = [
    'success' => true,
    'aps' => $aps,
    'count' => count($aps)
];

echo json_encode($sentinel Status);