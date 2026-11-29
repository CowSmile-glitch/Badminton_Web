<?php
session_start();
date_default_timezone_set('Asia/Ho_Chi_Minh');
require_once 'config/DatabaseConnection.php';

header('Content-Type: application/json');

/**
 * Resolve stored user avatar_url to a valid path accessible from frontend/ pages.
 * Returns null if the user has no avatar or the file does not exist on disk.
 */
function resolveAvatarUrl($avatarPath) {
    if (empty($avatarPath)) {
        return null;
    }

    $avatarPath = trim(str_replace('\\', '/', $avatarPath));

    // Keep external URLs or inline base64 images unchanged
    if (preg_match('/^(https?:\/\/|data:image\/)/i', $avatarPath)) {
        return $avatarPath;
    }

    // Remove leading relative prefixes to check actual file location on disk
    $cleanPath = preg_replace('/^(\.\.\/|\.\/|\/)+/', '', $avatarPath);
    if (empty($cleanPath)) {
        return null;
    }

    // Map candidate disk paths (from backend/) to URLs relative to frontend/
    $candidates = [
        '../' . $cleanPath => '../' . $cleanPath,
        '../frontend/' . $cleanPath => $cleanPath,
        './' . $cleanPath => '../backend/' . $cleanPath,
        '../uploads/avatars/' . $cleanPath => '../uploads/avatars/' . $cleanPath,
        '../uploads/' . $cleanPath => '../uploads/' . $cleanPath,
        '../frontend/uploads/avatars/' . $cleanPath => 'uploads/avatars/' . $cleanPath,
        '../frontend/uploads/' . $cleanPath => 'uploads/' . $cleanPath,
        '../frontend/asset/images/' . $cleanPath => 'asset/images/' . $cleanPath,
        './uploads/avatars/' . $cleanPath => '../backend/uploads/avatars/' . $cleanPath,
        './uploads/' . $cleanPath => '../backend/uploads/' . $cleanPath,
    ];

    foreach ($candidates as $diskPath => $frontendUrl) {
        if (is_file($diskPath)) {
            return $frontendUrl;
        }
    }

    return null;
}

$venueId = isset($_GET['venue_id']) && is_numeric($_GET['venue_id']) ? (int)$_GET['venue_id'] : null;
$currentUserId = $_SESSION['user_id'] ?? null;

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // If no venue_id is passed in URL, resolve the venue owned by the logged-in user (My Center mode)
    if (!$venueId) {
        if (!$currentUserId) {
            echo json_encode(['status' => 'error', 'message' => 'Venue ID is required.']);
            exit();
        }
        $stmtOwnVenue = $conn->prepare("SELECT venue_id FROM venues WHERE owner_id = :owner_id LIMIT 1");
        $stmtOwnVenue->execute(['owner_id' => $currentUserId]);
        $ownVenue = $stmtOwnVenue->fetch(PDO::FETCH_ASSOC);

        if (!$ownVenue) {
            echo json_encode(['status' => 'error', 'message' => 'Venue not found.']);
            exit();
        }
        $venueId = (int)$ownVenue['venue_id'];
    }

    // Fetch venue owner information
    $stmtVenue = $conn->prepare("SELECT venue_id, owner_id FROM venues WHERE venue_id = :venue_id");
    $stmtVenue->execute(['venue_id' => $venueId]);
    $venue = $stmtVenue->fetch(PDO::FETCH_ASSOC);

    if (!$venue) {
        echo json_encode(['status' => 'error', 'message' => 'Venue not found.']);
        exit();
    }

    $venueOwnerId = (int)$venue['owner_id'];
    $currentUserRole = null;

    if ($currentUserId) {
        $stmtUser = $conn->prepare("SELECT role_id FROM users WHERE user_id = :user_id");
        $stmtUser->execute(['user_id' => $currentUserId]);
        $userRow = $stmtUser->fetch(PDO::FETCH_ASSOC);
        $currentUserRole = $userRow ? (int)$userRow['role_id'] : null;
    }

    $isVenueOwner = ($currentUserId && ((int)$currentUserId === $venueOwnerId));
    $isAdmin = ($currentUserRole === 3);

    // Check if the logged-in user has completed at least one booking at this venue
    $hasCompletedBooking = false;
    $hasReviewed = false;

    if ($currentUserId && !$isVenueOwner) {
        $now = date('Y-m-d H:i:s');
        $stmtBookingCheck = $conn->prepare("
            SELECT COUNT(*) 
            FROM bookings b
            JOIN courts c ON b.court_id = c.court_id
            WHERE b.customer_id = :user_id
              AND c.venue_id = :venue_id
              AND b.status != 'cancelled'
              AND (
                  b.status = 'completed'
                  OR CONCAT(b.booking_date, ' ', b.end_time) <= :now
              )
        ");
        $stmtBookingCheck->execute([
            'user_id' => $currentUserId,
            'venue_id' => $venueId,
            'now' => $now
        ]);
        $hasCompletedBooking = ((int)$stmtBookingCheck->fetchColumn() > 0);

        // Check if this user has already posted a review for this venue
        $stmtReviewed = $conn->prepare("
            SELECT COUNT(*) FROM reviews 
            WHERE venue_id = :venue_id AND customer_id = :user_id
        ");
        $stmtReviewed->execute([
            'venue_id' => $venueId,
            'user_id' => $currentUserId
        ]);
        $hasReviewed = ((int)$stmtReviewed->fetchColumn() > 0);
    }

    // Fetch all reviews for this venue along with reviewer details
    $stmtReviews = $conn->prepare("
        SELECT 
            r.review_id,
            r.venue_id,
            r.customer_id,
            r.rating,
            r.comment,
            r.image_url,
            r.created_at,
            u.full_name,
            u.avatar_url
        FROM reviews r
        JOIN users u ON r.customer_id = u.user_id
        WHERE r.venue_id = :venue_id
        ORDER BY r.created_at DESC
    ");
    $stmtReviews->execute(['venue_id' => $venueId]);
    $rows = $stmtReviews->fetchAll(PDO::FETCH_ASSOC);

    $totalRating = 0;
    $reviews = [];

    foreach ($rows as $row) {
        $isAuthor = ($currentUserId && (int)$row['customer_id'] === (int)$currentUserId);
        $totalRating += (int)$row['rating'];

        $reviews[] = [
            'review_id' => (int)$row['review_id'],
            'venue_id' => (int)$row['venue_id'],
            'customer_id' => (int)$row['customer_id'],
            'rating' => (int)$row['rating'],
            'comment' => $row['comment'] ?? '',
            'image_url' => $row['image_url'],
            'created_at' => $row['created_at'],
            'full_name' => $row['full_name'],
            'avatar_url' => resolveAvatarUrl($row['avatar_url']),
            'can_edit' => $isAuthor,
            'can_delete' => ($isAuthor || $isVenueOwner || $isAdmin)
        ];
    }

    $totalReviews = count($reviews);
    $averageRating = $totalReviews > 0 ? round($totalRating / $totalReviews, 1) : 0;

    echo json_encode([
        'status' => 'success',
        'venue_id' => $venueId,
        'average_rating' => $averageRating,
        'total_reviews' => $totalReviews,
        'permissions' => [
            'is_logged_in' => (bool)$currentUserId,
            'is_venue_owner' => $isVenueOwner,
            'has_completed_booking' => $hasCompletedBooking,
            'has_reviewed' => $hasReviewed,
            'can_add_review' => ($currentUserId && !$isVenueOwner && $hasCompletedBooking && !$hasReviewed)
        ],
        'data' => $reviews
    ]);

} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
}
?>