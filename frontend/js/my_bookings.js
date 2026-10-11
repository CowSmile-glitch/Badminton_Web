document.addEventListener("DOMContentLoaded", function() {
    const bookingList = document.getElementById('bookingList');

    function loadBookings() {
        if (!bookingList) return;
        
        bookingList.innerHTML = '<div style="text-align:center; padding: 20px;"><i class="fa-solid fa-spinner fa-spin"></i> Loading...</div>';

        fetch('../backend/get_my_bookings.php')
        .then(response => response.json())
        .then(data => {
            if (data.status === 'success') {
                const bookings = data.data;
                bookingList.innerHTML = ''; 

                if (bookings.length === 0) {
                    bookingList.innerHTML = `
                        <div class="empty-history">
                            <i class="fa-solid fa-calendar-xmark"></i>
                            <h3 style="color: #555;">No Bookings Found</h3>
                            <p style="color: #999; margin-bottom: 20px;">You haven't booked any badminton courts yet.</p>
                            <a href="venues.html" class="btn btn-outline">Find Courts Now</a>
                        </div>
                    `;
                    return;
                }

                
                const currentDateTime = new Date(); 
                
                bookings.forEach(b => {
                    
                    const bookingEndDateTime = new Date(`${b.booking_date}T${b.end_time}`);
                    
                   
                    if (b.status !== 'cancelled' && currentDateTime > bookingEndDateTime) {
                        b.status = 'completed';
                    }
                });
                

               
                bookings.sort((a, b) => {
                    
                    const getWeight = (status) => {
                        if (status === 'cancelled') return 2;
                        if (status === 'completed') return 1;
                        return 0; 
                    };
                    
                    const weightA = getWeight(a.status);
                    const weightB = getWeight(b.status);
                    
                    
                    if (weightA !== weightB) {
                        return weightA - weightB;
                    }
                    
                    
                    const timeA = new Date(`${a.booking_date}T${a.start_time}`).getTime();
                    const timeB = new Date(`${b.booking_date}T${b.start_time}`).getTime();
                    return timeB - timeA;
                });
                

                bookings.forEach(b => {
                    const dateObj = new Date(b.booking_date);
                    const formattedDate = dateObj.toLocaleDateString('en-GB'); 
                    
                    const startTime = b.start_time.substring(0, 5);
                    const endTime = b.end_time.substring(0, 5);

                    const startDateTime = new Date(`1970-01-01T${b.start_time}`);
                    const endDateTime = new Date(`1970-01-01T${b.end_time}`);
                    const durationInHours = (endDateTime - startDateTime) / (1000 * 60 * 60);
                    
                    const hourText = durationInHours === 1 ? 'hour' : 'hours';
                    const durationDisplay = `<span style="font-weight: 600; color: #333; margin-left: 5px;">(${durationInHours} ${hourText})</span>`;

                    const formattedPrice = parseFloat(b.total_price).toLocaleString('vi-VN') + ' VND';

                    let statusClass = '';
                    switch (b.status) {
                        case 'pending': statusClass = 'status-pending'; break;
                        case 'confirmed': statusClass = 'status-confirmed'; break;
                        case 'completed': statusClass = 'status-completed'; break; 
                        case 'cancelled': statusClass = 'status-cancelled'; break;
                    }

                    const currentBookingId = b.booking_id;

                    
                    let cancelBtnHTML = '';
                    if (b.status === 'pending' || b.status === 'confirmed') {
                        cancelBtnHTML = `
                            <button class="btn-cancel-booking" data-id="${currentBookingId}" style="margin-top: 15px; background-color: #dc3545; color: white; border: none; padding: 8px 15px; border-radius: 5px; cursor: pointer; font-weight: bold; font-size: 13px; transition: 0.2s;">
                                <i class="fa-solid fa-xmark"></i> Cancel Booking
                            </button>
                        `;
                    }

                    const cardHTML = `
                        <div class="booking-card" style="padding-bottom: 15px;">
                            <div class="b-info">
                                <div class="b-title">${b.venue_name || 'Court Booker'}</div>
                                <div class="b-court">Court: ${b.court_name || 'N/A'}</div>
                                <div class="b-datetime">
                                    <span><i class="fa-regular fa-calendar"></i> ${formattedDate}</span>
                                    <span><i class="fa-regular fa-clock"></i> ${startTime} - ${endTime} ${durationDisplay}</span>
                                </div>
                                ${cancelBtnHTML}
                            </div>
                            <div class="b-status-section">
                                <div class="b-price">${formattedPrice}</div>
                                <div class="status-badge ${statusClass}" style="text-transform: capitalize;">${b.status}</div>
                            </div>
                        </div>
                    `;
                    
                    bookingList.insertAdjacentHTML('beforeend', cardHTML);
                });
            } else {
                bookingList.innerHTML = `<p class="text-danger" style="text-align: center;">Error: ${data.message}</p>`;
            }
        })
        .catch(error => {
            console.error('Error fetching booking history:', error);
            bookingList.innerHTML = '<p class="text-danger" style="text-align: center;">A network error occurred. Please try again.</p>';
        });
    }

    loadBookings();

    
    if (bookingList) {
        bookingList.addEventListener('click', function(e) {
            const cancelBtn = e.target.closest('.btn-cancel-booking');
            
            if (cancelBtn) {
                const bookingId = cancelBtn.getAttribute('data-id');
                
                const isConfirmed = confirm("Are you sure you want to cancel this booking? The time slots will be released for others to book.");
                
                if (isConfirmed) {
                    const originalHTML = cancelBtn.innerHTML;
                    cancelBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Canceling...';
                    cancelBtn.disabled = true;

                    fetch('../backend/cancel_booking.php', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: `booking_id=${bookingId}`
                    })
                    .then(response => response.json())
                    .then(data => {
                        if (data.status === 'success') {
                            alert("Booking cancelled successfully!");
                            loadBookings(); 
                        } else {
                            alert("Failed to cancel: " + data.message);
                            cancelBtn.innerHTML = originalHTML;
                            cancelBtn.disabled = false;
                        }
                    })
                    .catch(error => {
                        console.error('Error canceling booking:', error);
                        alert("Network error occurred.");
                        cancelBtn.innerHTML = originalHTML;
                        cancelBtn.disabled = false;
                    });
                }
            }
        });
    }
});