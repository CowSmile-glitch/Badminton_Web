document.addEventListener("DOMContentLoaded", function() {
    const tableBody = document.getElementById('dailyBookingsTableBody');
    const tableFoot = document.getElementById('dailyBookingsTableFoot');
    const dateBadge = document.getElementById('dailyBookingsDateLabel');

    if (!tableBody) return;

    const dateInput = document.querySelector('input[type="date"]');
    let lastLoadedDate = '';

    function escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function getTodayLocalISO() {
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
    }

    function formatDisplayDate(isoDate) {
        if (!isoDate || !isoDate.includes('-')) return isoDate || '--/--/----';
        const [y, m, d] = isoDate.split('-');
        return `${d}/${m}/${y}`;
    }

    function formatHours(hours) {
        const num = Number(hours) || 0;
        const cleanNum = Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, '');
        return `${cleanNum} ${num === 1 ? 'hr' : 'hrs'}`;
    }

    function formatVND(amount) {
        return new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0)) + ' ₫';
    }

    function loadDailyBookings(selectedDate) {
        const queryDate = selectedDate || getTodayLocalISO();
        lastLoadedDate = queryDate;

        if (dateBadge) {
            dateBadge.textContent = formatDisplayDate(queryDate);
        }

        tableBody.innerHTML = `
            <tr>
                <td colspan="4" class="daily-empty-row">
                    <i class="fa-solid fa-spinner fa-spin"></i> Loading bookings...
                </td>
            </tr>
        `;
        if (tableFoot) tableFoot.innerHTML = '';

        fetch(`../backend/get_daily_bookings_list.php?date=${encodeURIComponent(queryDate)}`)
            .then(response => response.json())
            .then(res => {
                if (res.status !== 'success') {
                    tableBody.innerHTML = `
                        <tr>
                            <td colspan="4" class="daily-empty-row" style="color: #dc2626 !important;">
                                ${escapeHtml(res.message || 'Unable to load daily bookings.')}
                            </td>
                        </tr>
                    `;
                    return;
                }

                const bookings = res.data || [];

                if (bookings.length === 0) {
                    tableBody.innerHTML = `
                        <tr>
                            <td colspan="4" class="daily-empty-row">No bookings for this date</td>
                        </tr>
                    `;
                    if (tableFoot) tableFoot.innerHTML = '';
                    return;
                }

                tableBody.innerHTML = bookings.map(item => `
                    <tr>
                        <td class="customer-name-cell">${escapeHtml(item.customer_name)}</td>
                        <td class="booking-slots-cell">${escapeHtml(item.booking_details)}</td>
                        <td><strong>${formatHours(item.total_hours)}</strong></td>
                        <td class="booking-amount-cell">${formatVND(item.total_amount)}</td>
                    </tr>
                `).join('');

                if (tableFoot && res.summary) {
                    const count = res.summary.total_customers;
                    const customerLabel = count === 1 ? 'player' : 'players';
                    tableFoot.innerHTML = `
                        <tr>
                            <td colspan="2">Daily Total (${count} ${customerLabel})</td>
                            <td>${formatHours(res.summary.total_hours)}</td>
                            <td class="booking-amount-cell">${formatVND(res.summary.total_amount)}</td>
                        </tr>
                    `;
                }
            })
            .catch(err => {
                console.error('Error loading daily bookings summary:', err);
                tableBody.innerHTML = `
                    <tr>
                        <td colspan="4" class="daily-empty-row" style="color: #dc2626 !important;">
                            Network error while loading bookings.
                        </td>
                    </tr>
                `;
            });
    }

    if (dateInput) {
        dateInput.addEventListener('change', function() {
            loadDailyBookings(this.value);
        });
    }

    // Load immediately, then re-sync once if the existing schedule script sets a default date right after load
    const initialDate = (dateInput && dateInput.value) ? dateInput.value : getTodayLocalISO();
    loadDailyBookings(initialDate);

    setTimeout(() => {
        if (dateInput && dateInput.value && dateInput.value !== lastLoadedDate) {
            loadDailyBookings(dateInput.value);
        }
    }, 300);
});