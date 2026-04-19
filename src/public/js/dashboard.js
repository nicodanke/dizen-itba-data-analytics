(function () {
    const P = window.DizenChartPalette;
    if (!P) {
        console.error('chart-palette.js debe cargarse antes de dashboard.js');
        return;
    }

    const dateLabel = (d) => {
        const x = d.processing_date ?? d.day;
        if (x == null) return '';
        return typeof x === 'object' && x.value !== undefined ? x.value : String(x);
    };
    const num = (v) => (v == null ? 0 : Number(v));

    function escapeHtml(s) {
        return String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function avatarInitial(name) {
        const s = String(name || '?').trim();
        return (s.charAt(0) || '?').toUpperCase();
    }

    function mapAvatarHtml(photoUrl, name, sizeClass) {
        const initial = escapeHtml(avatarInitial(name));
        const url = photoUrl && String(photoUrl).trim();
        const safeUrl = url ? escapeHtml(url) : '';
        if (!safeUrl) {
            return `<div class="map-av ${sizeClass}"><span class="map-av__fallback">${initial}</span></div>`;
        }
        return (
            `<div class="map-av ${sizeClass}">` +
            `<img class="map-av__img" src="${safeUrl}" alt="" referrerpolicy="no-referrer" loading="lazy" ` +
            `onerror="this.style.display='none';var f=this.nextElementSibling;if(f)f.style.display='flex';" />` +
            `<span class="map-av__fallback" style="display:none">${initial}</span></div>`
        );
    }

    const el = document.getElementById('dashboard-payload');
    if (!el || !el.textContent.trim()) return;

    let payload;
    try {
        payload = JSON.parse(el.textContent);
    } catch (e) {
        console.error('dashboard-payload JSON inválido', e);
        return;
    }

    const {
        factTrend,
        bookingsPerDay,
        bookingStatus,
        planDist,
        mapData,
        aptabaseEvents,
        aptabaseCountries,
        topToursEngagement,
        eventMapData,
    } = payload;

    if (factTrend && factTrend.length) {
        const labels = factTrend.map(dateLabel);
        const datasets = [
            {
                label: 'Usuarios activos',
                data: factTrend.map((d) => num(d.total_active_users)),
                borderColor: P.pastel[0],
                backgroundColor: P.rgba(P.pastel[0], 0.22),
                fill: true,
                tension: 0.2,
            },
            {
                label: 'Premium',
                data: factTrend.map((d) => num(d.premium_users)),
                borderColor: P.pastel[1],
                tension: 0.2,
            },
            {
                label: 'Reservas',
                data: factTrend.map((d) => num(d.total_bookings)),
                borderColor: P.pastel[3],
                tension: 0.2,
            },
            {
                label: 'Confirmadas',
                data: factTrend.map((d) => num(d.confirmed_bookings)),
                borderColor: P.pastel[4],
                tension: 0.2,
            },
        ];
        const hasTours = factTrend.some(
            (d) => d.total_active_tours != null && num(d.total_active_tours) >= 0,
        );
        if (hasTours) {
            datasets.push({
                label: 'Tours activos',
                data: factTrend.map((d) => num(d.total_active_tours)),
                borderColor: P.pastel[6],
                borderDash: [5, 4],
                tension: 0.2,
            });
        }
        new Chart(document.getElementById('factChart'), {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                interaction: { mode: 'index', intersect: false },
                scales: { y: { beginAtZero: true } },
            },
        });
    }

    if (bookingsPerDay && bookingsPerDay.length) {
        const n = bookingsPerDay.length;
        new Chart(document.getElementById('bookingsDayChart'), {
            type: 'bar',
            data: {
                labels: bookingsPerDay.map(dateLabel),
                datasets: [
                    {
                        label: 'Reservas',
                        data: bookingsPerDay.map((d) => num(d.bookings)),
                        backgroundColor: P.barColors(n),
                        borderWidth: 0,
                    },
                ],
            },
            options: { scales: { y: { beginAtZero: true } } },
        });
    }

    if (bookingStatus && bookingStatus.length) {
        new Chart(document.getElementById('statusChart'), {
            type: 'doughnut',
            data: {
                labels: bookingStatus.map((s) => s.status || '—'),
                datasets: [
                    {
                        data: bookingStatus.map((s) => num(s.cnt)),
                        backgroundColor: P.segmentColors(bookingStatus.length),
                        borderWidth: 2,
                        borderColor: '#ffffff',
                    },
                ],
            },
            options: { plugins: { legend: { position: 'bottom' } } },
        });
    }

    if (planDist && planDist.length) {
        new Chart(document.getElementById('planChart'), {
            type: 'bar',
            data: {
                labels: planDist.map((p) => p.currentPlanName || 'Sin plan'),
                datasets: [
                    {
                        label: 'Usuarios',
                        data: planDist.map((p) => num(p.user_count)),
                        backgroundColor: P.barColors(planDist.length),
                        borderWidth: 0,
                    },
                ],
            },
            options: {
                indexAxis: 'y',
                scales: { x: { beginAtZero: true } },
            },
        });
    }

    if (aptabaseEvents && aptabaseEvents.length) {
        new Chart(document.getElementById('aptabaseEventsChart'), {
            type: 'bar',
            data: {
                labels: aptabaseEvents.map((r) =>
                    String(r.event_name || '—').slice(0, 36),
                ),
                datasets: [
                    {
                        label: 'Ocurrencias',
                        data: aptabaseEvents.map((r) => num(r.cnt)),
                        backgroundColor: P.barColors(aptabaseEvents.length),
                        borderWidth: 0,
                    },
                ],
            },
            options: {
                indexAxis: 'y',
                scales: { x: { beginAtZero: true } },
            },
        });
    }

    if (aptabaseCountries && aptabaseCountries.length) {
        new Chart(document.getElementById('aptabaseCountriesChart'), {
            type: 'polarArea',
            data: {
                labels: aptabaseCountries.map((r) => r.country_name || '—'),
                datasets: [
                    {
                        data: aptabaseCountries.map((r) => num(r.cnt)),
                        backgroundColor: P.segmentColors(
                            aptabaseCountries.length,
                        ).map((c) => P.rgba(c, 0.72)),
                        borderWidth: 2,
                        borderColor: '#ffffff',
                    },
                ],
            },
            options: { plugins: { legend: { position: 'right' } } },
        });
    }

    if (topToursEngagement && topToursEngagement.length) {
        new Chart(document.getElementById('topToursChart'), {
            type: 'bar',
            data: {
                labels: topToursEngagement.map((r) =>
                    String(r.tour_name_en || r.tour_id || '—').slice(0, 32),
                ),
                datasets: [
                    {
                        label: 'Vistas página',
                        data: topToursEngagement.map((r) =>
                            num(r.tour_page_views),
                        ),
                        backgroundColor: P.rgba(P.pastel[2], 0.85),
                        borderWidth: 0,
                    },
                    {
                        label: 'Completados',
                        data: topToursEngagement.map((r) =>
                            num(r.tours_completed),
                        ),
                        backgroundColor: P.rgba(P.pastel[5], 0.9),
                        borderWidth: 0,
                    },
                ],
            },
            options: {
                responsive: true,
                scales: { y: { beginAtZero: true } },
                plugins: { legend: { position: 'bottom' } },
            },
        });
    }

    const MAP_MARKER_PX = 44;
    const map = L.map('map').setView([-34.6037, -58.3816], 3);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        noWrap: true,
    }).addTo(map);
    (mapData || []).forEach((user) => {
        const safeName = escapeHtml(user.name);
        const photoRef = user.photoUrl ?? user.photo;
        const iconHtml = mapAvatarHtml(photoRef, user.name, 'map-av--sm');
        const icon = L.divIcon({
            className: 'map-marker-avatar',
            html: iconHtml,
            iconSize: [MAP_MARKER_PX, MAP_MARKER_PX],
            iconAnchor: [MAP_MARKER_PX / 2, MAP_MARKER_PX / 2],
            popupAnchor: [0, -MAP_MARKER_PX / 2],
        });
        const popupHtml = `<div class="map-popup">${mapAvatarHtml(photoRef, user.name, 'map-av--lg')}<div class="map-popup-name">${safeName}</div></div>`;
        L.marker([user.lat, user.lng], { icon })
            .addTo(map)
            .bindPopup(popupHtml, { maxWidth: 280 });
    });

    const evEl = document.getElementById('map-events-48h');
    const evPoints = eventMapData || [];
    if (evEl) {
        const em = L.map('map-events-48h').setView([-15, -60], 2);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap',
            noWrap: true,
        }).addTo(em);
        if (evPoints.length) {
            const bounds = [];
            evPoints.forEach((u) => {
                const label =
                    (u.name && String(u.name).trim()) ||
                    (u.userId && String(u.userId)) ||
                    'Usuario';
                const safeLabel = escapeHtml(label);
                const safeId = escapeHtml(u.userId || '');
                const photoRef = u.photoUrl ?? u.photo;
                const iconHtml = mapAvatarHtml(photoRef, label, 'map-av--sm');
                const icon = L.divIcon({
                    className: 'map-marker-avatar',
                    html: iconHtml,
                    iconSize: [MAP_MARKER_PX, MAP_MARKER_PX],
                    iconAnchor: [MAP_MARKER_PX / 2, MAP_MARKER_PX / 2],
                    popupAnchor: [0, -MAP_MARKER_PX / 2],
                });
                const nameDiffersFromId =
                    u.userId &&
                    String(u.name || '').trim() !==
                        String(u.userId).trim();
                const idLine = nameDiffersFromId
                    ? `<div style="font-size:12px;color:#555;">ID: ${safeId}</div>`
                    : '';
                const countryLine =
                    u.countryName || u.countryCode
                        ? `<div style="font-size:12px;color:#666;margin-top:6px;">${escapeHtml(u.countryName || '')}${u.countryCode ? ` <span style="color:#999;">(${escapeHtml(u.countryCode)})</span>` : ''}</div>`
                        : '';
                const popupHtml =
                    `<div class="map-popup">` +
                    mapAvatarHtml(photoRef, label, 'map-av--lg') +
                    `<div class="map-popup-name">${safeLabel}</div>` +
                    idLine +
                    countryLine +
                    `</div>`;
                L.marker([u.lat, u.lng], { icon })
                    .addTo(em)
                    .bindPopup(popupHtml, { maxWidth: 280 });
                bounds.push([u.lat, u.lng]);
            });
            if (bounds.length === 1) {
                em.setView(bounds[0], 4);
            } else {
                em.fitBounds(bounds, { padding: [48, 48], maxZoom: 6 });
            }
        }
    }
})();
