<?php
// API Configuration
return [
    // MikroTik Settings
    'mikrotik' => [
        'ip' => '192.168.1.1',
        'token' => 'YOUR_MIKROTIK_TOKEN',
        'port' => 8728
    ],

    // Unifi Controller Settings
    'unifi' => [
        'ip' => '192.168.1.10',
        'username' => 'admin',
        'password' => 'YOUR_UNIFI_PASSWORD',
        'port' => 8443
    ],

    // AP Configuration (Manual)
    'aps' => [
        '192.168.1.100' => ['location' => 'Main Building', 'site' => 'Main'],
        '192.168.1.101' => ['location' => 'Main Building', 'site' => 'Main'],
        '192.168.1.102' => ['location' => 'Building A', 'site' => 'Building A'],
        '192.168.1.103' => ['location' => 'Main Building', 'site' => 'Main'],
        '192.168.1.104' => ['location' => 'Ground Floor', 'site' => 'Ground Floor'],
        '192.168.1.105' => ['location' => 'Service Building', 'site' => 'Service Building'],
        '192.168.1.106' => ['location' => 'Staff Building', 'site' => 'Staff Building'],
        '192.168.1.107' => ['location' => 'Back Area', 'site' => 'Back Area']
    ],

    // Display Settings
    'polling_interval' => 30000, // 30 seconds
    'show_pending_requests' => true
];