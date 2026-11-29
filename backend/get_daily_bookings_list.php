<?php
session_start();
date_default_timezone_set('Asia/Ho_Chi_Minh');

require_once 'config/DatabaseConnection.php';
header('Content-Type: application/json');

// 1. Verify login session
if (!isset($_SESSION['user_id'])) {
    http_response_code(401);
    echo json_encode(['status' => 'error', 'message' => 'Unauthorized. Please log in first.']);
    exit();
}

$userId = (int)$_SESSION['user_id'];
$selectedDate = $_GET['date'] ?? date('Y-m-d');

$dateObj = DateTime::createFromFormat('Y-m-d', $selectedDate);
if (!$dateObj || $dateObj->format('Y-m-d') !== $selectedDate) {
    $selectedDate = date('Y-m-d');
}

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // 2. Verify Owner/Admin role
    $stmtRole = $conn->prepare("SELECT role_id FROM users WHERE user_id = :user_id LIMIT 1");
    $stmtRole->execute(['user_id' => $userId]);
    $roleId = (int)$stmtRole->fetchColumn();

    if (!in_array($roleId, [2, 3], true)) {
        http_response_code(403);
        echo json_encode(['status' => 'error', 'message' => 'Access denied. Owners only.']);
        exit();
    }

    // 3. Auto-detect column names to prevent schema mismatch
    $venueCols = $conn->query("SHOW COLUMNS FROM venues")->fetchAll(PDO::FETCH_COLUMN);
    $ownerCol = in_array('owner_id', $venueCols, true) ? 'owner_id' : 'user_id';

    $bookingCols = $conn->query("SHOW COLUMNS FROM bookings")->fetchAll(PDO::FETCH_COLUMN);
    $bookingUserCol = in_array('user_id', $bookingCols, true)
        ? 'user_id'
        : (in_array('customer_id', $bookingCols, true) ? 'customer_id' : 'user_id');

    $userCols = $conn->query("SHOW COLUMNS FROM users")->fetchAll(PDO::FETCH_COLUMN);
    $nameCol = in_array('full_name', $userCols, true)
        ? 'full_name'
        : (in_array('name', $userCols, true) ? 'name' : 'username');

    // 4. Verify this owner has at least one venue
    $stmtCheckVenue = $conn->prepare("SELECT COUNT(*) FROM venues WHERE `{$ownerCol}` = :owner_id");
    $stmtCheckVenue->execute(['owner_id' => $userId]);
    if ((int)$stmtCheckVenue->fetchColumn() === 0) {
        echo json_encode(['status' => 'error', 'message' => 'No venue found for this owner account.']);
        exit();
    }

    // 5. Fetch daily bookings across all courts owned by this owner (LEFT JOIN keeps every active booking)
    $sql = "
        SELECT
            COALESCE(b.`{$bookingUserCol}`, 0) AS customer_id,
            COALESCE(
                NULLIF(TRIM(u.`{$nameCol}`), ''),
                CONCAT('Customer #', COALESCE(b.`{$bookingUserCol}`, 0))
            ) AS customer_name,
            COALESCE(SUM(TIME_TO_SEC(TIMEDIFF(b.end_time, b.start_time)) / 3600), 0) AS total_hours,
            COALESCE(SUM(b.total_price), 0) AS total_amount,
            GROUP_CONCAT(
                CONCAT(c.court_name, ' (', TIME_FORMAT(b.start_time, '%H:%i'), ' - ', TIME_FORMAT(b.end_time, '%H:%i'), ')')
                ORDER BY c.court_id ASC, b.start_time ASC
                SEPARATOR ' | '
            ) AS booking_details
        FROM bookings b
        INNER JOIN courts c ON b.court_id = c.court_id
        INNER JOIN venues v ON c.venue_id = v.venue_id
        LEFT JOIN users u ON b.`{$bookingUserCol}` = u.user_id
        WHERE v.`{$ownerCol}` = :owner_id
          AND DATE(b.booking_date) = :booking_date
          AND LOWER(COALESCE(b.status, '')) NOT IN ('cancelled', 'canceled')
        GROUP BY b.`{$bookingUserCol}`, u.`{$nameCol}`
        ORDER BY MIN(b.start_time) ASC
    ";

    $stmtBookings = $conn->prepare($sql);
    $stmtBookings->execute([
        'owner_id'     => $userId,
        'booking_date' => $selectedDate
    ]);

    $rows = $stmtBookings->fetchAll(PDO::FETCH_ASSOC);

    $dayTotalHours = 0;
    $dayTotalAmount = 0;

    foreach ($rows as &$row) {
        $row['total_hours'] = round((float)$row['total_hours'], 2);
        $row['total_amount'] = round((float)$row['total_amount'], 0);
        $dayTotalHours += $row['total_hours'];
        $dayTotalAmount += $row['total_amount'];
    }
    unset($row);

    echo json_encode([
        'status' => 'success',
        'date'   => $selectedDate,
        'summary' => [
            'total_customers' => count($rows),
            'total_hours'     => round($dayTotalHours, 2),
            'total_amount'    => round($dayTotalAmount, 0)
        ],
        'data' => $rows
    ]);

} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
}
?>