document.addEventListener("DOMContentLoaded", function() {
    let resolvedVenueId = new URLSearchParams(window.location.search).get('id');
    let resolvedStatus = 'active';
    let isFetchingVenues = false;

    function normalizeName(str) {
        return (str || '').trim().toLowerCase().replace(/\s+/g, ' ');
    }

    // Find the Operating Hours row inside the left venue profile card
    function findOperatingHoursRow() {
        const clockIcons = document.querySelectorAll('i.fa-clock');
        for (const icon of clockIcons) {
            if (icon.closest('.navbar, header, .modal')) continue;
            const row = icon.closest('p, div, li');
            if (row) return row;
        }
        return null;
    }

    // Read the displayed venue name inside the left card (used when URL has no ?id=)
    function getDisplayedVenueName(hoursRow) {
        const card = hoursRow.closest('[class*="card"], [class*="sidebar"], [class*="left"], section, aside') || hoursRow.parentElement;
        if (!card) return '';
        const heading = card.querySelector('h2, h3, h1');
        return heading ? heading.textContent.trim() : '';
    }

    // Create or update the Book Now button without touching any existing elements
    function renderOrUpdateBookButton(hoursRow) {
        if (!hoursRow) return;

        let box = document.getElementById('venueBookNowBox');
        if (!box) {
            box = document.createElement('div');
            box.id = 'venueBookNowBox';
            box.className = 'venue-book-now-box';
            hoursRow.insertAdjacentElement('afterend', box);
        }

        if (resolvedStatus !== 'active') {
            box.innerHTML = `
                <span class="btn-my-venue-book is-inactive">
                    <i class="fa-solid fa-ban"></i>
                    <span>Currently Inactive</span>
                </span>
            `;
            return;
        }

        if (resolvedVenueId) {
            box.innerHTML = `
                <a href="venue_detail.html?id=${encodeURIComponent(resolvedVenueId)}" class="btn-my-venue-book">
                    <i class="fa-regular fa-calendar-check"></i>
                    <span>Book Now</span>
                </a>
            `;
        } else {
            box.innerHTML = `
                <span class="btn-my-venue-book is-inactive">
                    <i class="fa-solid fa-spinner fa-spin"></i>
                    <span>Loading...</span>
                </span>
            `;
        }
    }

    // Sync venue_id and active/inactive status from backend
    function syncVenueInfo(hoursRow) {
        if (isFetchingVenues) return;
        isFetchingVenues = true;

        fetch('../backend/get_all_venues.php')
            .then(res => res.json())
            .then(data => {
                if (data.status !== 'success' || !Array.isArray(data.data)) return;

                let matchedVenue = null;
                if (resolvedVenueId) {
                    matchedVenue = data.data.find(v => String(v.venue_id) === String(resolvedVenueId));
                } else {
                    const displayedName = normalizeName(getDisplayedVenueName(hoursRow));
                    if (displayedName) {
                        matchedVenue = data.data.find(v => normalizeName(v.name) === displayedName);
                    }
                }

                if (matchedVenue) {
                    resolvedVenueId = matchedVenue.venue_id;
                    resolvedStatus = (matchedVenue.status || 'active').toLowerCase();
                    renderOrUpdateBookButton(hoursRow);
                }
            })
            .catch(err => console.error('Book Now button sync error:', err))
            .finally(() => {
                isFetchingVenues = false;
            });
    }

    function initBookNowButton() {
        const hoursRow = findOperatingHoursRow();
        if (!hoursRow) return false;

        renderOrUpdateBookButton(hoursRow);

        // Wait briefly if venue name is still loading asynchronously when URL has no ?id=
        if (resolvedVenueId || getDisplayedVenueName(hoursRow)) {
            syncVenueInfo(hoursRow);
        } else {
            setTimeout(() => {
                const retryRow = findOperatingHoursRow();
                if (retryRow) syncVenueInfo(retryRow);
            }, 500);
        }
        return true;
    }

    // Run immediately and also watch for async DOM rendering by my_venue.js
    if (!initBookNowButton()) {
        const observer = new MutationObserver(() => {
            if (initBookNowButton()) {
                observer.disconnect();
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => observer.disconnect(), 8000);
    }
});