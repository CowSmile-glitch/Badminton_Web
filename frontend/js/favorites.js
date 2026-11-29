document.addEventListener("DOMContentLoaded", function() {
    
    const favoriteGrid = document.getElementById('favoriteGrid');
    const CAN_THO_CENTER = { lat: 10.0452, lng: 105.7469 };
    const GEOCODE_CACHE_KEY = 'courtbooker_geocode_cache_v1';

    let favoriteVenues = [];
    let userCoords = null;
    const venueCoordsMap = {};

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

    async function updateDistancesForFavorites(venuesList) {
        const origin = userCoords || CAN_THO_CENTER;

        for (const v of venuesList) {
            const spanEl = favoriteGrid.querySelector(`.distance-text[data-venue-id="${v.venue_id}"]`);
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

    // Open Google Maps directions to the selected favorite venue
    async function openDirectionsForVenue(venueId) {
        const venue = favoriteVenues.find(item => String(item.venue_id) === String(venueId));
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

    if (favoriteGrid) {
        // 1. Fetch saved venues and user location in parallel
        Promise.all([
            fetch('../backend/get_favorite_venues.php').then(response => response.json()),
            initUserLocation()
        ])
        .then(([data]) => {
            if (data.status === 'success') {
                favoriteVenues = data.data || [];
                favoriteGrid.innerHTML = '';

                if (favoriteVenues.length === 0) {
                    favoriteGrid.innerHTML = `
                        <div style="grid-column: 1/-1; text-align: center; padding: 50px 0;">
                            <i class="fa-regular fa-heart" style="font-size: 50px; color: #ccc; margin-bottom: 15px;"></i>
                            <h3 style="color: #666;">No favorites yet</h3>
                            <p style="color: #999; margin-bottom: 20px;">You haven't saved any badminton centers.</p>
                            <a href="venues.html" class="btn btn-outline">Explore Courts</a>
                        </div>
                    `;
                    return;
                }

                // 2. Render each favorite venue
                favoriteVenues.forEach(v => {
                    const openTime = v.opening_time.substring(0, 5);
                    const closeTime = v.closing_time.substring(0, 5);
                    
                    const coverImg = (v.cover_image_url && v.cover_image_url !== '') 
                                     ? '../' + v.cover_image_url 
                                     : '../asset/images/badminton1.avif'; 
                    
                    const logoUrl = (v.owner_avatar && v.owner_avatar !== '') 
                                    ? v.owner_avatar 
                                    : `https://ui-avatars.com/api/?name=${encodeURIComponent(v.name)}&background=e0f2f1&color=00796b&rounded=true&size=100`;

                    const totalReviews = parseInt(v.total_reviews, 10) || 0;
                    const avgRating = totalReviews > 0 ? Number(v.average_rating).toFixed(1) : null;
                    const reviewLabel = totalReviews === 1 ? 'review' : 'reviews';
                    const ratingBadgeHTML = totalReviews > 0
                        ? `<span class="badge badge-green"><i class="fa-solid fa-star" style="color: #fde047;"></i> ${avgRating} (${totalReviews} ${reviewLabel})</span>`
                        : `<span class="badge badge-green"><i class="fa-regular fa-star"></i> No reviews</span>`;

                    const bookBtn = (v.status === 'active') 
                        ? `<a href="venue_detail.html?id=${v.venue_id}" class="btn-book">BOOK NOW</a>` 
                        : `<span class="btn-book" style="background-color: #9e9e9e; cursor: not-allowed; display: inline-block; text-align: center;">INACTIVE</span>`;

                    const cardHTML = `
                        <div class="venue-card" id="card-${v.venue_id}">
                            <div class="venue-img-wrapper">
                                <img src="${coverImg}" alt="${v.name}" style="cursor: pointer;" onclick="window.location.href='my_venue.html?id=${v.venue_id}'" title="View Venue Profile">
                                
                                <div class="badges-top-left">
                                    ${ratingBadgeHTML}
                                </div>
                                
                                <div class="badges-top-right">
                                    <div class="icon-circle btn-remove-favorite" data-id="${v.venue_id}" style="cursor: pointer;" title="Remove from favorites">
                                        <i class="fa-solid fa-heart" style="color: #e53935;"></i>
                                    </div>
                                    <div class="icon-circle btn-directions" data-id="${v.venue_id}" style="cursor: pointer;" title="Get Directions">
                                        <i class="fa-solid fa-route"></i>
                                    </div>
                                </div>
                            </div>
                            
                            <div class="venue-info">
                                <img src="${logoUrl}" alt="Venue Logo" class="venue-logo" style="cursor: pointer;" onclick="window.location.href='my_venue.html?id=${v.venue_id}'" title="View Venue Profile">
                                <div class="venue-text">
                                    <h3 style="cursor: pointer; transition: color 0.2s;" onmouseover="this.style.color='#00796b'" onmouseout="this.style.color='#333'" onclick="window.location.href='my_venue.html?id=${v.venue_id}'">${v.name}</h3>
                                    <div class="v-detail"><i class="fa-solid fa-location-dot"></i> <span><span class="distance-text" data-venue-id="${v.venue_id}"></span> ${v.address}</span></div>
                                    <div class="v-detail"><i class="fa-regular fa-clock"></i> <span>${openTime} - ${closeTime}</span></div>
                                </div>
                                
                                ${bookBtn}
                            </div>
                        </div>
                    `;
                    favoriteGrid.insertAdjacentHTML('beforeend', cardHTML);
                });

                updateDistancesForFavorites(favoriteVenues);
            } else {
                favoriteGrid.innerHTML = `<p class="text-danger" style="text-align: center;">Error: ${data.message}</p>`;
            }
        })
        .catch(error => console.error('Error:', error));

        // ================= 3. HANDLE DIRECTIONS & UN-FAVORITING =================
        favoriteGrid.addEventListener('click', function(event) {
            const directionsBtn = event.target.closest('.btn-directions');
            if (directionsBtn) {
                event.preventDefault();
                event.stopPropagation();
                openDirectionsForVenue(directionsBtn.getAttribute('data-id'));
                return;
            }

            const removeBtn = event.target.closest('.btn-remove-favorite');
            if (removeBtn) {
                event.preventDefault();
                event.stopPropagation();
                
                const venueId = removeBtn.getAttribute('data-id');
                const icon = removeBtn.querySelector('i');
                const card = document.getElementById(`card-${venueId}`);
                
                icon.className = 'fa-solid fa-spinner fa-spin';
                icon.style.color = '#333';
                
                const formData = new FormData();
                formData.append('venue_id', venueId);
                
                fetch('../backend/toggle_favorite.php', {
                    method: 'POST',
                    body: formData
                })
                .then(response => response.json())
                .then(data => {
                    if (data.status === 'success' && data.action === 'removed') {
                        card.style.opacity = '0';
                        card.style.transform = 'scale(0.9)';
                        setTimeout(() => { card.remove(); }, 300);
                        
                        if (favoriteGrid.querySelectorAll('.venue-card').length === 1) {
                            setTimeout(() => { location.reload(); }, 300);
                        }
                    }
                })
                .catch(error => console.error('Error removing favorite:', error));
            }
        });
    }
});