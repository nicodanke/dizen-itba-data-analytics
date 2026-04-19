(function () {
    const P = window.DizenChartPalette;
    if (!P) return;

    const num = (x) => (x == null ? 0 : Number(x));

    const el = document.getElementById('tours-payload');
    if (!el || !el.textContent.trim()) return;
    let payload;
    try {
        payload = JSON.parse(el.textContent);
    } catch (e) {
        console.error('tours-payload JSON inválido', e);
        return;
    }

    const engagement = payload.engagement || [];
    const bookings = payload.bookings || [];

    if (engagement.length && document.getElementById('engagementScatterMeta')) {
        const scatter = engagement
            .filter((r) => num(r.tour_page_views) > 0 || num(r.tours_completed) > 0)
            .slice(0, 80)
            .map((r) => ({
                x: num(r.tour_page_views),
                y: num(r.tours_completed),
                label: (r.tour_name_en || r.tour_id || '').slice(0, 42),
            }));
        const pointColors = scatter.map((_, i) => P.cycle(i));
        new Chart(document.getElementById('engagementScatterMeta'), {
            type: 'scatter',
            data: {
                datasets: [
                    {
                        label: 'Vistas página vs completados',
                        data: scatter.map((p) => ({ x: p.x, y: p.y })),
                        backgroundColor: pointColors,
                        borderColor: pointColors.map((c) => P.rgba(c, 0.55)),
                        borderWidth: 1,
                        pointRadius: 7,
                        pointHoverRadius: 9,
                    },
                ],
            },
            options: {
                responsive: true,
                plugins: {
                    tooltip: {
                        callbacks: {
                            label(ctx) {
                                const i = ctx.dataIndex;
                                const p = scatter[i];
                                return p
                                    ? `${p.label}: ${p.x} vistas, ${p.y} completados`
                                    : '';
                            },
                        },
                    },
                },
                scales: {
                    x: { title: { display: true, text: 'Vistas de página' } },
                    y: {
                        beginAtZero: true,
                        title: { display: true, text: 'Tours completados' },
                    },
                },
            },
        });
    }

    if (bookings.length && document.getElementById('bookingsBarChart')) {
        const top = [...bookings]
            .sort((a, b) => num(b.confirmed_bookings) - num(a.confirmed_bookings))
            .slice(0, 14);
        const n = top.length;
        new Chart(document.getElementById('bookingsBarChart'), {
            type: 'bar',
            data: {
                labels: top.map(
                    (r) =>
                        (r.tour_name_en || r.tour_id || '—').slice(0, 28),
                ),
                datasets: [
                    {
                        label: 'Confirmadas',
                        data: top.map((r) => num(r.confirmed_bookings)),
                        backgroundColor: P.barColors(n).map((c) =>
                            P.rgba(c, 0.9),
                        ),
                        borderWidth: 0,
                    },
                    {
                        label: 'Total',
                        data: top.map((r) => num(r.total_bookings)),
                        backgroundColor: P.barColors(n).map((_, i) =>
                            P.rgba(P.pastel[(i + 8) % P.pastel.length], 0.45),
                        ),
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
})();
