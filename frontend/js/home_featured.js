document.addEventListener('DOMContentLoaded', function() {
    // ================= 1. HERO 4-IMAGE BACK-AND-FORTH SLIDER =================
    const sliderSection = document.getElementById('heroSlider');
    const slidesTrack = document.getElementById('heroSlidesTrack');
    const prevBtn = document.getElementById('sliderPrev');
    const nextBtn = document.getElementById('sliderNext');
    const dots = Array.from(document.querySelectorAll('#sliderDots .slider-dot'));

    if (slidesTrack && dots.length > 0) {
        const totalSlides = dots.length;
        let currentSlide = 0;
        let slideDirection = 1; // 1 = forward, -1 = backward for smooth back-and-forth motion
        let autoSlideTimer = null;

        function goToSlide(index) {
            currentSlide = Math.max(0, Math.min(index, totalSlides - 1));
            slidesTrack.style.transform = `translateX(-${currentSlide * 25}%)`;

            dots.forEach((dot, idx) => {
                dot.classList.toggle('active', idx === currentSlide);
            });
        }

        function stepBackAndForth() {
            if (currentSlide >= totalSlides - 1) {
                slideDirection = -1;
            } else if (currentSlide <= 0) {
                slideDirection = 1;
            }
            goToSlide(currentSlide + slideDirection);
        }

        function startAutoSlide() {
            stopAutoSlide();
            autoSlideTimer = setInterval(stepBackAndForth, 4000);
        }

        function stopAutoSlide() {
            if (autoSlideTimer) {
                clearInterval(autoSlideTimer);
                autoSlideTimer = null;
            }
        }

        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                const target = currentSlide === 0 ? totalSlides - 1 : currentSlide - 1;
                goToSlide(target);
                startAutoSlide();
            });
        }

        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                const target = currentSlide === totalSlides - 1 ? 0 : currentSlide + 1;
                goToSlide(target);
                startAutoSlide();
            });
        }

        dots.forEach(dot => {
            dot.addEventListener('click', () => {
                const targetIndex = parseInt(dot.dataset.index, 10);
                if (!isNaN(targetIndex)) {
                    goToSlide(targetIndex);
                    startAutoSlide();
                }
            });
        });

        if (sliderSection) {
            sliderSection.addEventListener('mouseenter', stopAutoSlide);
            sliderSection.addEventListener('mouseleave', startAutoSlide);
        }

        goToSlide(0);
        startAutoSlide();
    }

    // ================= 2. TOP RATED VENUES (>= 3.0 STARS, 3 PER ROW) & DISTANCE =================
    const topRatedGrid = document.getElementById('topRatedVenueGrid');
    const searchForm = document.getElementById('searchForm') || document.getElementById('homeSearchForm');
    const searchInput = document.getElementById('location') || document.getElementById('homeSearchInput');
    const MAX_FEATURED_VENUES = 6;
    const MIN_FEATURED_RATING = 3.0;
    const CAN_THO_CENTER = { lat: 10.0452, lng: 105.7469 };
    const GEOCODE_CACHE_KEY = 'courtbooker_geocode_cache_v1';

    let allQualifiedVenues = [];
    let userCoords = null;
    const venueCoordsMap = {};

    function escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function normalizeText(str) {
        return (str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .trim();
    }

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

        const withoutAlley = cleaned
            .replace(/^(hẻm|hem|số|so)\s*\d+[a-zA-Z0-9\/-]*[,\s-]*/i, '')
            .replace(/\bstreet\b/gi, '')
            .trim();
        if (withoutAlley && withoutAlley !== cleaned) {
            queries.push(appendCity(withoutAlley));
        }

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

    function initUserLocation() {
        return new Promise((resolve) => {
            if (!navigator.geolocation) {
                userCoords = CAN_THO_CENTER;
                resolve(userCoords);
                return;
            }

            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                    resolve(userCoords);
                },
                () => {
                    userCoords = CAN_THO_CENTER;
                    resolve(userCoords);
                },
                { enableHighAccuracy: false, timeout: 6000, maximumAge: 300000 }
            );
        });
    }

    async function updateDistancesForVenues(venuesList) {
        const origin = userCoords || CAN_THO_CENTER;

        for (const v of venuesList) {
            const spanEl = topRatedGrid.querySelector(`.distance-text[data-venue-id="${v.venue_id}"]`);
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

    // Open Google Maps directions to the selected venue
    async function openDirectionsForVenue(venueId) {
        const venue = allQualifiedVenues.find(item => String(item.venue_id) === String(venueId));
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

    function renderTopRatedVenues(venuesToDisplay, isSearch = false) {
        if (!topRatedGrid) return;

        if (!venuesToDisplay || venuesToDisplay.length === 0) {
            const emptyMsg = isSearch
                ? 'No matching featured badminton courts found.'
                : 'No featured courts with 3 stars or higher are available yet.';
            topRatedGrid.innerHTML = `<div class="loading-placeholder">${emptyMsg}</div>`;
            return;
        }

        topRatedGrid.innerHTML = '';

        venuesToDisplay.forEach(v => {
            const openTime = v.opening_time ? v.opening_time.substring(0, 5) : '07:00';
            const closeTime = v.closing_time ? v.closing_time.substring(0, 5) : '22:00';
            const coverImg = (v.cover_image_url && v.cover_image_url !== '')
                ? '../' + v.cover_image_url
                : 'asset/images/badminton1.avif';

            const totalReviews = parseInt(v.total_reviews, 10) || 0;
            const avgRating = Number(v.average_rating).toFixed(1);
            const reviewLabel = totalReviews === 1 ? 'review' : 'reviews';

            const heartClass = (v.is_favorited == 1) ? 'fa-solid fa-heart' : 'fa-regular fa-heart';
            const heartColor = (v.is_favorited == 1) ? '#e53935' : '#334155';

            const ratingText = `<i class="fa-solid fa-star"></i> <strong>${avgRating}</strong> <span>(${totalReviews} ${reviewLabel})</span>`;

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

            const cardHtml = `
                <article class="featured-venue-card">
                    <div class="featured-img-wrap">
                        <img src="${coverImg}" alt="${escapeHtml(v.name)}" onclick="window.location.href='my_venue.html?id=${v.venue_id}'" onerror="this.onerror=null;this.src='asset/images/badminton1.avif';">
                        <span class="rating-pill-badge">
                            <i class="fa-solid fa-star"></i> ${avgRating}
                        </span>
                        <div style="position: absolute; top: 12px; right: 12px; display: flex; gap: 8px; z-index: 2;">
                            <button type="button" class="featured-fav-btn btn-favorite" data-id="${v.venue_id}" title="Save Venue" style="position: static;">
                                <i class="${heartClass}" style="color: ${heartColor};"></i>
                            </button>
                            <button type="button" class="featured-fav-btn btn-directions" data-id="${v.venue_id}" title="Get Directions" style="position: static;">
                                <i class="fa-solid fa-route" style="color: #334155;"></i>
                            </button>
                        </div>
                    </div>
                    <div class="featured-card-body">
                        <h3 class="featured-card-title" onclick="window.location.href='my_venue.html?id=${v.venue_id}'">${escapeHtml(v.name)}</h3>
                        <div class="featured-meta-row">
                            <i class="fa-solid fa-location-dot"></i>
                            <span><span class="distance-text" data-venue-id="${v.venue_id}" style="color: #e53935; font-weight: 600;">${initialDistanceText}</span> ${escapeHtml(v.address)}</span>
                        </div>
                        <div class="featured-meta-row">
                            <i class="fa-regular fa-clock"></i>
                            <span>${openTime} - ${closeTime}</span>
                        </div>
                        <div class="featured-card-footer">
                            <div class="featured-stars-inline">${ratingText}</div>
                            <a href="venue_detail.html?id=${v.venue_id}" class="btn-featured-book">Book Now</a>
                        </div>
                    </div>
                </article>
            `;

            topRatedGrid.insertAdjacentHTML('beforeend', cardHtml);
        });

        updateDistancesForVenues(venuesToDisplay);
    }

    if (topRatedGrid) {
        Promise.all([
            fetch('../backend/get_all_venues.php').then(response => response.json()),
            initUserLocation()
        ])
        .then(([data]) => {
            if (data.status !== 'success') {
                topRatedGrid.innerHTML = `<div class="loading-placeholder" style="color:#dc2626;">Error: ${escapeHtml(data.message)}</div>`;
                return;
            }

            // Filter: active venues with at least 1 review and average rating >= 3.0
            const qualifiedVenues = (data.data || []).filter(v => {
                const avgRating = parseFloat(v.average_rating) || 0;
                const totalReviews = parseInt(v.total_reviews, 10) || 0;
                return v.status === 'active' && totalReviews > 0 && avgRating >= MIN_FEATURED_RATING;
            });

            qualifiedVenues.sort((a, b) => {
                const ratingDiff = parseFloat(b.average_rating || 0) - parseFloat(a.average_rating || 0);
                if (ratingDiff !== 0) return ratingDiff;
                return (parseInt(b.total_reviews, 10) || 0) - (parseInt(a.total_reviews, 10) || 0);
            });

            allQualifiedVenues = qualifiedVenues;
            renderTopRatedVenues(allQualifiedVenues.slice(0, MAX_FEATURED_VENUES), false);
        })
        .catch(err => {
            console.error('Error loading top-rated venues:', err);
            topRatedGrid.innerHTML = '<div class="loading-placeholder" style="color:#dc2626;">Unable to load courts right now.</div>';
        });

        // Directions and Favorite click handlers
        topRatedGrid.addEventListener('click', function(e) {
            const directionsBtn = e.target.closest('.btn-directions');
            if (directionsBtn) {
                e.preventDefault();
                e.stopPropagation();
                openDirectionsForVenue(directionsBtn.getAttribute('data-id'));
                return;
            }

            const favBtn = e.target.closest('.btn-favorite');
            if (!favBtn) return;

            e.preventDefault();
            e.stopPropagation();

            const venueId = favBtn.getAttribute('data-id');
            const icon = favBtn.querySelector('i');
            const formData = new FormData();
            formData.append('venue_id', venueId);

            icon.className = 'fa-solid fa-spinner fa-spin';

            fetch('../backend/toggle_favorite.php', {
                method: 'POST',
                body: formData
            })
            .then(res => res.json())
            .then(result => {
                if (result.status === 'success') {
                    if (result.action === 'added') {
                        icon.className = 'fa-solid fa-heart';
                        icon.style.color = '#e53935';
                    } else {
                        icon.className = 'fa-regular fa-heart';
                        icon.style.color = '#334155';
                    }
                } else {
                    icon.className = 'fa-regular fa-heart';
                    icon.style.color = '#334155';
                    alert(result.message);
                }
            })
            .catch(() => {
                icon.className = 'fa-regular fa-heart';
                icon.style.color = '#334155';
            });
        });
    }

    // ================= 3. SEARCH FILTER ON HOME PAGE =================
    if (searchForm && searchInput) {
        searchForm.addEventListener('submit', function(e) {
            e.preventDefault();
            const keyword = searchInput.value.trim().toLowerCase();

            if (!keyword) {
                renderTopRatedVenues(allQualifiedVenues.slice(0, MAX_FEATURED_VENUES), false);
                return;
            }

            const filtered = allQualifiedVenues.filter(v =>
                (v.name && v.name.toLowerCase().includes(keyword)) ||
                (v.address && v.address.toLowerCase().includes(keyword))
            );
            renderTopRatedVenues(filtered, true);
        });
    }
});