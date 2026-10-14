document.addEventListener("DOMContentLoaded", function() {
    
    // Select essential DOM elements
    const dateInput = document.getElementById('scheduleDate');
    const tableContainer = document.getElementById('scheduleTableContainer');

    // Default the date picker to the current system date
    const today = new Date().toISOString().split('T')[0];
    dateInput.value = today;

    // Generate continuous 30-minute time blocks (Starting from 07:00 up to 23:30, covering until 24:00)
    const timeLabels = [];
    for (let h = 7; h <= 23; h++) {
        const hour = (h < 10 ? '0' : '') + h;
        timeLabels.push(`${hour}:00`);
        timeLabels.push(`${hour}:30`);
    }

    // =========================================================================
    // SECURITY CHECK: Verify if the user is authorized (Owner or Admin)
    // =========================================================================
    function checkAuthorizationAndLoad() {
        fetch('../backend/check_session.php')
            .then(response => response.json())
            .then(sessionData => {
                if (sessionData.is_logged_in) {
                    const isAuthorized = (sessionData.role_id == 2 || sessionData.role_id == 3);
                    if (isAuthorized) {
                        loadOwnerSchedule(dateInput.value);
                    } else {
                        alert('Access Denied: Only venue owners can view this management page.');
                        window.location.href = 'index.html';
                    }
                } else {
                    window.location.href = 'login.html';
                }
            })
            .catch(error => {
                console.error('Session verification error:', error);
                tableContainer.innerHTML = '<div style="color: red; text-align: center; padding: 20px;">Security check failed. Please refresh.</div>';
            });
    }

    // =========================================================================
    // FUNCTION: Fetch and render the actual schedule data
    // =========================================================================
    function loadOwnerSchedule(date) {
        tableContainer.innerHTML = '<div style="text-align:center; padding: 30px;"><i class="fa-solid fa-spinner fa-spin fa-2x"></i><p>Loading schedule...</p></div>';

        fetch(`../backend/get_owner_schedule.php?date=${date}`)
            .then(response => response.json())
            .then(data => {
                if (data.status === 'success') {
                    renderMatrix(data.data);
                } else {
                    tableContainer.innerHTML = `<div style="color: red; text-align: center; padding: 20px;">Error: ${data.message}</div>`;
                }
            })
            .catch(error => {
                console.error('Fetch schedule error:', error);
                tableContainer.innerHTML = '<div style="color: red; text-align: center; padding: 20px;">Network error while loading schedule.</div>';
            });
    }

    // =========================================================================
    // FUNCTION: Generate the HTML table matrix with operating hours validation
    // =========================================================================
    function renderMatrix(courtsData) {
        if (courtsData.length === 0) {
            tableContainer.innerHTML = '<div style="text-align:center; padding: 30px; color: #666;">You do not manage any active courts in the system yet.</div>';
            return;
        }

        let html = '<div class="table-responsive"><table class="owner-matrix-table">';
        
        // Build the table header row
        html += '<thead><tr><th class="court-row-header">Courts</th>';
        timeLabels.forEach(time => {
            html += `<th>${time}</th>`;
        });
        html += '</tr></thead><tbody>';

        // Iterate through each court to build rows
        courtsData.forEach(court => {
            html += `<tr><td class="court-row-header">${court.venue_name} - ${court.court_name}</td>`;
            
            const bookedTimes = court.booked_slots.map(slot => slot.start_time);
            const openTime = court.opening_time;
            const closeTime = court.closing_time;

            // Generate cells for each time slot horizontally
            timeLabels.forEach(time => {
                // Determine if the current time slot falls outside the venue's operating hours
                const isOutsideOperatingHours = (time < openTime) || (time >= closeTime);
                
                const isBooked = bookedTimes.includes(time);
                
                if (isOutsideOperatingHours) {
                    // Mark as closed (Gray styling)
                    html += `<td class="slot-cell slot-closed" title="Closed"></td>`;
                } else if (isBooked) {
                    // Mark as booked (Red styling)
                    html += `<td class="slot-cell slot-booked" title="Booked">X</td>`;
                } else {
                    // Mark as available (White styling)
                    html += `<td class="slot-cell slot-available"></td>`;
                }
            });

            html += '</tr>';
        });

        html += '</tbody></table></div>';
        
        tableContainer.innerHTML = html;
    }

    // =========================================================================
    // EVENT LISTENER: Reload schedule automatically when the user changes the date
    // =========================================================================
    dateInput.addEventListener('change', function(e) {
        loadOwnerSchedule(e.target.value);
    });

    // Initialize the process when the page first loads
    checkAuthorizationAndLoad();
});