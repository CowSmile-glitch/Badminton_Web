document.addEventListener("DOMContentLoaded", function() {
    
    const termsText = document.getElementById('termsText');
    const btnSaveTerms = document.getElementById('btnSaveTerms');
    const termsForm = document.getElementById('termsForm');
    const statusDiv = document.getElementById('termsStatus');

    let isAdminUser = false;

    // ================= 1. CHECK SESSION & ADMIN ROLE (role_id === 3 ONLY) =================
    fetch('../backend/check_session.php')
        .then(response => response.json())
        .then(sessionData => {
            if (sessionData.is_logged_in) {
                // Only role_id === 3 (Admin) is allowed to edit terms
                isAdminUser = (Number(sessionData.role_id) === 3);

                if (isAdminUser) {
                    termsText.readOnly = false;
                    termsText.style.backgroundColor = '#ffffff';
                    termsText.style.cursor = 'text';
                    btnSaveTerms.style.display = 'inline-block';
                } else {
                    // Enforce read-only mode for Customer (1) and Owner (2)
                    termsText.readOnly = true;
                    termsText.style.backgroundColor = '#f8fafc';
                    termsText.style.cursor = 'default';
                    btnSaveTerms.style.display = 'none';
                }
            } else {
                window.location.href = 'login.html';
            }
        })
        .catch(error => console.error('Session Error:', error));

    // ================= 2. FETCH EXISTING TERMS CONTENT =================
    fetch('../backend/get_terms.php')
        .then(response => response.json())
        .then(data => {
            if (data.status === 'success') {
                termsText.value = data.content;
            } else {
                termsText.value = "The terms of service are currently unavailable. Please contact the administrator.";
            }
        })
        .catch(error => {
            console.error('Fetch Terms Error:', error);
            termsText.value = "Error loading terms. Please check your network connection.";
        });

    // ================= 3. HANDLE FORM SUBMIT (ADMIN ONLY) =================
    if (termsForm) {
        termsForm.addEventListener('submit', function(event) {
            event.preventDefault();

            if (!isAdminUser) {
                statusDiv.style.display = 'block';
                statusDiv.className = 'status-msg msg-error';
                statusDiv.textContent = 'Access denied. Only administrators can update the terms.';
                setTimeout(() => { statusDiv.style.display = 'none'; }, 3000);
                return;
            }
            
            const formData = new FormData(this);
            const originalBtnText = btnSaveTerms.innerHTML;
            
            btnSaveTerms.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
            btnSaveTerms.disabled = true;

            fetch('../backend/update_terms.php', {
                method: 'POST',
                body: formData
            })
            .then(response => response.json())
            .then(data => {
                statusDiv.style.display = 'block';
                if (data.status === 'success') {
                    statusDiv.className = 'status-msg msg-success';
                    statusDiv.textContent = 'Terms of Service updated successfully!';
                } else {
                    statusDiv.className = 'status-msg msg-error';
                    statusDiv.textContent = data.message || 'Failed to update terms.';
                }
                setTimeout(() => { statusDiv.style.display = 'none'; }, 3000);
            })
            .catch(error => {
                console.error('Error saving terms:', error);
                statusDiv.style.display = 'block';
                statusDiv.className = 'status-msg msg-error';
                statusDiv.textContent = 'A network error occurred while saving.';
                setTimeout(() => { statusDiv.style.display = 'none'; }, 3000);
            })
            .finally(() => {
                btnSaveTerms.innerHTML = originalBtnText;
                btnSaveTerms.disabled = false;
            });
        });
    }
});