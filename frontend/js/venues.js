document.addEventListener('DOMContentLoaded', function() {
    
    // ================= 1. NAVBAR DROPDOWN LOGIC (FIXED WITH EVENT DELEGATION) =================
    document.addEventListener("click", function(event) {
        const profileBtn = event.target.closest("#userDropdownBtn");
        const dropdownMenu = document.getElementById("userDropdown");

        if (profileBtn && dropdownMenu) {
            event.stopPropagation(); 
            dropdownMenu.classList.toggle("show");
            profileBtn.classList.toggle("active"); 
        } else if (dropdownMenu && dropdownMenu.classList.contains("show")) {
            const btn = document.getElementById("userDropdownBtn");
            if (btn && !btn.contains(event.target) && !dropdownMenu.contains(event.target)) {
                dropdownMenu.classList.remove("show");
                btn.classList.remove("active");
            }
        }
    });

    // ================= 2. VENUE GRID, SEARCH, PAGINATION & DISTANCE LOGIC ======================
    const venueGrid = document.getElementById('venueGrid');
    const paginationContainer = document.getElementById('venuesPagination');
    const searchForm = document.getElementById('venueSearchForm');
    const searchInput = document.getElementById('venueSearchInput');
    const btnClearSearch = document.getElementById('btnClearSearch');

    const VENUES_PER_PAGE = 6;
    const CAN_THO_CENTER = { lat: 10.0452, lng: 105.7469 };
    const GEOCODE_CACHE_KEY = 'courtbooker_geocode_cache_v1';

    let allVenues = [];
    let filteredVenues = [];
    let currentPage = 1;
    let isSearchActive = false;

    // User's GPS position (falls back to Can Tho center if permission is denied)
    let userCoords = null;
    const venueCoordsMap = {};

    // Normalize text to support case-insensitive and accent-insensitive Vietnamese search
    function normalizeText(str) {
        return (str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .trim();
    }

    // Shared geocode cache helpers (synced with map.js)
    function getGeocodeCache() {
        try {
            return JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) || '{}');
        } catch (e) {
            return {};
        }
    }

    function saveGeocodeCache(cache) {
        try {
            localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(cache));
        } catch (e) {
            // Ignore storage quota errors
        }
    }

    // Delay helper to respect OpenStreetMap Nominatim rate limit
    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    // Build fallback search queries from most specific to broader area
    function buildAddressQueries(rawAddress) {
        const cleaned = rawAddress.replace(/\s+/g, ' ').trim();
        const queries = [];

        const appendCity = (text) =>
            normalizeText(text).includes('can tho') ? `${text}, Vietnam` : `${text}, Can Tho, Vietnam`;

        queries.push(appendCity(cleaned));

        // Remove alley/house number prefixes (e.g., "Hẻm 51", "Số 12") and "street"
        const withoutAlley = cleaned
            .replace(/^(hẻm|hem|số|so)\s*\d+[a-zA-Z0-9\/-]*[,\s-]*/i, '')
            .replace(/\bstreet\b/gi, '')
            .trim();
        if (withoutAlley && withoutAlley !== cleaned) {
            queries.push(appendCity(withoutAlley));
        }

        // Fallback to the last comma/dash segments (ward or district)
        const parts = cleaned.split(/[,\-]/).map(p => p.trim()).filter(Boolean);
        if (parts.length > 1) {
            const broader = parts.slice(-2).join(', ');
            queries.push(appendCity(broader));
        }

        return [...new Set(queries)];
    }

    // Calculate straight-line distance in kilometers using the Haversine formula
    function calculateDistanceKm(lat1, lon1, lat2, lon2) {
        const R = 6371;
        const toRad = (deg) => (deg * Math.PI) / 180;
        const dLat = toRad(lat2 - lat1);
        const dLon = toRad(lon2 - lon1);
        const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }

    // Format distance cleanly as meters (< 1 km) or kilometers
    function formatDistanceLabel(km) {
        if (typeof km !== 'number' || isNaN(km)) return '';
        if (km < 1) {
            return `(${Math.round(km * 1000)}m)`;
        }
        return `(${km.toFixed(1)}km)`;
    }

    // Resolve coordinates for a venue (DB lat/lng -> cache -> Nominatim with fallback)
    async function resolveVenueCoords(venue) {
        if (venueCoordsMap[venue.venue_id]) {
            return venueCoordsMap[venue.venue_id];
        }

        const dbLat = parseFloat(venue.latitude);
        const dbLng = parseFloat(venue.longitude);
        if (!isNaN(dbLat) && !isNaN(dbLng) && dbLat !== 0 && dbLng !== 0) {
            const coords = { lat: dbLat, lng: dbLng };
            venueCoordsMap[venue.venue_id] = coords;
            return coords;
        }

        const rawAddress = (venue.address || '').trim();
        const cacheKey = normalizeText(rawAddress);
        const cache = getGeocodeCache();

        if (cacheKey && cache[cacheKey]) {
            venueCoordsMap[venue.venue_id] = cache[cacheKey];
            return cache[cacheKey];
        }

        if (rawAddress) {
            const queries = buildAddressQueries(rawAddress);
            for (const q of queries) {
                try {
                    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
                    const res = await fetch(url, { headers: { 'Accept-Language': 'vi,en' } });
                    const results = await res.json();

                    if (Array.isArray(results) && results.length > 0) {
                        const coords = {
                            lat: parseFloat(results[0].lat),
                            lng: parseFloat(results[0].lon)
                        };
                        cache[cacheKey] = coords;
                        saveGeocodeCache(cache);
                        venueCoordsMap[venue.venue_id] = coords;
                        return coords;
                    }
                    await sleep(600);
                } catch (err) {
                    console.warn('Geocoding failed for:', q, err);
                }
            }
        }

        return null;
    }

    // Request user's current GPS location once on page load
    function initUserLocation() {
        return new Promise((resolve) => {
            if (!navigator.geolocation) {
                userCoords = CAN_THO_CENTER;
                resolve(userCoords);
                return;
            }

            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    userCoords = {
                        lat: pos.coords.latitude,
                        lng: pos.coords.longitude
                    };
                    resolve(userCoords);
                },
                () => {
                    // Fallback to Can Tho center if user denies GPS permission
                    userCoords = CAN_THO_CENTER;
                    resolve(userCoords);
                },
                { enableHighAccuracy: false, timeout: 6000, maximumAge: 300000 }
            );
        });
    }

    // Update visible distance badges for the currently rendered page
    async function updateDistancesForPage(pageItems) {
        const origin = userCoords || CAN_THO_CENTER;

        for (const v of pageItems) {
            const spanEl = venueGrid.querySelector(`.distance-text[data-venue-id="${v.venue_id}"]`);
            if (!spanEl) continue;

            const coords = await resolveVenueCoords(v);
            if (coords) {
                const km = calculateDistanceKm(origin.lat, origin.lng, coords.lat, coords.lng);
                spanEl.textContent = formatDistanceLabel(km);
            } else {
                spanEl.textContent = '';
            }
        }
    }

    // Open Google Maps directions from user's location to the selected venue
    async function openDirectionsForVenue(venueId) {
        const venue = allVenues.find(item => String(item.venue_id) === String(venueId));
        if (!venue) return;

        const coords = await resolveVenueCoords(venue);
        let destinationParam = '';

        if (coords) {
            destinationParam = `${coords.lat},${coords.lng}`;
        } else {
            const addr = (venue.address || venue.name || 'Can Tho').trim();
            destinationParam = normalizeText(addr).includes('can tho') ? addr : `${addr}, Can Tho, Vietnam`;
        }

        let mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destinationParam)}&travelmode=driving`;
        if (userCoords && (userCoords.lat !== CAN_THO_CENTER.lat || userCoords.lng !== CAN_THO_CENTER.lng)) {
            mapsUrl += `&origin=${userCoords.lat},${userCoords.lng}`;
        }

        window.open(mapsUrl, '_blank', 'noopener');
    }

    // Always render pagination bar when there is at least 1 venue (shows Prev | 1 | Next for 1-6 venues)
    function renderPagination(totalPages) {
        if (!paginationContainer) return;

        if (totalPages < 1) {
            paginationContainer.innerHTML = '';
            return;
        }

        let pageButtonsHtml = '';
        for (let p = 1; p <= totalPages; p++) {
            const activeClass = p === currentPage ? 'active' : '';
            pageButtonsHtml += `<button type="button" class="venue-page-btn ${activeClass}" data-page="${p}">${p}</button>`;
        }

        paginationContainer.innerHTML = `
            <button type="button" class="venue-page-btn" data-page="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''}>
                <i class="fa-solid fa-chevron-left"></i> Prev
            </button>
            ${pageButtonsHtml}
            <button type="button" class="venue-page-btn" data-page="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''}>
                Next <i class="fa-solid fa-chevron-right"></i>
            </button>
        `;
    }

    // Render venue cards for the current page
    function renderCurrentPage() {
        venueGrid.innerHTML = '';

        if (filteredVenues.length === 0) {
            const emptyMsg = isSearchActive
                ? 'No badminton centers match your search. Try another name or address.'
                : 'No venues are currently registered.';
            venueGrid.innerHTML = `<p style="grid-column: 1/-1; text-align: center; color: #666; padding: 30px 0;">${emptyMsg}</p>`;
            renderPagination(0);
            return;
        }

        const totalPages = Math.ceil(filteredVenues.length / VENUES_PER_PAGE);
        if (currentPage > totalPages) currentPage = totalPages;
        if (currentPage < 1) currentPage = 1;

        const startIndex = (currentPage - 1) * VENUES_PER_PAGE;
        const pageItems = filteredVenues.slice(startIndex, startIndex + VENUES_PER_PAGE);

        pageItems.forEach(v => {
            const openTime = v.opening_time.substring(0, 5);
            const closeTime = v.closing_time.substring(0, 5);
            
            const coverImg = (v.cover_image_url && v.cover_image_url !== '') 
                             ? '../' + v.cover_image_url 
                             : '../asset/images/badminton1.avif'; 
            
            const logoUrl = (v.owner_avatar && v.owner_avatar !== '') 
                            ? v.owner_avatar 
                            : `https://ui-avatars.com/api/?name=${encodeURIComponent(v.name)}&background=e0f2f1&color=00796b&rounded=true&size=100`;

            const heartClass = (v.is_favorited == 1) ? 'fa-solid fa-heart' : 'fa-regular fa-heart';
            const heartColor = (v.is_favorited == 1) ? 'color: #e53935;' : 'color: #333;';

            // Format average rating badge
            const totalReviews = parseInt(v.total_reviews, 10) || 0;
            const avgRating = totalReviews > 0 ? Number(v.average_rating).toFixed(1) : null;
            const reviewLabel = totalReviews === 1 ? 'review' : 'reviews';
            const ratingBadgeHTML = totalReviews > 0
                ? `<span class="badge badge-green"><i class="fa-solid fa-star" style="color: #fde047;"></i> ${avgRating} (${totalReviews} ${reviewLabel})</span>`
                : `<span class="badge badge-green"><i class="fa-regular fa-star"></i> No reviews</span>`;

            // Book button logic pointing to venue_detail.html
            const bookBtn = (v.status === 'active') 
                ? `<a href="venue_detail.html?id=${v.venue_id}" class="btn-book">BOOK NOW</a>` 
                : `<span class="btn-book" style="background-color: #9e9e9e; cursor: not-allowed; display: inline-block; text-align: center;">INACTIVE</span>`;

            // Pre-compute distance instantly if coords are already known
            let initialDistanceText = '';
            if (venueCoordsMap[v.venue_id] && userCoords) {
                const km = calculateDistanceKm(
                    userCoords.lat,
                    userCoords.lng,
                    venueCoordsMap[v.venue_id].lat,
                    venueCoordsMap[v.venue_id].lng
                );
                initialDistanceText = formatDistanceLabel(km);
            }

            const cardHTML = `
                <div class="venue-card">
                    <div class="venue-img-wrapper">
                        <img src="${coverImg}" alt="${v.name}" style="cursor: pointer;" onclick="window.location.href='my_venue.html?id=${v.venue_id}'" title="View Venue Profile">
                        
                        <div class="badges-top-left">
                            ${ratingBadgeHTML}
                        </div>
                        
                        <div class="badges-top-right">
                            <div class="icon-circle btn-favorite" data-id="${v.venue_id}" style="cursor: pointer;" title="Save Venue">
                                <i class="${heartClass}" style="${heartColor}"></i>
                            </div>
                            <div class="icon-circle btn-directions" data-id="${v.venue_id}" style="cursor: pointer;" title="Get Directions">
                                <i class="fa-solid fa-route"></i>
                            </div>
                        </div>
                    </div>
                    
                    <div class="venue-info">
                        <img src="${logoUrl}" alt="Venue Logo" class="venue-logo" style="cursor: pointer;" onclick="window.location.href='my_venue.html?id=${v.venue_id}'" onerror="this.onerror=null; this.src='asset/images/default_avatar.png';">
                        <div class="venue-text">
                            <h3 style="cursor: pointer; transition: color 0.2s;" onmouseover="this.style.color='#00796b'" onmouseout="this.style.color='#333'" onclick="window.location.href='my_venue.html?id=${v.venue_id}'">${v.name}</h3>
                            <div class="v-detail"><i class="fa-solid fa-location-dot"></i> <span><span class="distance-text" data-venue-id="${v.venue_id}">${initialDistanceText}</span> ${v.address}</span></div>
                            <div class="v-detail"><i class="fa-regular fa-clock"></i> <span>${openTime} - ${closeTime}</span></div>
                        </div>
                        
                        ${bookBtn}
                    </div>
                </div>
            `;
            venueGrid.insertAdjacentHTML('beforeend', cardHTML);
        });

        renderPagination(totalPages);
        updateDistancesForPage(pageItems);
    }

    // Filter venues by name or address and reset to page 1
    function filterVenues() {
        const rawQuery = searchInput ? searchInput.value : '';
        const query = normalizeText(rawQuery);

        if (btnClearSearch) {
            btnClearSearch.style.display = rawQuery.trim().length > 0 ? 'inline-flex' : 'none';
        }

        currentPage = 1;

        if (!query) {
            isSearchActive = false;
            filteredVenues = allVenues;
        } else {
            isSearchActive = true;
            filteredVenues = allVenues.filter(v => {
                const nameNorm = normalizeText(v.name);
                const addressNorm = normalizeText(v.address);
                return nameNorm.includes(query) || addressNorm.includes(query);
            });
        }

        renderCurrentPage();
    }

    // Handle pagination clicks with event delegation
    if (paginationContainer) {
        paginationContainer.addEventListener('click', function(event) {
            const pageBtn = event.target.closest('.venue-page-btn');
            if (!pageBtn || pageBtn.disabled) return;

            const targetPage = parseInt(pageBtn.dataset.page, 10);
            if (!isNaN(targetPage) && targetPage !== currentPage) {
                currentPage = targetPage;
                renderCurrentPage();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        });
    }

    if (searchForm) {
        searchForm.addEventListener('submit', function(event) {
            event.preventDefault();
            filterVenues();
        });
    }

    if (searchInput) {
        searchInput.addEventListener('input', filterVenues);
    }

    if (btnClearSearch) {
        btnClearSearch.addEventListener('click', function() {
            searchInput.value = '';
            filterVenues();
            searchInput.focus();
        });
    }

    if (venueGrid) {
        // Fetch venues and user location in parallel
        Promise.all([
            fetch('../backend/get_all_venues.php').then(response => response.json()),
            initUserLocation()
        ])
        .then(([data]) => {
            if (data.status === 'success') {
                allVenues = data.data || [];

                // Sort array: 'active' venues come first, 'inactive' venues go to the bottom
                allVenues.sort((a, b) => {
                    if (a.status === 'active' && b.status !== 'active') return -1;
                    if (a.status !== 'active' && b.status === 'active') return 1;
                    return 0; 
                });

                filteredVenues = allVenues;

                // Apply initial filter if URL has ?q=
                const urlQuery = new URLSearchParams(window.location.search).get('q');
                if (urlQuery && searchInput) {
                    searchInput.value = urlQuery;
                    filterVenues();
                } else {
                    renderCurrentPage();
                }
            } else {
                venueGrid.innerHTML = `<p class="text-danger" style="grid-column: 1/-1; text-align: center;">Error: ${data.message}</p>`;
            }
        })
        .catch(error => console.error('Error fetching venues:', error));

        // ================= 3. FAVORITE & DIRECTIONS BUTTON LOGIC =================
        venueGrid.addEventListener('click', function(event) {
            // Handle Directions button click
            const directionsBtn = event.target.closest('.btn-directions');
            if (directionsBtn) {
                event.preventDefault();
                event.stopPropagation();
                const venueId = directionsBtn.getAttribute('data-id');
                openDirectionsForVenue(venueId);
                return;
            }

            // Handle Favorite button click
            const favoriteBtn = event.target.closest('.btn-favorite');
            if (favoriteBtn) {
                event.preventDefault();
                event.stopPropagation();
                
                const venueId = favoriteBtn.getAttribute('data-id');
                const icon = favoriteBtn.querySelector('i');
                
                const formData = new FormData();
                formData.append('venue_id', venueId);
                
                icon.className = 'fa-solid fa-spinner fa-spin';
                
                fetch('../backend/toggle_favorite.php', {
                    method: 'POST',
                    body: formData
                })
                .then(response => response.json())
                .then(data => {
                    if (data.status === 'success') {
                        const targetVenue = allVenues.find(item => String(item.venue_id) === String(venueId));
                        if (data.action === 'added') {
                            icon.className = 'fa-solid fa-heart';
                            icon.style.color = '#e53935';
                            if (targetVenue) targetVenue.is_favorited = 1;
                        } else if (data.action === 'removed') {
                            icon.className = 'fa-regular fa-heart';
                            icon.style.color = '#333';
                            if (targetVenue) targetVenue.is_favorited = 0;
                        }
                    } else {
                        icon.className = 'fa-regular fa-heart';
                        icon.style.color = '#333';
                        alert(data.message); 
                    }
                })
                .catch(error => {
                    console.error('Error toggling favorite:', error);
                    icon.className = 'fa-regular fa-heart';
                    icon.style.color = '#333';
                });
            }
        });
    }
});