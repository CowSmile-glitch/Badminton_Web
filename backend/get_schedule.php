<?php
session_start();
require_once 'config/DatabaseConnection.php';
header('Content-Type: application/json');

$venueId = $_GET['venue_id'] ?? null;
$date = $_GET['date'] ?? date('Y-m-d');

if (!$venueId) {
    echo json_encode(['status' => 'error', 'message' => 'Venue ID is required.']);
    exit();
}

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // STEP 1: Fetch courts and operational hours for the selected venue
    // Added v.opening_time and v.closing_time to synchronize with the frontend matrix
    $stmtCourts = $conn->prepare("
        SELECT c.court_id, c.court_name, c.price_per_hour, v.opening_time, v.closing_time 
        FROM courts c
        JOIN venues v ON c.venue_id = v.venue_id
        WHERE c.venue_id = :venue_id
    ");
    $stmtCourts->execute(['venue_id' => $venueId]);
    $courts = $stmtCourts->fetchAll(PDO::FETCH_ASSOC);

    // STEP 2: Fetch existing active bookings to prevent double booking on the UI
    $stmtBookings = $conn->prepare("
        SELECT court_id, start_time 
        FROM bookings 
        WHERE booking_date = :booking_date 
          AND status != 'cancelled'
    ");
    $stmtBookings->execute(['booking_date' => $date]);
    
    $booked_slots = [];
    while ($row = $stmtBookings->fetch(PDO::FETCH_ASSOC)) {
        // Extract only the HH:MM format (e.g., "09:00") for exact matching in JavaScript
        $timeFormatted = substr($row['start_time'], 0, 5);
        $booked_slots[] = $row['court_id'] . '_' . $timeFormatted;
    }

    // Return successfully combined data to the frontend
    echo json_encode([
        'status' => 'success', 
        'courts' => $courts, 
        'booked_slots' => $booked_slots
    ]);

} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
}
?>