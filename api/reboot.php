<?php
// Reboot AP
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

// Function to reboot on MikroTik
function rebootMikroTik($ip, $token, $targetIp) {
    try {
        // Login
        $ch = curl_init("http://{$ip}:8728/api/login");
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => ['privilleges' => 'read', 'password' => $token]
        ]);
        curl_exec($ch);
        curl_close($ch);

        // Find the interface by IP
        $ch = curl_init("http://{$ip}:8728/api/print");
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_COOKIEFILE => 'curl_cookie.txt',
            CURLOPT_COOKIEJAR => 'curl_cookie.txt'
        ]);
        $interfaces = curl_exec($ch);
        curl_close($ch);

        $xml = simplexml_load_string($interfaces);

        if ($xml) {
            foreach ($xml->children() as $interface) {
                // Check if this interface matches the target IP
                if (isset($interface->ip-address) &&
                    (string)$interface->ip-address === $targetIp &&
                    ((string)$interface->type === 'wifi' || (string)$interface->type === 'wireless')) {

                    $ifaceName = (string)$interface->name;

                    // Generate a unique session ID for a transaction
                    $sessionId = 'sess-' . bin2hex(random_bytes(4));

                    // Add interface to a transaction
                    $ch = curl_init("http://{$ip}:8728/api/interface/wireless/set");
                    $postData = [
                        ['.name' => $ifaceName],
                        ['!trap' => []],
                        ['!done' => []]
                    ];

                    curl_setopt_array($ch, [
                        CURLOPT_RETURNTRANSFER => true,
                        CURLOPT_POST => true,
                        CURLOPT_POSTFIELDS => $postData,
                        CURLOPT_COOKIEFILE => 'curl_cookie.txt',
                        CURLOPT_COOKIEJAR => 'curl_cookie.txt'
                    ]);
                    curl_exec($ch);
                    curl_close($ch);

                    // Reboot the interface
                    $ch = curl_init("http://{$ip}:8728/api/reboot");
                    curl_setopt_array($ch, [
                        CURLOPT_RETURNTRANSFER => true,
                        CURLOPT_POST => true,
                        CURLOPT_POSTFIELDS => [],
                        CURLOPT_COOKIEFILE => 'curl_cookie.txt',
                        CURLOPT_COOKIEJAR => 'curl_cookie.txt'
                    ]);
                    $response = curl_exec($ch);
                    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
                    curl_close($ch);

                    if ($httpCode === 200) {
                        return [
                            'success' => true,
                            'message' => "MikroTik command sent to reboot interface: {$ifaceName}",
                            'system reboot initiated'
                        ];
                    } else {
                        return [
                            'success' => false,
                            'message' => "Failed to execute MikroTik reboot command (HTTP {$httpCode})"
                        ];
                    }
                }
            }
        }

        return [
            'success' => false,
            'message' => "Could not find interface with IP {$targetIp} on MikroTik {$ip}"
        ];

    } catch (Exception $e) {
        return [
            'success' => false,
            'message' => 'MikroTik API Error: ' . $e->getMessage()
        ];
    }
}

// Function to reboot on Unifi
function rebootUnifi($ip, $user, $pass, $targetIp) {
    try {
        $ch = curl_init("https://{$ip}:8443/api/login");
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => ['_json' => json_encode(['username' => $user, 'password' => $pass])]
        ]);
        curl_exec($ch);
        $cookie = curl_getinfo($ch, CURLINFO_HEADER_OUT);
        curl_close($ch);

        // Get all devices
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
                if (($device['ip'] ?? '') === $targetIp ||
                    strtolower($device['name'] ?? '') === strtolower($targetIp)) {

                    $deviceMac = $device['mac'] ?? '';

                    // Find the device ID
                    $ch = curl_init("https://{$ip}:8443/api/s/default/rest/device");
                    curl_setopt_array($ch, [
                        CURLOPT_RETURNTRANSFER => true,
                        CURLOPT_SSL_VERIFYPEER => false
                    ]);
                    $devices = curl_exec($ch);
                    curl_close($ch);

                    $devicesData = json_decode($devices, true);

                    if ($devicesData) {
                        foreach ($devicesData as $dev) {
                            if (isset($dev['_id']) && $dev['mac'] === $deviceMac) {
                                // Reboot the device via REST API
                                $ch = curl_init("https://{$ip}:8443/api/s/default/rest/device/" . $dev['_id'] . "/reboot");
                                curl_setopt_array($ch, [
                                    CURLOPT_RETURNTRANSFER => true,
                                    CURLOPT_SSL_VERIFYPEER => false,
                                    CURLOPT_POST => true,
                                    CURLOPT_POSTFIELDS => []
                                ]);
                                $rebootResponse = curl_exec($ch);
                                $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
                                curl_close($ch);

                                if ($httpCode === 200) {
                                    return [
                                        'success' => true,
                                        'message' => "Unifi reboot command sent for device: " . $device['name'],
                                        'reboot initiated'
                                    ];
                                } else {
                                    return [
                                        'success' => false,
                                        'message' => "Failed to send Unifi reboot command (HTTP {$httpCode})"
                                    ];
                                }
                            }
                        }
                    }
                }
            }
        }

        return [
            'success' => false,
            'message' => "Could not find device with IP {$targetIp} on Unifi"
        ];

    } catch (Exception $e) {
        return [
            'success' => false,
            'message' => 'Unifi API Error: ' . $e->getMessage()
        ];
    }
}

// Process request
$result = null;

// Try MikroTik first
$result = rebootMikroTik($config['mikrotik_ip'], $config['mikrotik_token'], $ip);

// If MikroTik failed, try Unifi
if (!$result['success']) {
    $result = rebootUnifi(
        $config['unifi_ip'],
        'admin',
        'YOUR_UNIFI_PASSWORD',
        $ip
    );
}

echo json_encode($result);