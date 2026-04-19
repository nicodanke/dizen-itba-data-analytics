(function () {
    const P = window.DizenChartPalette;
    if (!P) return;

    const num = (x) => (x == null ? 0 : Number(x));

    const el = document.getElementById('silver-payload');
    if (!el || !el.textContent.trim()) return;
    let payload;
    try {
        payload = JSON.parse(el.textContent);
    } catch (e) {
        console.error('silver-payload JSON inválido', e);
        return;
    }

    const dayLabel = (d) => {
        if (d == null) return '';
        if (typeof d === 'object' && d.value !== undefined) return String(d.value);
        return String(d);
    };

    const eventsByDay = payload.eventsByDay || [];
    if (eventsByDay.length && document.getElementById('eventsByDayChart')) {
        const chronological = [...eventsByDay].reverse();
        new Chart(document.getElementById('eventsByDayChart'), {
            type: 'line',
            data: {
                labels: chronological.map((r) => dayLabel(r.day)),
                datasets: [
                    {
                        label: 'Eventos',
                        data: chronological.map((r) => num(r.cnt)),
                        borderColor: P.pastel[10],
                        backgroundColor: P.rgba(P.pastel[10], 0.28),
                        fill: true,
                        tension: 0.25,
                        pointBackgroundColor: chronological.map((_, i) =>
                            P.cycle(i + 3),
                        ),
                        pointBorderColor: '#fff',
                        pointBorderWidth: 2,
                        pointRadius: 4,
                    },
                ],
            },
            options: {
                responsive: true,
                scales: { y: { beginAtZero: true } },
            },
        });
    }

    const osDist = payload.osDist || [];
    if (osDist.length && document.getElementById('osChart')) {
        new Chart(document.getElementById('osChart'), {
            type: 'doughnut',
            data: {
                labels: osDist.map((r) => r.os_name || '—'),
                datasets: [
                    {
                        data: osDist.map((r) => num(r.cnt)),
                        backgroundColor: P.segmentColors(osDist.length),
                        borderWidth: 2,
                        borderColor: '#ffffff',
                    },
                ],
            },
            options: { plugins: { legend: { position: 'bottom' } } },
        });
    }

    const appVersions = payload.appVersions || [];
    if (appVersions.length && document.getElementById('appVersionChart')) {
        const nv = appVersions.length;
        new Chart(document.getElementById('appVersionChart'), {
            type: 'bar',
            data: {
                labels: appVersions.map((r) => r.app_version || '—'),
                datasets: [
                    {
                        label: 'Eventos',
                        data: appVersions.map((r) => num(r.cnt)),
                        backgroundColor: P.barColors(nv).map((c) =>
                            P.rgba(c, 0.85),
                        ),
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
})();
