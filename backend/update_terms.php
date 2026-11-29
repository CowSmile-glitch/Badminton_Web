<?php
session_start();
require_once 'config/DatabaseConnection.php';

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['status' => 'error', 'message' => 'Invalid request method.']);
    exit();
}

// 1. Verify that the user is logged in
if (!isset($_SESSION['user_id'])) {
    http_response_code(401);
    echo json_encode(['status' => 'error', 'message' => 'Unauthorized. Please log in first.']);
    exit();
}

try {
    $db = new DatabaseConnection();
    $conn = $db->getConnection();

    // 2. Verify Admin role (role_id === 3) directly from the database
    $stmt = $conn->prepare("SELECT role_id FROM users WHERE user_id = :id LIMIT 1");
    $stmt->execute(['id' => $_SESSION['user_id']]);
    $roleId = (int)$stmt->fetchColumn();

    if ($roleId !== 3) {
        http_response_code(403);
        echo json_encode(['status' => 'error', 'message' => 'Access denied. Only administrators can update terms.']);
        exit();
    }

    // 3. Save updated terms content
    $content = isset($_POST['terms_content']) ? $_POST['terms_content'] : '';
    $file_path = 'terms.txt';

    if (file_put_contents($file_path, $content) !== false) {
        echo json_encode(['status' => 'success', 'message' => 'Terms updated successfully.']);
    } else {
        echo json_encode(['status' => 'error', 'message' => 'Failed to save terms. Please check folder permissions.']);
    }
} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]);
}
?>