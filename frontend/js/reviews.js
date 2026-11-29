document.addEventListener("DOMContentLoaded", function() {
    const reviewsTab = document.getElementById('tab-reviews');
    if (!reviewsTab) return;

    const urlVenueId = new URLSearchParams(window.location.search).get('id');
    const REVIEWS_PER_PAGE = 5;
    const ratingLabels = {
        1: '1/5 - Poor',
        2: '2/5 - Fair',
        3: '3/5 - Good',
        4: '4/5 - Very Good',
        5: '5/5 - Excellent'
    };

    let currentVenueId = urlVenueId ? parseInt(urlVenueId, 10) : null;
    let cachedReviews = [];
    let lastApiResult = null;
    let currentPage = 1;

    // Escape HTML to prevent XSS in comments and names
    function escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    // Generate an initials avatar SVG matching the navbar style when user has no uploaded photo
    function buildInitialsAvatar(fullName) {
        const words = (fullName || 'U').trim().split(/\s+/).filter(Boolean);
        let initials = 'U';
        if (words.length >= 2) {
            initials = (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
        } else if (words.length === 1) {
            initials = words[0].substring(0, 2).toUpperCase();
        }

        const safeInitials = escapeHtml(initials);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="#0d6efd"/><text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="600">${safeInitials}</text></svg>`;
        return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg).replace(/'/g, '%27');
    }

    // Normalize relative asset paths for review photos
    function resolveMediaPath(path) {
        if (!path) return '';
        if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('../') || path.startsWith('data:')) {
            return path;
        }
        return '../' + path;
    }

    // Build static star icons HTML
    function buildStarsHtml(rating) {
        let html = '';
        for (let i = 1; i <= 5; i++) {
            if (i <= rating) {
                html += '<i class="fa-solid fa-star"></i>';
            } else {
                html += '<i class="fa-regular fa-star star-empty"></i>';
            }
        }
        return html;
    }

    // Open image in existing page lightbox modal
    function previewReviewImage(src) {
        if (typeof window.openLightbox === 'function') {
            window.openLightbox(src);
            return;
        }
        const lightbox = document.getElementById('imageLightbox');
        const lightboxImg = document.getElementById('lightboxImage');
        if (lightbox && lightboxImg) {
            lightboxImg.src = src;
            lightbox.style.display = 'flex';
        }
    }

    // Attach interactive 5-star selection behavior to a container
    function bindStarPicker(pickerEl, labelEl, initialValue, onChange) {
        let selectedValue = initialValue || 0;
        const stars = pickerEl.querySelectorAll('i');

        function paintStars(val, isHover) {
            stars.forEach(star => {
                const starVal = parseInt(star.dataset.value, 10);
                star.classList.remove('active', 'hovered', 'fa-solid', 'fa-regular');
                if (starVal <= val) {
                    star.classList.add('fa-solid', isHover ? 'hovered' : 'active');
                } else {
                    star.classList.add('fa-regular');
                }
            });
            labelEl.textContent = val > 0 ? ratingLabels[val] : 'Select rating';
        }

        paintStars(selectedValue, false);

        stars.forEach(star => {
            star.addEventListener('mouseenter', () => {
                paintStars(parseInt(star.dataset.value, 10), true);
            });
            star.addEventListener('click', () => {
                selectedValue = parseInt(star.dataset.value, 10);
                paintStars(selectedValue, false);
                onChange(selectedValue);
            });
        });

        pickerEl.addEventListener('mouseleave', () => {
            paintStars(selectedValue, false);
        });
    }

    // Fetch reviews and permissions from backend
    function loadReviews(resetToFirstPage = false) {
        if (resetToFirstPage) {
            currentPage = 1;
        }
        reviewsTab.innerHTML = '<div style="text-align:center; padding: 30px; color: #64748b;"><i class="fa-solid fa-spinner fa-spin"></i> Loading reviews...</div>';

        const query = urlVenueId ? `?venue_id=${encodeURIComponent(urlVenueId)}` : '';
        fetch(`../backend/get_reviews.php${query}`)
            .then(response => response.json())
            .then(result => {
                if (result.status !== 'success') {
                    reviewsTab.innerHTML = `<div class="review-notice-box" style="border-left-color:#dc2626; color:#b91c1c;">${escapeHtml(result.message)}</div>`;
                    return;
                }
                currentVenueId = result.venue_id;
                cachedReviews = result.data || [];
                lastApiResult = result;
                renderReviewsTab(result);
            })
            .catch(err => {
                console.error('Error loading reviews:', err);
                reviewsTab.innerHTML = '<div class="review-notice-box" style="border-left-color:#dc2626; color:#b91c1c;">Failed to load reviews. Please refresh the page.</div>';
            });
    }

    // Render complete Reviews tab UI with 5-items-per-page pagination
    function renderReviewsTab(result) {
        const { average_rating, total_reviews, permissions, data } = result;
        const avgDisplay = total_reviews > 0 ? Number(average_rating).toFixed(1) : '0.0';
        const roundedStars = Math.round(average_rating);
        const countText = total_reviews === 1 ? '1 review' : `${total_reviews} reviews`;

        // Calculate pagination bounds
        const totalPages = Math.max(1, Math.ceil(data.length / REVIEWS_PER_PAGE));
        if (currentPage > totalPages) currentPage = totalPages;
        if (currentPage < 1) currentPage = 1;

        const startIndex = (currentPage - 1) * REVIEWS_PER_PAGE;
        const paginatedReviews = data.slice(startIndex, startIndex + REVIEWS_PER_PAGE);

        let formOrNoticeHtml = '';

        if (permissions.can_add_review) {
            formOrNoticeHtml = `
                <div class="review-form-card">
                    <h4>Write a Review</h4>
                    <form id="addReviewForm">
                        <div class="star-picker-group">
                            <div class="star-picker" id="addStarPicker">
                                <i class="fa-regular fa-star" data-value="1"></i>
                                <i class="fa-regular fa-star" data-value="2"></i>
                                <i class="fa-regular fa-star" data-value="3"></i>
                                <i class="fa-regular fa-star" data-value="4"></i>
                                <i class="fa-regular fa-star" data-value="5"></i>
                            </div>
                            <span class="star-label-text" id="addStarLabel">Select rating</span>
                        </div>

                        <textarea id="addReviewComment" class="review-textarea" placeholder="Share your experience about the court quality, lighting, and service (optional)..."></textarea>

                        <div class="review-upload-row">
                            <label class="upload-trigger-label">
                                <i class="fa-regular fa-image"></i>
                                <span>Add Photo (Optional)</span>
                                <input type="file" id="addReviewImage" accept="image/jpeg,image/png,image/webp,image/gif">
                            </label>

                            <button type="submit" class="btn-submit-review" id="btnSubmitReview">
                                <i class="fa-solid fa-paper-plane"></i> Post Review
                            </button>
                        </div>

                        <div id="addPreviewContainer"></div>
                    </form>
                </div>
            `;
        } else if (permissions.is_venue_owner) {
            formOrNoticeHtml = `
                <div class="review-notice-box">
                    <i class="fa-solid fa-shield-halved"></i> You are viewing this section as the venue owner. You can moderate and remove inappropriate customer reviews.
                </div>
            `;
        } else if (!permissions.is_logged_in) {
            formOrNoticeHtml = `
                <div class="review-notice-box">
                    <i class="fa-solid fa-circle-info"></i> Please <a href="login.html" style="color:#00796b; font-weight:600;">log in</a> and complete a court booking to leave a review.
                </div>
            `;
        } else if (permissions.has_reviewed) {
            formOrNoticeHtml = `
                <div class="review-notice-box">
                    <i class="fa-solid fa-check-circle" style="color:#00796b;"></i> You have already reviewed this venue. You can edit or delete your review below.
                </div>
            `;
        } else if (!permissions.has_completed_booking) {
            formOrNoticeHtml = `
                <div class="review-notice-box">
                    <i class="fa-solid fa-clock"></i> Only customers who have completed a booked session at this venue can submit a review.
                </div>
            `;
        }

        // Render list of reviews for the current page
        let listHtml = '';
        if (data.length === 0) {
            listHtml = `
                <div class="empty-reviews">
                    <i class="fa-regular fa-comment-dots"></i>
                    <p>No reviews yet. Be the first to share your experience after playing here!</p>
                </div>
            `;
        } else {
            listHtml = '<div class="reviews-list">';
            paginatedReviews.forEach(item => {
                const initialsAvatar = buildInitialsAvatar(item.full_name);
                const avatarSrc = item.avatar_url ? item.avatar_url : initialsAvatar;
                const dateFormatted = new Date(item.created_at.replace(' ', 'T')).toLocaleDateString('en-GB', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric'
                });

                let actionsHtml = '';
                if (item.can_edit || item.can_delete) {
                    actionsHtml += '<div class="review-item-actions">';
                    if (item.can_edit) {
                        actionsHtml += `
                            <button type="button" class="btn-review-action btn-edit-review" data-id="${item.review_id}">
                                <i class="fa-solid fa-pen"></i> Edit
                            </button>
                        `;
                    }
                    if (item.can_delete) {
                        actionsHtml += `
                            <button type="button" class="btn-review-action btn-delete-review" data-id="${item.review_id}">
                                <i class="fa-solid fa-trash"></i> Delete
                            </button>
                        `;
                    }
                    actionsHtml += '</div>';
                }

                const commentHtml = item.comment
                    ? `<p class="review-item-comment">${escapeHtml(item.comment)}</p>`
                    : '';

                const photoHtml = item.image_url
                    ? `<div class="review-item-photo"><img src="${resolveMediaPath(item.image_url)}" alt="Review photo" class="clickable-review-photo" title="Click to enlarge"></div>`
                    : '';

                listHtml += `
                    <div class="review-item-card">
                        <div class="review-item-header">
                            <div class="reviewer-meta">
                                <img src="${avatarSrc}" alt="Avatar" class="reviewer-avatar" onerror="this.onerror=null;this.src='${initialsAvatar}';">
                                <div>
                                    <div class="reviewer-name">${escapeHtml(item.full_name)}</div>
                                    <div class="review-date">${dateFormatted}</div>
                                </div>
                            </div>
                            ${actionsHtml}
                        </div>
                        <div class="review-item-stars">${buildStarsHtml(item.rating)}</div>
                        ${commentHtml}
                        ${photoHtml}
                    </div>
                `;
            });
            listHtml += '</div>';

            // Render pagination controls only when there are more than 5 reviews
            if (totalPages > 1) {
                let pageButtonsHtml = '';
                for (let p = 1; p <= totalPages; p++) {
                    const activeClass = p === currentPage ? 'active' : '';
                    pageButtonsHtml += `<button type="button" class="pagination-btn ${activeClass}" data-page="${p}">${p}</button>`;
                }

                listHtml += `
                    <div class="reviews-pagination" id="reviewsPagination">
                        <button type="button" class="pagination-btn" data-page="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''}>
                            <i class="fa-solid fa-chevron-left"></i> Prev
                        </button>
                        ${pageButtonsHtml}
                        <button type="button" class="pagination-btn" data-page="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''}>
                            Next <i class="fa-solid fa-chevron-right"></i>
                        </button>
                    </div>
                `;
            }
        }

        const ownerBadge = permissions.is_venue_owner
            ? '<span class="owner-mod-badge"><i class="fa-solid fa-user-shield"></i> Owner Moderation Mode</span>'
            : '';

        reviewsTab.innerHTML = `
            <div class="reviews-wrapper">
                <div class="reviews-summary-card">
                    <div class="summary-score-group">
                        <div class="summary-big-score">${avgDisplay}</div>
                        <div class="summary-stars-block">
                            <div class="star-display">${buildStarsHtml(roundedStars)}</div>
                            <div class="summary-total-count">Based on ${countText}</div>
                        </div>
                    </div>
                    ${ownerBadge}
                </div>

                ${formOrNoticeHtml}
                ${listHtml}
            </div>

            <!-- Edit Review Modal -->
            <div class="review-edit-overlay" id="reviewEditModal">
                <div class="review-edit-dialog">
                    <div class="review-edit-header">
                        <h4>Edit Your Review</h4>
                        <button type="button" class="btn-close-modal" id="btnCloseEditModal">&times;</button>
                    </div>
                    <form id="editReviewForm">
                        <input type="hidden" id="editReviewId">
                        <input type="hidden" id="editRemoveImageFlag" value="0">

                        <div class="star-picker-group">
                            <div class="star-picker" id="editStarPicker">
                                <i class="fa-regular fa-star" data-value="1"></i>
                                <i class="fa-regular fa-star" data-value="2"></i>
                                <i class="fa-regular fa-star" data-value="3"></i>
                                <i class="fa-regular fa-star" data-value="4"></i>
                                <i class="fa-regular fa-star" data-value="5"></i>
                            </div>
                            <span class="star-label-text" id="editStarLabel">Select rating</span>
                        </div>

                        <textarea id="editReviewComment" class="review-textarea" placeholder="Update your review description (optional)..."></textarea>

                        <label class="upload-trigger-label">
                            <i class="fa-regular fa-image"></i>
                            <span>Change / Add Photo</span>
                            <input type="file" id="editReviewImage" accept="image/jpeg,image/png,image/webp,image/gif">
                        </label>

                        <div id="editPreviewContainer"></div>

                        <div class="review-edit-footer">
                            <button type="button" class="btn-cancel-modal" id="btnCancelEditModal">Cancel</button>
                            <button type="submit" class="btn-submit-review" id="btnSaveEditReview">Save Changes</button>
                        </div>
                    </form>
                </div>
            </div>
        `;

        bindAddFormEvents();
        bindListAndModalEvents();
        bindPaginationEvents();
    }

    // Bind pagination button clicks
    function bindPaginationEvents() {
        const paginationBar = document.getElementById('reviewsPagination');
        if (!paginationBar || !lastApiResult) return;

        paginationBar.querySelectorAll('.pagination-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                if (btn.disabled) return;
                const targetPage = parseInt(btn.dataset.page, 10);
                if (!isNaN(targetPage) && targetPage !== currentPage) {
                    currentPage = targetPage;
                    renderReviewsTab(lastApiResult);
                    reviewsTab.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            });
        });
    }

    // Bind events for creating a new review
    function bindAddFormEvents() {
        const addForm = document.getElementById('addReviewForm');
        if (!addForm) return;

        let selectedRating = 0;
        const starPicker = document.getElementById('addStarPicker');
        const starLabel = document.getElementById('addStarLabel');
        const fileInput = document.getElementById('addReviewImage');
        const previewContainer = document.getElementById('addPreviewContainer');
        const submitBtn = document.getElementById('btnSubmitReview');

        bindStarPicker(starPicker, starLabel, 0, (val) => {
            selectedRating = val;
        });

        fileInput.addEventListener('change', function() {
            const file = this.files[0];
            if (!file) {
                previewContainer.innerHTML = '';
                return;
            }
            const reader = new FileReader();
            reader.onload = (e) => {
                previewContainer.innerHTML = `
                    <div class="review-preview-wrapper">
                        <img src="${e.target.result}" alt="Preview">
                        <button type="button" class="btn-remove-preview" id="btnClearAddPreview" title="Remove photo">&times;</button>
                    </div>
                `;
                document.getElementById('btnClearAddPreview').addEventListener('click', () => {
                    fileInput.value = '';
                    previewContainer.innerHTML = '';
                });
            };
            reader.readAsDataURL(file);
        });

        addForm.addEventListener('submit', function(e) {
            e.preventDefault();
            if (selectedRating < 1 || selectedRating > 5) {
                alert('Please choose a star rating (1 to 5 stars).');
                return;
            }

            const formData = new FormData();
            formData.append('venue_id', currentVenueId);
            formData.append('rating', selectedRating);
            formData.append('comment', document.getElementById('addReviewComment').value.trim());
            if (fileInput.files[0]) {
                formData.append('review_image', fileInput.files[0]);
            }

            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Posting...';

            fetch('../backend/save_review.php', {
                method: 'POST',
                body: formData
            })
            .then(res => res.json())
            .then(data => {
                if (data.status === 'success') {
                    loadReviews(true);
                } else {
                    alert(data.message);
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Post Review';
                }
            })
            .catch(err => {
                console.error('Submit review error:', err);
                alert('Network error. Please try again.');
                submitBtn.disabled = false;
                submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Post Review';
            });
        });
    }

    // Bind Edit, Delete, Lightbox, and Edit Modal events
    function bindListAndModalEvents() {
        const modal = document.getElementById('reviewEditModal');
        const closeModalBtn = document.getElementById('btnCloseEditModal');
        const cancelModalBtn = document.getElementById('btnCancelEditModal');
        const editForm = document.getElementById('editReviewForm');
        const editFileInput = document.getElementById('editReviewImage');
        const editPreviewContainer = document.getElementById('editPreviewContainer');
        const removeFlagInput = document.getElementById('editRemoveImageFlag');
        const saveEditBtn = document.getElementById('btnSaveEditReview');

        let editSelectedRating = 0;

        function closeEditModal() {
            modal.classList.remove('open');
            editFileInput.value = '';
        }

        closeModalBtn.addEventListener('click', closeEditModal);
        cancelModalBtn.addEventListener('click', closeEditModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeEditModal();
        });

        // Open review photos in lightbox
        reviewsTab.querySelectorAll('.clickable-review-photo').forEach(img => {
            img.addEventListener('click', () => previewReviewImage(img.src));
        });

        // Handle Edit button clicks
        reviewsTab.querySelectorAll('.btn-edit-review').forEach(btn => {
            btn.addEventListener('click', () => {
                const reviewId = parseInt(btn.dataset.id, 10);
                const review = cachedReviews.find(r => r.review_id === reviewId);
                if (!review) return;

                document.getElementById('editReviewId').value = review.review_id;
                document.getElementById('editReviewComment').value = review.comment || '';
                removeFlagInput.value = '0';
                editFileInput.value = '';
                editSelectedRating = review.rating;

                // Re-clone star picker to clear previous listeners cleanly
                const oldPicker = document.getElementById('editStarPicker');
                const newPicker = oldPicker.cloneNode(true);
                oldPicker.parentNode.replaceChild(newPicker, oldPicker);

                bindStarPicker(newPicker, document.getElementById('editStarLabel'), review.rating, (val) => {
                    editSelectedRating = val;
                });

                // Render existing image preview if available
                if (review.image_url) {
                    editPreviewContainer.innerHTML = `
                        <div class="review-preview-wrapper">
                            <img src="${resolveMediaPath(review.image_url)}" alt="Current review photo">
                            <button type="button" class="btn-remove-preview" id="btnRemoveEditPhoto" title="Remove photo">&times;</button>
                        </div>
                    `;
                    document.getElementById('btnRemoveEditPhoto').addEventListener('click', () => {
                        removeFlagInput.value = '1';
                        editFileInput.value = '';
                        editPreviewContainer.innerHTML = '';
                    });
                } else {
                    editPreviewContainer.innerHTML = '';
                }

                modal.classList.add('open');
            });
        });

        // Preview newly selected image in Edit Modal
        editFileInput.addEventListener('change', function() {
            const file = this.files[0];
            if (!file) return;
            removeFlagInput.value = '0';

            const reader = new FileReader();
            reader.onload = (e) => {
                editPreviewContainer.innerHTML = `
                    <div class="review-preview-wrapper">
                        <img src="${e.target.result}" alt="New preview">
                        <button type="button" class="btn-remove-preview" id="btnClearNewEditPhoto" title="Remove photo">&times;</button>
                    </div>
                `;
                document.getElementById('btnClearNewEditPhoto').addEventListener('click', () => {
                    editFileInput.value = '';
                    removeFlagInput.value = '1';
                    editPreviewContainer.innerHTML = '';
                });
            };
            reader.readAsDataURL(file);
        });

        // Submit edited review
        editForm.addEventListener('submit', function(e) {
            e.preventDefault();
            if (editSelectedRating < 1 || editSelectedRating > 5) {
                alert('Please choose a star rating (1 to 5 stars).');
                return;
            }

            const formData = new FormData();
            formData.append('review_id', document.getElementById('editReviewId').value);
            formData.append('venue_id', currentVenueId);
            formData.append('rating', editSelectedRating);
            formData.append('comment', document.getElementById('editReviewComment').value.trim());
            formData.append('remove_image', removeFlagInput.value);
            if (editFileInput.files[0]) {
                formData.append('review_image', editFileInput.files[0]);
            }

            saveEditBtn.disabled = true;
            saveEditBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';

            fetch('../backend/save_review.php', {
                method: 'POST',
                body: formData
            })
            .then(res => res.json())
            .then(data => {
                if (data.status === 'success') {
                    closeEditModal();
                    loadReviews(false);
                } else {
                    alert(data.message);
                    saveEditBtn.disabled = false;
                    saveEditBtn.textContent = 'Save Changes';
                }
            })
            .catch(err => {
                console.error('Update review error:', err);
                alert('Network error. Please try again.');
                saveEditBtn.disabled = false;
                saveEditBtn.textContent = 'Save Changes';
            });
        });

        // Handle Delete button clicks (Customer or Venue Owner)
        reviewsTab.querySelectorAll('.btn-delete-review').forEach(btn => {
            btn.addEventListener('click', () => {
                const reviewId = btn.dataset.id;
                if (!confirm('Are you sure you want to delete this review?')) return;

                btn.disabled = true;
                btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';

                fetch('../backend/delete_review.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: `review_id=${encodeURIComponent(reviewId)}`
                })
                .then(res => res.json())
                .then(data => {
                    if (data.status === 'success') {
                        loadReviews(false);
                    } else {
                        alert(data.message);
                        btn.disabled = false;
                        btn.innerHTML = '<i class="fa-solid fa-trash"></i> Delete';
                    }
                })
                .catch(err => {
                    console.error('Delete review error:', err);
                    alert('Network error. Please try again.');
                    btn.disabled = false;
                    btn.innerHTML = '<i class="fa-solid fa-trash"></i> Delete';
                });
            });
        });
    }

    // Initialize Reviews tab
    loadReviews(true);
});