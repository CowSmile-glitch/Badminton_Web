<?php
session_start();
date_default_timezone_set('Asia/Ho_Chi_Minh');
require_once 'config/DatabaseConnection.php';

header('Content-Type: application/json');

// Ensure user is logged in
if (!isset($_SESSION['user_id'])) {
    echo json_encode(['status' => 'error', 'message' => 'Please log in to submit a review.']);
    exit();
}

$userId = (int)$_SESSION['user_id'];
$reviewId = isset($_POST['review_id']) && is_numeric($_POST['review_id']) ? (int)$_POST['review_id'] : null;
$venueId = isset($_POST['venue_id']) && is_numeric($_POST['venue_id']) ? (int)$_POST['venue_id'] : null;
$rating = isset($_POST['rating']) ? (int)$_POST['rating'] : 0;
$comment = isset($_POST['comment']) ? trim($_POST['comment']) : '';
$removeImage = isset($_POST['remove_image']) && $_POST['remove_image'] === '1';

// Validate star rating
if ($rating < 1 || $rating > 5) {
    echo json_encode(['status' => 'error', 'message' => 'Please select a star rating between 1 and 5.']);
    exit();
}

// Helper function to handle optional image upload
function handleImageUpload($userId) {
    if (!isset($_FILES['review_image']) || $_FILES['review_image']['error'] === UPLOAD_ERR_NO_FILE) {
        return ['uploaded' => false, 'path' => null];
    }

    if ($_FILES['review_image']['error'] !== UPLOAD_ERR_OK) {
        return ['error' => 'File upload failed. Please try again.'];
    }

    $maxSize = 5 * 1024 * 1024; // 5MB limit
    if ($_FILES['review_image']['size'] > $maxSize) {
        return ['error' => 'Image size must not exceed 5MB.'];
    }

    $allowedExts = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
    $ext = strtolower(pathinfo($_FILES['review_image']['name'], PATHINFO_EXTENSION));
    if (!in_array($ext, $allowedExts, true)) {
        return ['error' => 'Only JPG, PNG, WEBP, and GIF images are allowed.'];
    }

    // Verify image MIME integrity
    if (@getimagesize($_FILES['review_image']['tmp_name']) === false) {
        return ['error' => 'Uploaded file is not a valid image.'];
    }

    $uploadDir = '../uploads/reviews/';
    if (!is_dir($uploadDir)) {
        mkdir($uploadDir, 0777, true);
    }

    $fileName = 'review_' . $userId . '_' . time() . '_' . bin2hex(random_bytes(3)) . '.' . $ext;
    $targetPath = $uploadDir . $fileName;

    if (!move_uploaded_file($_FILES['review_image']['tmp_name'], $targetPath)) {
        return ['error' => 'Unable to save uploaded image.'];
    }

    return ['uploaded' => true, 'path' => 'uploads/reviews/' . $fileName];
}

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // =========================================================================
    // MODE 1: UPDATE EXISTING REVIEW (Author only)
    // =========================================================================
    if ($reviewId) {
        $stmtCheck = $conn->prepare("SELECT review_id, customer_id, image_url FROM reviews WHERE review_id = :review_id");
        $stmtCheck->execute(['review_id' => $reviewId]);
        $existing = $stmtCheck->fetch(PDO::FETCH_ASSOC);

        if (!$existing) {
            echo json_encode(['status' => 'error', 'message' => 'Review not found.']);
            exit();
        }

        if ((int)$existing['customer_id'] !== $userId) {
            echo json_encode(['status' => 'error', 'message' => 'You can only edit your own review.']);
            exit();
        }

        $uploadResult = handleImageUpload($userId);
        if (isset($uploadResult['error'])) {
            echo json_encode(['status' => 'error', 'message' => $uploadResult['error']]);
            exit();
        }

        $finalImagePath = $existing['image_url'];

        // Replace or remove previous image file on disk if needed
        if ($uploadResult['uploaded']) {
            if (!empty($existing['image_url']) && file_exists('../' . $existing['image_url'])) {
                @unlink('../' . $existing['image_url']);
            }
            $finalImagePath = $uploadResult['path'];
        } elseif ($removeImage) {
            if (!empty($existing['image_url']) && file_exists('../' . $existing['image_url'])) {
                @unlink('../' . $existing['image_url']);
            }
            $finalImagePath = null;
        }

        $stmtUpdate = $conn->prepare("
            UPDATE reviews 
            SET rating = :rating, comment = :comment, image_url = :image_url
            WHERE review_id = :review_id AND customer_id = :customer_id
        ");
        $stmtUpdate->execute([
            'rating' => $rating,
            'comment' => $comment,
            'image_url' => $finalImagePath,
            'review_id' => $reviewId,
            'customer_id' => $userId
        ]);

        echo json_encode(['status' => 'success', 'message' => 'Review updated successfully!']);
        exit();
    }

    // =========================================================================
    // MODE 2: CREATE NEW REVIEW (Eligible customers only)
    // =========================================================================
    if (!$venueId) {
        echo json_encode(['status' => 'error', 'message' => 'Venue ID is required.']);
        exit();
    }

    // Prevent venue owner from reviewing their own venue
    $stmtVenue = $conn->prepare("SELECT owner_id FROM venues WHERE venue_id = :venue_id");
    $stmtVenue->execute(['venue_id' => $venueId]);
    $venue = $stmtVenue->fetch(PDO::FETCH_ASSOC);

    if (!$venue) {
        echo json_encode(['status' => 'error', 'message' => 'Venue not found.']);
        exit();
    }
    if ((int)$venue['owner_id'] === $userId) {
        echo json_encode(['status' => 'error', 'message' => 'Venue owners cannot review their own venue.']);
        exit();
    }

    // Verify customer has completed a booked slot at this venue
    $now = date('Y-m-d H:i:s');
    $stmtEligible = $conn->prepare("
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
    $stmtEligible->execute([
        'user_id' => $userId,
        'venue_id' => $venueId,
        'now' => $now
    ]);

    if ((int)$stmtEligible->fetchColumn() === 0) {
        echo json_encode(['status' => 'error', 'message' => 'You can only review this venue after completing a booked session.']);
        exit();
    }

    // Prevent duplicate reviews by the same customer for the same venue
    $stmtDup = $conn->prepare("SELECT COUNT(*) FROM reviews WHERE venue_id = :venue_id AND customer_id = :user_id");
    $stmtDup->execute(['venue_id' => $venueId, 'user_id' => $userId]);
    if ((int)$stmtDup->fetchColumn() > 0) {
        echo json_encode(['status' => 'error', 'message' => 'You have already reviewed this venue. You can edit your existing review instead.']);
        exit();
    }

    $uploadResult = handleImageUpload($userId);
    if (isset($uploadResult['error'])) {
        echo json_encode(['status' => 'error', 'message' => $uploadResult['error']]);
        exit();
    }

    $stmtInsert = $conn->prepare("
        INSERT INTO reviews (venue_id, customer_id, rating, comment, image_url, created_at)
        VALUES (:venue_id, :customer_id, :rating, :comment, :image_url, NOW())
    ");
    $stmtInsert->execute([
        'venue_id' => $venueId,
        'customer_id' => $userId,
        'rating' => $rating,
        'comment' => $comment,
        'image_url' => $uploadResult['path']
    ]);

    echo json_encode(['status' => 'success', 'message' => 'Thank you! Your review has been posted.']);

} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
}
?>