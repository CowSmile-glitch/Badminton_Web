-- Create Database
CREATE DATABASE IF NOT EXISTS badminton_booking_db;
USE badminton_booking_db;

-- 1. Table: roles
-- Defines the types of users in the system (Admin, Owner, Customer)
CREATE TABLE roles (
    role_id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Unique identifier for the role',
    role_name VARCHAR(50) NOT NULL UNIQUE COMMENT 'Name of the role (e.g., customer, owner, admin)',
    description VARCHAR(255) COMMENT 'Brief description of the role permissions'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. Table: users
-- Stores all accounts including regular customers, court owners, and system admins
CREATE TABLE users (
    user_id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Unique identifier for the user',
    role_id INT NOT NULL COMMENT 'Foreign key referencing roles table',
    full_name VARCHAR(100) NOT NULL COMMENT 'Full name of the user',
    email VARCHAR(100) NOT NULL UNIQUE COMMENT 'User email address for login and notifications',
    password_hash VARCHAR(255) NOT NULL COMMENT 'Encrypted password',
    phone_number VARCHAR(15) COMMENT 'Contact number',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Timestamp when the account was created',
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Timestamp of the last profile update',
    FOREIGN KEY (role_id) REFERENCES roles(role_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Table: venues
-- Represents the physical badminton centers owned by vendors (Owners)
CREATE TABLE venues (
    venue_id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Unique identifier for the venue',
    owner_id INT NOT NULL COMMENT 'Foreign key referencing the user (Owner) who manages this venue',
    name VARCHAR(150) NOT NULL COMMENT 'Name of the badminton center',
    address VARCHAR(255) NOT NULL COMMENT 'Physical location in Can Tho',
    description TEXT COMMENT 'Detailed description of the venue and its facilities',
    opening_time TIME NOT NULL COMMENT 'Daily opening time',
    closing_time TIME NOT NULL COMMENT 'Daily closing time',
    status ENUM('active', 'inactive', 'pending_approval') DEFAULT 'pending_approval' COMMENT 'Current status of the venue on the platform',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Timestamp of registration',
    FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. Table: courts
-- Represents individual playing courts within a specific venue
CREATE TABLE courts (
    court_id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Unique identifier for the court',
    venue_id INT NOT NULL COMMENT 'Foreign key referencing the venue this court belongs to',
    court_name VARCHAR(50) NOT NULL COMMENT 'Name or number of the court (e.g., Court 1, VIP Court)',
    price_per_hour DECIMAL(10, 2) NOT NULL COMMENT 'Standard booking price per hour',
    status ENUM('available', 'maintenance', 'disabled') DEFAULT 'available' COMMENT 'Operational status of the court',
    FOREIGN KEY (venue_id) REFERENCES venues(venue_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. Table: bookings
-- Stores reservation records made by customers
CREATE TABLE bookings (
    booking_id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Unique identifier for the booking',
    customer_id INT NOT NULL COMMENT 'Foreign key referencing the user who made the booking',
    court_id INT NOT NULL COMMENT 'Foreign key referencing the booked court',
    booking_date DATE NOT NULL COMMENT 'The date the court is reserved for',
    start_time TIME NOT NULL COMMENT 'Start time of the reservation',
    end_time TIME NOT NULL COMMENT 'End time of the reservation',
    total_price DECIMAL(10, 2) NOT NULL COMMENT 'Calculated total price for the specific duration',
    status ENUM('pending', 'confirmed', 'cancelled', 'completed') DEFAULT 'pending' COMMENT 'Current status of the reservation',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Timestamp when the booking was made',
    FOREIGN KEY (customer_id) REFERENCES users(user_id) ON DELETE RESTRICT,
    FOREIGN KEY (court_id) REFERENCES courts(court_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6. Table: payments
-- Tracks financial transactions related to bookings
CREATE TABLE payments (
    payment_id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Unique transaction identifier',
    booking_id INT NOT NULL UNIQUE COMMENT 'Foreign key referencing the associated booking',
    amount DECIMAL(10, 2) NOT NULL COMMENT 'Final paid amount',
    payment_method ENUM('cash', 'credit_card', 'e_wallet', 'bank_transfer') NOT NULL COMMENT 'Method used for payment',
    payment_status ENUM('pending', 'success', 'failed', 'refunded') DEFAULT 'pending' COMMENT 'Status of the transaction',
    transaction_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Timestamp of the transaction',
    FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 7. Table: reviews
-- Allows users to rate and review venues
CREATE TABLE reviews (
    review_id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Unique identifier for the review',
    venue_id INT NOT NULL COMMENT 'Foreign key referencing the reviewed venue',
    customer_id INT NOT NULL COMMENT 'Foreign key referencing the user writing the review',
    rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5) COMMENT 'Rating out of 5 stars',
    comment TEXT COMMENT 'Text feedback provided by the customer',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Timestamp when the review was posted',
    FOREIGN KEY (venue_id) REFERENCES venues(venue_id) ON DELETE CASCADE,
    FOREIGN KEY (customer_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;