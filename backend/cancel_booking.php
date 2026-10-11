<?php
session_start();
require_once 'config/DatabaseConnection.php';

header('Content-Type: application/json');

if (!isset($_SESSION['user_id'])) {
    echo json_encode(['status' => 'error', 'message' => 'Please log in first.']);
    exit();
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['booking_id'])) {
    $booking_id = (int)$_POST['booking_id'];
    $customer_id = $_SESSION['user_id'];

    try {
        $db = new DatabaseConnection();
        $conn = $db->getConnection();
        
        
        $stmtGet = $conn->prepare("SELECT created_at, booking_date, court_id FROM bookings WHERE booking_id = :booking_id AND customer_id = :customer_id");
        $stmtGet->execute([
            'booking_id' => $booking_id,
            'customer_id' => $customer_id
        ]);
        $booking = $stmtGet->fetch(PDO::FETCH_ASSOC);

        if ($booking) {
            $created_at = $booking['created_at'];
            $booking_date = $booking['booking_date'];
            $court_id = $booking['court_id'];

            
            $stmtUpdate = $conn->prepare("
                UPDATE bookings 
                SET status = 'cancelled' 
                WHERE customer_id = :customer_id 
                  AND created_at = :created_at 
                  AND booking_date = :booking_date 
                  AND court_id = :court_id
            ");
            
            $stmtUpdate->execute([
                'customer_id' => $customer_id,
                'created_at' => $created_at,
                'booking_date' => $booking_date,
                'court_id' => $court_id
            ]);

            if ($stmtUpdate->rowCount() > 0) {
                echo json_encode(['status' => 'success', 'message' => 'Toàn bộ khoảng thời gian đặt sân đã được hủy và nhả trống.']);
            } else {
                echo json_encode(['status' => 'error', 'message' => 'Không thể hủy sân, vui lòng thử lại.']);
            }
        } else {
            echo json_encode(['status' => 'error', 'message' => 'Không tìm thấy thông tin đặt sân hoặc bạn không có quyền hủy.']);
        }
    } catch (Exception $e) {
        echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
    }
} else {
    echo json_encode(['status' => 'error', 'message' => 'Invalid request.']);
}
?>