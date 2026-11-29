<?php
session_start();
date_default_timezone_set('Asia/Ho_Chi_Minh');

require_once 'config/DatabaseConnection.php';
header('Content-Type: application/json');

// 1. Check login session
if (!isset($_SESSION['user_id'])) {
    http_response_code(401);
    echo json_encode(['status' => 'error', 'message' => 'Unauthorized. Please log in first.']);
    exit();
}

$userId = (int)$_SESSION['user_id'];
$period = $_GET['period'] ?? 'month'; // day | week | month | year
$refDateStr = $_GET['date'] ?? date('Y-m-d');

// Validate period and reference date
$allowedPeriods = ['day', 'week', 'month', 'year'];
if (!in_array($period, $allowedPeriods, true)) {
    $period = 'month';
}

$refDateObj = DateTime::createFromFormat('Y-m-d', $refDateStr);
if (!$refDateObj || $refDateObj->format('Y-m-d') !== $refDateStr) {
    $refDateObj = new DateTime();
    $refDateStr = $refDateObj->format('Y-m-d');
}

// Calculate exact start_date and end_date for the selected period
switch ($period) {
    case 'day':
        $startDate = $refDateStr;
        $endDate = $refDateStr;
        $rangeLabel = $refDateObj->format('d/m/Y');
        break;

    case 'week':
        // ISO-8601 week: Monday (1) to Sunday (7)
        $dayOfWeek = (int)$refDateObj->format('N');
        $startObj = (clone $refDateObj)->modify('-' . ($dayOfWeek - 1) . ' days');
        $endObj = (clone $startObj)->modify('+6 days');
        $startDate = $startObj->format('Y-m-d');
        $endDate = $endObj->format('Y-m-d');
        $rangeLabel = $startObj->format('d/m/Y') . ' - ' . $endObj->format('d/m/Y');
        break;

    case 'year':
        $year = $refDateObj->format('Y');
        $startDate = $year . '-01-01';
        $endDate = $year . '-12-31';
        $rangeLabel = 'Year ' . $year;
        break;

    case 'month':
    default:
        $startDate = $refDateObj->format('Y-m-01');
        $endDate = $refDateObj->format('Y-m-t');
        $rangeLabel = $refDateObj->format('m/Y');
        break;
}

