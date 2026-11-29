document.addEventListener("DOMContentLoaded", function() {
    const periodTabs = document.getElementById('periodTabs');
    const dateInput = document.getElementById('statsDateInput');
    const alertBox = document.getElementById('statsAlert');
    const subtitle = document.getElementById('statsSubtitle');

    const kpiRangeLabel = document.getElementById('kpiRangeLabel');
    const kpiTotalRevenue = document.getElementById('kpiTotalRevenue');
    const kpiTotalHours = document.getElementById('kpiTotalHours');
    const kpiTotalCourts = document.getElementById('kpiTotalCourts');

    const revenueChartTitle = document.getElementById('revenueChartTitle');
    const revenueChartRange = document.getElementById('revenueChartRange');
    const courtBreakdownBody = document.getElementById('courtBreakdownBody');

    let currentPeriod = 'month';
    let revenueChartInstance = null;
    let courtHoursChartInstance = null;

    // Set default date picker to today (local time)
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    dateInput.value = `${yyyy}-${mm}-${dd}`;

    function formatVND(amount) {
        return new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0)) + ' ₫';
    }

    function showError(msg) {
        alertBox.textContent = msg;
        alertBox.style.display = 'block';
    }

    function hideError() {
        alertBox.style.display = 'none';
    }

    function renderRevenueBarChart(labels, values, period) {
        const ctx = document.getElementById('revenueBarChart').getContext('2d');
        if (revenueChartInstance) {
            revenueChartInstance.destroy();
        }

        const titleMap = {
            day: 'Hourly Revenue (1 Day)',
            week: 'Daily Revenue (1 Week)',
            month: 'Daily Revenue (1 Month)',
            year: 'Monthly Revenue (1 Year)'
        };
        revenueChartTitle.textContent = titleMap[period] || 'Revenue Overview';

        revenueChartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Revenue (VND)',
                    data: values,
                    backgroundColor: 'rgba(0, 121, 107, 0.82)',
                    hoverBackgroundColor: '#00695c',
                    borderRadius: 6,
                    maxBarThickness: 42
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (context) => ' ' + formatVND(context.parsed.y)
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            callback: (value) => new Intl.NumberFormat('vi-VN').format(value) + ' ₫'
                        },
                        grid: { color: '#f1f5f9' }
                    },
                    x: {
                        grid: { display: false }
                    }
                }
            }
        });
    }

    function renderCourtHoursBarChart(courts) {
        const ctx = document.getElementById('courtHoursBarChart').getContext('2d');
        if (courtHoursChartInstance) {
            courtHoursChartInstance.destroy();
        }

        const labels = courts.map(c => c.court_name);
        const hoursData = courts.map(c => c.total_hours);

        // Distinct palette that repeats cleanly if owner adds many courts
        const barColors = [
            '#f59e0b', '#00796b', '#3b82f6', '#8b5cf6',
            '#ef4444', '#10b981', '#ec4899', '#06b6d4'
        ];
        const bgColors = courts.map((_, idx) => barColors[idx % barColors.length]);

        courtHoursChartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Completed Hours',
                    data: hoursData,
                    backgroundColor: bgColors,
                    borderRadius: 6,
                    maxBarThickness: 54
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (context) => {
                                const court = courts[context.dataIndex];
                                return ` ${context.parsed.y} hrs (${formatVND(court.total_revenue)})`;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            stepSize: 1,
                            callback: (value) => value + 'h'
                        },
                        grid: { color: '#f1f5f9' }
                    },
                    x: {
                        grid: { display: false }
                    }
                }
            }
        });
    }

    function renderBreakdownTable(courts) {
        if (!courts || courts.length === 0) {
            courtBreakdownBody.innerHTML = '<tr><td colspan="4" class="table-empty">No courts registered in this venue yet.</td></tr>';
            return;
        }

        courtBreakdownBody.innerHTML = courts.map(court => {
            const isAvailable = String(court.status).toLowerCase() === 'available';
            const statusClass = isAvailable ? 'status-available' : 'status-disabled';
            const statusText = isAvailable ? 'AVAILABLE' : 'DISABLED';

            return `
                <tr>
                    <td><strong>${court.court_name}</strong></td>
                    <td><span class="status-pill ${statusClass}">${statusText}</span></td>
                    <td><strong>${court.total_hours}</strong> hrs</td>
                    <td><strong>${formatVND(court.total_revenue)}</strong></td>
                </tr>
            `;
        }).join('');
    }

    function loadStatistics() {
        hideError();
        const selectedDate = dateInput.value;
        courtBreakdownBody.innerHTML = '<tr><td colspan="4" class="table-empty"><i class="fa-solid fa-spinner fa-spin"></i> Loading statistics...</td></tr>';

        fetch(`../backend/get_owner_statistics.php?period=${encodeURIComponent(currentPeriod)}&date=${encodeURIComponent(selectedDate)}`)
            .then(response => response.json())
            .then(data => {
                if (data.status !== 'success') {
                    showError(data.message || 'Unable to load statistics.');
                    courtBreakdownBody.innerHTML = '<tr><td colspan="4" class="table-empty">No data available.</td></tr>';
                    return;
                }

                subtitle.textContent = `${data.venue.name} — Only completed sessions are counted (excluding cancelled & upcoming bookings).`;
                kpiRangeLabel.textContent = data.filter.range_label;
                revenueChartRange.textContent = data.filter.range_label;

                kpiTotalRevenue.textContent = formatVND(data.summary.total_revenue);
                kpiTotalHours.textContent = `${data.summary.total_hours} hrs`;
                kpiTotalCourts.textContent = data.summary.total_courts;

                renderRevenueBarChart(data.revenue_timeline.labels, data.revenue_timeline.values, currentPeriod);
                renderCourtHoursBarChart(data.courts);
                renderBreakdownTable(data.courts);
            })
            .catch(error => {
                console.error('Statistics fetch error:', error);
                showError('Network error while loading statistics.');
            });
    }

    // Period tab click handler
    periodTabs.addEventListener('click', function(event) {
        const btn = event.target.closest('.period-btn');
        if (!btn) return;

        periodTabs.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentPeriod = btn.dataset.period;
        loadStatistics();
    });

    // Reference date change handler
    dateInput.addEventListener('change', function() {
        if (this.value) {
            loadStatistics();
        }
    });

    // Initial load
    loadStatistics();
});