<?php
session_start();
require_once 'config/DatabaseConnection.php';

header('Content-Type: application/json');

// Check if the user is currently logged in
if (!isset($_SESSION['user_id'])) {
    echo json_encode(['status' => 'error', 'message' => 'Please log in to view the schedule.']);
    exit();
}

$owner_id = $_SESSION['user_id'];
$date = isset($_GET['date']) ? $_GET['date'] : date('Y-m-d');

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // STEP 1: Fetch courts and operating hours belonging to the logged-in venue owner
    // Added v.opening_time and v.closing_time to the SELECT statement
    $stmtCourts = $conn->prepare("
        SELECT c.court_id, c.court_name, v.name AS venue_name, v.opening_time, v.closing_time 
        FROM courts c
        JOIN venues v ON c.venue_id = v.venue_id 
        WHERE v.owner_id = :owner_id 
    ");
    
    $stmtCourts->execute(['owner_id' => $owner_id]);
    $courts = $stmtCourts->fetchAll(PDO::FETCH_ASSOC);

    // If the user does not own any courts, return an empty array
    if (count($courts) === 0) {
        echo json_encode(['status' => 'success', 'date' => $date, 'data' => []]);
        exit();
    }

    // STEP 2: Fetch active bookings for these specific courts on the selected date
    $court_ids = array_column($courts, 'court_id');
    $inQuery = implode(',', array_fill(0, count($court_ids), '?'));
    
    $queryBookings = "
        SELECT court_id, start_time, end_time, status 
        FROM bookings 
        WHERE court_id IN ($inQuery) 
          AND booking_date = ? 
          AND status != 'cancelled'
    ";
    
    $params = array_merge($court_ids, [$date]);
    $stmtBookings = $conn->prepare($queryBookings);
    $stmtBookings->execute($params);
    $bookings = $stmtBookings->fetchAll(PDO::FETCH_ASSOC);

    // STEP 3: Format the data into an organized matrix structure for the frontend UI
    $result = [];
    foreach ($courts as $c) {
        $courtData = [
            'court_id' => $c['court_id'],
            'court_name' => $c['court_name'],
            'venue_name' => $c['venue_name'],
            // Extract only the HH:MM portion from the time string (e.g., "09:00")
            'opening_time' => substr($c['opening_time'], 0, 5),
            'closing_time' => substr($c['closing_time'], 0, 5),
            'booked_slots' => []
        ];

        foreach ($bookings as $b) {
            if ($b['court_id'] == $c['court_id']) {
                $courtData['booked_slots'][] = [
                    'start_time' => substr($b['start_time'], 0, 5),
                    'end_time' => substr($b['end_time'], 0, 5),
                    'status' => $b['status']
                ];
            }
        }
        $result[] = $courtData;
    }

    // Return the successful JSON response to the frontend
    echo json_encode(['status' => 'success', 'date' => $date, 'data' => $result]);

} catch (Exception $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
}
?>