$nowDateTime = date('Y-m-d H:i:s');

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // 2. Verify Owner role (role_id = 2)
    $stmtRole = $conn->prepare("SELECT role_id FROM users WHERE user_id = :user_id LIMIT 1");
    $stmtRole->execute(['user_id' => $userId]);
    $roleId = (int)$stmtRole->fetchColumn();

    if ($roleId !== 2) {
        http_response_code(403);
        echo json_encode(['status' => 'error', 'message' => 'Access denied. Owners only.']);
        exit();
    }

    // 3. Find the venue owned by this Owner
    $stmtVenue = $conn->prepare("
        SELECT venue_id, name, opening_time, closing_time
        FROM venues
        WHERE owner_id = :owner_id
        LIMIT 1
    ");
    $stmtVenue->execute(['owner_id' => $userId]);
    $venue = $stmtVenue->fetch(PDO::FETCH_ASSOC);

    if (!$venue) {
        echo json_encode(['status' => 'error', 'message' => 'No venue found for this owner account.']);
        exit();
    }

    $venueId = (int)$venue['venue_id'];

    // 4. Fetch ALL courts of this venue + completed hours & revenue per court
    // LEFT JOIN guarantees newly added courts appear automatically even with 0 bookings
    $stmtCourts = $conn->prepare("
        SELECT
            c.court_id,
            c.court_name,
            c.status,
            COALESCE(SUM(TIME_TO_SEC(TIMEDIFF(b.end_time, b.start_time)) / 3600), 0) AS total_hours,
            COALESCE(SUM(b.total_price), 0) AS total_revenue,
            COUNT(b.booking_id) AS completed_slots
        FROM courts c
        LEFT JOIN bookings b
            ON c.court_id = b.court_id
            AND b.booking_date BETWEEN :start_date AND :end_date
            AND b.status != 'cancelled'
            AND CONCAT(b.booking_date, ' ', b.end_time) <= :now_dt
        WHERE c.venue_id = :venue_id
        GROUP BY c.court_id, c.court_name, c.status
        ORDER BY c.court_id ASC
    ");
    $stmtCourts->execute([
        'start_date' => $startDate,
        'end_date'   => $endDate,
        'now_dt'     => $nowDateTime,
        'venue_id'   => $venueId
    ]);
    $courtsStats = $stmtCourts->fetchAll(PDO::FETCH_ASSOC);

    $totalRevenue = 0;
    $totalHours = 0;
    $totalSlots = 0;

    foreach ($courtsStats as &$court) {
        $court['court_id'] = (int)$court['court_id'];
        $court['total_hours'] = round((float)$court['total_hours'], 2);
        $court['total_revenue'] = round((float)$court['total_revenue'], 0);
        $court['completed_slots'] = (int)$court['completed_slots'];

        $totalRevenue += $court['total_revenue'];
        $totalHours += $court['total_hours'];
        $totalSlots += $court['completed_slots'];
    }
    unset($court);

    // 5. Build Revenue Timeline data for the Revenue Bar Chart
    $timelineLabels = [];
    $timelineValues = [];

    if ($period === 'day') {
        $openHour = (int)substr($venue['opening_time'] ?? '05:00:00', 0, 2);
        $closeHour = (int)substr($venue['closing_time'] ?? '23:00:00', 0, 2);
        if ($closeHour <= $openHour) {
            $openHour = 5;
            $closeHour = 23;
        }

        $hourlyMap = [];
        for ($h = $openHour; $h < $closeHour; $h++) {
            $hourlyMap[$h] = 0;
        }

        $stmtTimeline = $conn->prepare("
            SELECT HOUR(b.start_time) AS bucket, COALESCE(SUM(b.total_price), 0) AS revenue
            FROM bookings b
            INNER JOIN courts c ON b.court_id = c.court_id
            WHERE c.venue_id = :venue_id
              AND b.booking_date = :start_date
              AND b.status != 'cancelled'
              AND CONCAT(b.booking_date, ' ', b.end_time) <= :now_dt
            GROUP BY HOUR(b.start_time)
            ORDER BY bucket ASC
        ");
        $stmtTimeline->execute([
            'venue_id'   => $venueId,
            'start_date' => $startDate,
            'now_dt'     => $nowDateTime
        ]);

        while ($row = $stmtTimeline->fetch(PDO::FETCH_ASSOC)) {
            $h = (int)$row['bucket'];
            $hourlyMap[$h] = round((float)$row['revenue'], 0);
        }
        ksort($hourlyMap);

        foreach ($hourlyMap as $h => $rev) {
            $timelineLabels[] = sprintf('%02d:00', $h);
            $timelineValues[] = $rev;
        }
    } elseif ($period === 'week') {
        $dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        $dailyMap = [];
        $cursor = new DateTime($startDate);

        for ($i = 0; $i < 7; $i++) {
            $key = $cursor->format('Y-m-d');
            $dailyMap[$key] = [
                'label' => $dayNames[$i] . ' (' . $cursor->format('d/m') . ')',
                'revenue' => 0
            ];
            $cursor->modify('+1 day');
        }

        $stmtTimeline = $conn->prepare("
            SELECT b.booking_date AS bucket, COALESCE(SUM(b.total_price), 0) AS revenue
            FROM bookings b
            INNER JOIN courts c ON b.court_id = c.court_id
            WHERE c.venue_id = :venue_id
              AND b.booking_date BETWEEN :start_date AND :end_date
              AND b.status != 'cancelled'
              AND CONCAT(b.booking_date, ' ', b.end_time) <= :now_dt
            GROUP BY b.booking_date
            ORDER BY b.booking_date ASC
        ");
        $stmtTimeline->execute([
            'venue_id'   => $venueId,
            'start_date' => $startDate,
            'end_date'   => $endDate,
            'now_dt'     => $nowDateTime
        ]);

        while ($row = $stmtTimeline->fetch(PDO::FETCH_ASSOC)) {
            if (isset($dailyMap[$row['bucket']])) {
                $dailyMap[$row['bucket']]['revenue'] = round((float)$row['revenue'], 0);
            }
        }

        foreach ($dailyMap as $item) {
            $timelineLabels[] = $item['label'];
            $timelineValues[] = $item['revenue'];
        }
    } elseif ($period === 'month') {
        $daysInMonth = (int)$refDateObj->format('t');
        $dayMap = [];
        for ($d = 1; $d <= $daysInMonth; $d++) {
            $dayMap[$d] = 0;
        }

        $stmtTimeline = $conn->prepare("
            SELECT DAY(b.booking_date) AS bucket, COALESCE(SUM(b.total_price), 0) AS revenue
            FROM bookings b
            INNER JOIN courts c ON b.court_id = c.court_id
            WHERE c.venue_id = :venue_id
              AND b.booking_date BETWEEN :start_date AND :end_date
              AND b.status != 'cancelled'
              AND CONCAT(b.booking_date, ' ', b.end_time) <= :now_dt
            GROUP BY DAY(b.booking_date)
            ORDER BY bucket ASC
        ");
        $stmtTimeline->execute([
            'venue_id'   => $venueId,
            'start_date' => $startDate,
            'end_date'   => $endDate,
            'now_dt'     => $nowDateTime
        ]);

        while ($row = $stmtTimeline->fetch(PDO::FETCH_ASSOC)) {
            $dayMap[(int)$row['bucket']] = round((float)$row['revenue'], 0);
        }

        foreach ($dayMap as $d => $rev) {
            $timelineLabels[] = (string)$d;
            $timelineValues[] = $rev;
        }
    } else {
        // Year: 12 months
        $monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        $monthMap = array_fill(1, 12, 0);

        $stmtTimeline = $conn->prepare("
            SELECT MONTH(b.booking_date) AS bucket, COALESCE(SUM(b.total_price), 0) AS revenue
            FROM bookings b
            INNER JOIN courts c ON b.court_id = c.court_id
            WHERE c.venue_id = :venue_id
              AND b.booking_date BETWEEN :start_date AND :end_date
              AND b.status != 'cancelled'
              AND CONCAT(b.booking_date, ' ', b.end_time) <= :now_dt
            GROUP BY MONTH(b.booking_date)
            ORDER BY bucket ASC
        ");
        $stmtTimeline->execute([
            'venue_id'   => $venueId,
            'start_date' => $startDate,
            'end_date'   => $endDate,
            'now_dt'     => $nowDateTime
        ]);

        while ($row = $stmtTimeline->fetch(PDO::FETCH_ASSOC)) {
            $monthMap[(int)$row['bucket']] = round((float)$row['revenue'], 0);
        }

        for ($m = 1; $m <= 12; $m++) {
            $timelineLabels[] = $monthNames[$m - 1];
            $timelineValues[] = $monthMap[$m];
        }
    }

    echo json_encode([
        'status' => 'success',
        'venue' => [
            'venue_id' => $venueId,
            'name'     => $venue['name']
        ],
        'filter' => [
            'period'      => $period,
            'date'        => $refDateStr,
            'start_date'  => $startDate,
            'end_date'    => $endDate,
            'range_label' => $rangeLabel
        ],
        'summary' => [
            'total_revenue'   => round($totalRevenue, 0),
            'total_hours'     => round($totalHours, 2),
            'total_courts'    => count($courtsStats),
            'completed_slots' => $totalSlots
        ],
        'revenue_timeline' => [
            'labels' => $timelineLabels,
            'values' => $timelineValues
        ],
        'courts' => $courtsStats
    ]);

} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
}
?>