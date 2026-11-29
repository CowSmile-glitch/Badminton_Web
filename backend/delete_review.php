<?php
session_start();
require_once 'config/DatabaseConnection.php';

header('Content-Type: application/json');

if (!isset($_SESSION['user_id'])) {
    echo json_encode(['status' => 'error', 'message' => 'Please log in to delete a review.']);
    exit();
}

$userId = (int)$_SESSION['user_id'];
$reviewId = isset($_POST['review_id']) && is_numeric($_POST['review_id']) ? (int)$_POST['review_id'] : null;

if (!$reviewId) {
    echo json_encode(['status' => 'error', 'message' => 'Invalid review ID.']);
    exit();
}

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // Fetch review along with the venue owner's ID
    $stmt = $conn->prepare("
        SELECT r.review_id, r.customer_id, r.image_url, v.owner_id
        FROM reviews r
        JOIN venues v ON r.venue_id = v.venue_id
        WHERE r.review_id = :review_id
    ");
    $stmt->execute(['review_id' => $reviewId]);
    $review = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$review) {
        echo json_encode(['status' => 'error', 'message' => 'Review not found.']);
        exit();
    }

    // Fetch current user role for admin moderation support
    $stmtRole = $conn->prepare("SELECT role_id FROM users WHERE user_id = :user_id");
    $stmtRole->execute(['user_id' => $userId]);
    $roleId = (int)$stmtRole->fetchColumn();

    $isAuthor = ((int)$review['customer_id'] === $userId);
    $isVenueOwner = ((int)$review['owner_id'] === $userId);
    $isAdmin = ($roleId === 3);

    if (!$isAuthor && !$isVenueOwner && !$isAdmin) {
        echo json_encode(['status' => 'error', 'message' => 'You do not have permission to delete this review.']);
        exit();
    }

    // Delete review record
    $stmtDelete = $conn->prepare("DELETE FROM reviews WHERE review_id = :review_id");
    $stmtDelete->execute(['review_id' => $reviewId]);

    // Remove associated review image file from server storage
    if (!empty($review['image_url']) && file_exists('../' . $review['image_url'])) {
        @unlink('../' . $review['image_url']);
    }

    echo json_encode(['status' => 'success', 'message' => 'Review deleted successfully.']);

} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
}
?>