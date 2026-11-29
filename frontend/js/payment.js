document.addEventListener("DOMContentLoaded", function() {
    // 1. Retrieve pending booking data from sessionStorage
    const rawData = sessionStorage.getItem('pendingBooking');
    if (!rawData) {
        alert('No pending booking found. Redirecting to venues.');
        window.location.href = 'venues.html';
        return;
    }

    const bookingData = JSON.parse(rawData);
    const formattedAmount = bookingData.totalAmount.toLocaleString('vi-VN') + ' VND';

    // 2. Populate Order Summary UI
    document.getElementById('payDate').textContent = new Date(bookingData.date).toLocaleDateString('en-GB');
    document.getElementById('payDuration').textContent = bookingData.durationText;
    document.getElementById('paySlotList').innerHTML = bookingData.summaryHTML;
    document.getElementById('payTotalAmount').textContent = formattedAmount;
    document.getElementById('momoAmount').textContent = formattedAmount;

    // 3. Generate dynamic VietQR image with exact amount and reference code
    const refCode = 'CB' + Date.now().toString().slice(-6);
    document.getElementById('transferRef').textContent = refCode;
    
    // Using VietQR public quick-link format (Demo MB Bank account)
    const qrUrl = `https://img.vietqr.io/image/MB-0123456789-compact2.png?amount=${bookingData.totalAmount}&addInfo=${encodeURIComponent(refCode)}`;
    document.getElementById('vietqrImg').src = qrUrl;

    // 4. Handle Payment Method Tab Switching
    const methodOptions = document.querySelectorAll('.method-option');
    const panels = {
        vietqr: document.getElementById('vietqrPanel'),
        momo: document.getElementById('momoPanel'),
        card: document.getElementById('cardPanel')
    };

    let selectedMethod = 'vietqr';

    methodOptions.forEach(option => {
        option.addEventListener('click', function() {
            // Update active tab styling
            methodOptions.forEach(opt => opt.classList.remove('active'));
            this.classList.add('active');

            const radio = this.querySelector('input[type="radio"]');
            radio.checked = true;
            selectedMethod = radio.value;

            // Show corresponding panel
            Object.values(panels).forEach(p => p.classList.remove('active'));
            panels[selectedMethod].classList.add('active');
        });
    });

    // 5. Handle Payment Confirmation & Finalize Booking
    const btnConfirmPayment = document.getElementById('btnConfirmPayment');
    btnConfirmPayment.addEventListener('click', function() {
        // Basic validation if Bank Card is selected
        if (selectedMethod === 'card') {
            const cardName = document.getElementById('cardName').value.trim();
            const cardNumber = document.getElementById('cardNumber').value.trim();
            const cardExpiry = document.getElementById('cardExpiry').value.trim();
            const cardCvv = document.getElementById('cardCvv').value.trim();

            if (!cardName || cardNumber.length < 12 || !cardExpiry || cardCvv.length < 3) {
                alert('Please fill in valid card details.');
                return;
            }
        }

        this.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Verifying Payment...';
        this.disabled = true;

        const payload = {
            date: bookingData.date,
            slots: bookingData.slots,
            payment_method: selectedMethod
        };

        // Simulate brief payment gateway verification delay, then commit to database
        setTimeout(() => {
            fetch('../backend/process_matrix_booking.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            })
            .then(response => response.json())
            .then(data => {
                if (data.status === 'success') {
                    // Clear temporary booking data
                    sessionStorage.removeItem('pendingBooking');
                    alert('Payment successful! Your court booking is confirmed.');
                    window.location.href = 'my_bookings.html';
                } else {
                    alert(data.message);
                    this.innerHTML = '<i class="fa-solid fa-lock"></i> Confirm & Complete Payment';
                    this.disabled = false;
                }
            })
            .catch(error => {
                console.error('Payment Error:', error);
                alert('A network error occurred. Please try again.');
                this.innerHTML = '<i class="fa-solid fa-lock"></i> Confirm & Complete Payment';
                this.disabled = false;
            });
        }, 800);
    });
});