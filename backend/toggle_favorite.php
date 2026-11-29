<?php
session_start();
require_once 'config/DatabaseConnection.php';

header('Content-Type: application/json');

// 1. Check if the user is logged in
if (!isset($_SESSION['user_id'])) {
    echo json_encode(['status' => 'error', 'message' => 'Please log in to save your favorite venues!']);
    exit();
}

$userId = (int)$_SESSION['user_id'];
$venueId = isset($_POST['venue_id']) && is_numeric($_POST['venue_id']) ? (int)$_POST['venue_id'] : null;

if (!$venueId || $venueId <= 0) {
    echo json_encode(['status' => 'error', 'message' => 'Invalid venue ID.']);
    exit();
}

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // 2. Verify that the venue exists before toggling favorite status
    $venueStmt = $conn->prepare("SELECT COUNT(*) FROM venues WHERE venue_id = :venue_id");
    $venueStmt->execute(['venue_id' => $venueId]);
    if ((int)$venueStmt->fetchColumn() === 0) {
        echo json_encode(['status' => 'error', 'message' => 'Venue not found.']);
        exit();
    }

    // 3. Check if this venue is already favorited by the user
    $checkStmt = $conn->prepare("SELECT COUNT(*) FROM favorite_venues WHERE user_id = :user_id AND venue_id = :venue_id");
    $checkStmt->execute(['user_id' => $userId, 'venue_id' => $venueId]);
    $isFavorited = ((int)$checkStmt->fetchColumn() > 0);

    if ($isFavorited) {
        // 4a. If it exists, remove it (Unlike)
        $deleteStmt = $conn->prepare("DELETE FROM favorite_venues WHERE user_id = :user_id AND venue_id = :venue_id");
        $deleteStmt->execute(['user_id' => $userId, 'venue_id' => $venueId]);

        echo json_encode(['status' => 'success', 'action' => 'removed', 'message' => 'Removed from favorites.']);
    } else {
        // 4b. If it does not exist, add it (Like)
        $insertStmt = $conn->prepare("INSERT INTO favorite_venues (user_id, venue_id) VALUES (:user_id, :venue_id)");
        $insertStmt->execute(['user_id' => $userId, 'venue_id' => $venueId]);

        echo json_encode(['status' => 'success', 'action' => 'added', 'message' => 'Added to favorites.']);
    }

} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database Error: ' . $e->getMessage()]);
}
?>