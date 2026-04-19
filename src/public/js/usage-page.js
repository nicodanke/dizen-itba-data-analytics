(function () {
    const P = window.DizenChartPalette;
    if (!P) return;

    const num = (x) => (x == null ? 0 : Number(x));

    const el = document.getElementById('usage-payload');
    if (!el || !el.textContent.trim()) return;
    let payload;
    try {
        payload = JSON.parse(el.textContent);
    } catch (e) {
        console.error('usage-payload JSON inválido', e);
        return;
    }

    const rows = payload.rows || [];
    if (!rows.length || !document.getElementById('usageBarChart')) return;

    const top = rows.slice(0, 20);
    const labels = top.map((r) => {
        const e = r.email || r.user_id || '—';
        return String(e).slice(0, 24);
    });
    const n = top.length;

    new Chart(document.getElementById('usageBarChart'), {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: 'Eventos en la app',
                    data: top.map((r) => num(r.total_app_events)),
                    backgroundColor: P.barColors(n).map((c) => P.rgba(c, 0.82)),
                    borderColor: P.barColors(n),
                    borderWidth: 1,
                },
            ],
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            scales: { x: { beginAtZero: true } },
        },
    });
})();
