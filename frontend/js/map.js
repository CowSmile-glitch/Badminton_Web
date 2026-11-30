document.addEventListener("DOMContentLoaded", function() {
    const mapContainer = document.getElementById('venuesMap');
    const venueListEl = document.getElementById('mapVenueList');
    const venueCountEl = document.getElementById('mapVenueCount');
    const searchInput = document.getElementById('mapSearchInput');
    const btnLocateMe = document.getElementById('btnLocateMe');

    if (!mapContainer) return;

    // Default center: Can Tho City, Vietnam
    const CAN_THO_CENTER = [10.0452, 105.7469];
    const GEOCODE_CACHE_KEY = 'courtbooker_geocode_cache_v1';

    // Initialize Leaflet Map
    const map = L.map('venuesMap').setView(CAN_THO_CENTER, 13);

    // Primary tile layer: Google Maps Streets (fast, crisp Vietnamese street names, no API key required)
    const googleStreetLayer = L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
        maxZoom: 20,
        attribution: '&copy; Google Maps'
    });

    // Fallback tile layer: Esri World Street Map (no API key required)
    const esriLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: 'Tiles &copy; Esri'
    });

    let switchedToFallback = false;

    googleStreetLayer.on('tileerror', function() {
        if (!switchedToFallback) {
            switchedToFallback = true;
            map.removeLayer(googleStreetLayer);
            esriLayer.addTo(map);
        }
    });

    googleStreetLayer.addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    const badmintonIcon = L.divIcon({
        className: 'badminton-marker-wrapper',
        html: `
            <div class="badminton-pin">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M9 19a3 3 0 0 0 6 0v-2H9v2z" fill="#ffffff"/>
                    <path d="M9 17L5 5l4 2 3-3 3 3 4-2-4 12z"/>
                    <path d="M12 4v13"/>
                    <path d="M7.5 11.5h9"/>
                </svg>
            </div>
        `,
        iconSize: [38, 47],
        iconAnchor: [19, 47],
        popupAnchor: [0, -45]
    });
    let markerByVenueId = {};
    let loadedVenues = [];

    // Load cached geocoded addresses from localStorage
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

    // Normalize Vietnamese text for search
    function normalizeText(str) {
        return (str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .trim();
    }

    // Resolve coordinates: prefer DB latitude/longitude, otherwise geocode address via Nominatim
    async function resolveVenueCoordinates(venue, index) {
        const dbLat = parseFloat(venue.latitude);
        const dbLng = parseFloat(venue.longitude);
        if (!isNaN(dbLat) && !isNaN(dbLng) && dbLat !== 0 && dbLng !== 0) {
            return { lat: dbLat, lng: dbLng, approximate: false };
        }

        const rawAddress = (venue.address || '').trim();
        const cacheKey = normalizeText(rawAddress);
        const cache = getGeocodeCache();

        if (cacheKey && cache[cacheKey]) {
            return { ...cache[cacheKey], approximate: false };
        }

        if (rawAddress) {
            const queryText = normalizeText(rawAddress).includes('can tho')
                ? `${rawAddress}, Vietnam`
                : `${rawAddress}, Can Tho, Vietnam`;

            try {
                const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(queryText)}`;
                const res = await fetch(url, { headers: { 'Accept-Language': 'vi,en' } });
                const results = await res.json();

                if (Array.isArray(results) && results.length > 0) {
                    const coords = {
                        lat: parseFloat(results[0].lat),
                        lng: parseFloat(results[0].lon)
                    };
                    cache[cacheKey] = coords;
                    saveGeocodeCache(cache);
                    return { ...coords, approximate: false };
                }
            } catch (err) {
                console.warn('Geocoding failed for:', rawAddress, err);
            }
        }

        // Fallback near Can Tho center with slight spiral offset so markers do not overlap
        const angle = index * 1.1;
        const radius = 0.006 + (index % 5) * 0.003;
        return {
            lat: CAN_THO_CENTER[0] + Math.sin(angle) * radius,
            lng: CAN_THO_CENTER[1] + Math.cos(angle) * radius,
            approximate: true
        };
    }

    // Build HTML content for the map marker popup
    function buildPopupHtml(v, coords) {
        const openTime = (v.opening_time || '05:00').substring(0, 5);
        const closeTime = (v.closing_time || '22:00').substring(0, 5);
        const coverImg = (v.cover_image_url && v.cover_image_url !== '')
            ? '../' + v.cover_image_url
            : 'asset/images/badminton1.avif';

        const totalReviews = parseInt(v.total_reviews, 10) || 0;
        const ratingText = totalReviews > 0
            ? `${Number(v.average_rating).toFixed(1)} (${totalReviews} reviews)`
            : 'No reviews yet';

        const bookBtn = v.status === 'active'
            ? `<a href="venue_detail.html?id=${v.venue_id}" class="popup-btn popup-btn-book">Book Now</a>`
            : `<span class="popup-btn" style="background:#cbd5e1; color:#475569; cursor:not-allowed;">Inactive</span>`;

        const gmapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}`;

        return `
            <div class="popup-card">
                <img src="${coverImg}" alt="${v.name}" onerror="this.src='asset/images/badminton1.avif';">
                <div class="popup-body">
                    <h4>${v.name}</h4>
                    <p><i class="fa-solid fa-location-dot"></i> <span>${v.address || 'Can Tho'}</span></p>
                    <p><i class="fa-regular fa-clock"></i> <span>${openTime} - ${closeTime}</span></p>
                    <p><i class="fa-solid fa-star" style="color:#f59e0b;"></i> <span>${ratingText}</span></p>
                    <div class="popup-actions">
                        ${bookBtn}
                        <a href="my_venue.html?id=${v.venue_id}" class="popup-btn popup-btn-detail">Details</a>
                        <a href="${gmapsUrl}" target="_blank" rel="noopener" class="popup-btn popup-btn-dir" title="Directions">
                            <i class="fa-solid fa-route"></i>
                        </a>
                    </div>
                </div>
            </div>
        `;
    }

    // Render sidebar list and map markers for a given list of venues
    function renderVenuesOnMap(venues) {
        markersLayer.clearLayers();
        markerByVenueId = {};
        venueListEl.innerHTML = '';

        venueCountEl.textContent = `${venues.length} venue${venues.length === 1 ? '' : 's'} shown on map`;

        if (venues.length === 0) {
            venueListEl.innerHTML = '<div class="map-loading-state">No venues match your search.</div>';
            return;
        }

        const bounds = [];

        venues.forEach(item => {
            const { venue: v, coords } = item;
            const openTime = (v.opening_time || '05:00').substring(0, 5);
            const closeTime = (v.closing_time || '22:00').substring(0, 5);
            const coverImg = (v.cover_image_url && v.cover_image_url !== '')
                ? '../' + v.cover_image_url
                : 'asset/images/badminton1.avif';

            const totalReviews = parseInt(v.total_reviews, 10) || 0;
            const ratingLabel = totalReviews > 0
                ? `<i class="fa-solid fa-star"></i> ${Number(v.average_rating).toFixed(1)} (${totalReviews})`
                : `<i class="fa-regular fa-star"></i> No reviews`;

            const marker = L.marker([coords.lat, coords.lng], { icon: badmintonIcon })
                .bindPopup(buildPopupHtml(v, coords))
                .addTo(markersLayer);

            markerByVenueId[v.venue_id] = marker;
            bounds.push([coords.lat, coords.lng]);

            // Add sidebar card
            const card = document.createElement('div');
            card.className = 'map-venue-item';
            card.dataset.venueId = v.venue_id;
            card.innerHTML = `
                <img src="${coverImg}" alt="${v.name}" class="map-venue-thumb" onerror="this.src='asset/images/badminton1.avif';">
                <div class="map-venue-meta">
                    <h4>${v.name}</h4>
                    <div class="meta-line"><i class="fa-solid fa-location-dot"></i> <span>${v.address || 'Can Tho'}</span></div>
                    <div class="meta-line"><i class="fa-regular fa-clock"></i> <span>${openTime} - ${closeTime}</span></div>
                    <div class="meta-rating">${ratingLabel}</div>
                </div>
            `;

            card.addEventListener('click', () => {
                venueListEl.querySelectorAll('.map-venue-item').forEach(el => el.classList.remove('active'));
                card.classList.add('active');
                map.flyTo([coords.lat, coords.lng], 15, { duration: 0.7 });
                marker.openPopup();
            });

            marker.on('click', () => {
                venueListEl.querySelectorAll('.map-venue-item').forEach(el => el.classList.remove('active'));
                card.classList.add('active');
                card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });

            venueListEl.appendChild(card);
        });

        if (bounds.length > 0) {
            map.fitBounds(bounds, { padding: [45, 45], maxZoom: 15 });
        }
    }

    // Fetch real venues from backend and plot them
    async function initMapVenues() {
        try {
            const response = await fetch('../backend/get_all_venues.php');
            const data = await response.json();

            if (data.status !== 'success') {
                venueListEl.innerHTML = `<div class="map-loading-state">Error: ${data.message}</div>`;
                return;
            }

            const venues = data.data || [];
            loadedVenues = [];

            for (let i = 0; i < venues.length; i++) {
                const coords = await resolveVenueCoordinates(venues[i], i);
                loadedVenues.push({ venue: venues[i], coords });
            }

            renderVenuesOnMap(loadedVenues);
        } catch (error) {
            console.error('Error loading venues for map:', error);
            venueListEl.innerHTML = '<div class="map-loading-state">Failed to load venues. Please try again.</div>';
        }
    }

    // Filter sidebar & map markers by venue name or address
    if (searchInput) {
        searchInput.addEventListener('input', function() {
            const query = normalizeText(this.value);
            if (!query) {
                renderVenuesOnMap(loadedVenues);
                return;
            }

            const filtered = loadedVenues.filter(item => {
                const nameNorm = normalizeText(item.venue.name);
                const addrNorm = normalizeText(item.venue.address);
                return nameNorm.includes(query) || addrNorm.includes(query);
            });
            renderVenuesOnMap(filtered);
        });
    }

    // Locate user button
    if (btnLocateMe) {
        btnLocateMe.addEventListener('click', () => {
            if (!navigator.geolocation) {
                alert('Geolocation is not supported by your browser.');
                return;
            }
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    const userLatLng = [pos.coords.latitude, pos.coords.longitude];
                    map.flyTo(userLatLng, 15);
                    L.circleMarker(userLatLng, {
                        radius: 8,
                        fillColor: '#2563eb',
                        color: '#ffffff',
                        weight: 2,
                        fillOpacity: 1
                    }).addTo(map).bindPopup('You are here').openPopup();
                },
                () => alert('Unable to retrieve your current location.')
            );
        });
    }

    initMapVenues();
});