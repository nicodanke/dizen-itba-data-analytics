/**
 * Pastel colors from CSS (--chart-pastel-0 … 15) with hex fallbacks.
 * Use cycle(i) for rotating; barColors(n), segmentColors(n) for arrays.
 */
(function (global) {
    const FALLBACK = [
        '#b5e8dc',
        '#ffd8c9',
        '#dcc8f0',
        '#b8dff5',
        '#ffc8c4',
        '#fff0b8',
        '#cfd4ff',
        '#ffd4c4',
        '#d4ecb8',
        '#edd5f5',
        '#c4f0f5',
        '#ffe8c9',
        '#f8c8dc',
        '#c8ebe0',
        '#f5f0c4',
        '#d8d4f8',
    ];

    function load(root) {
        const out = [];
        for (let i = 0; i < 16; i++) {
            const name = `--chart-pastel-${i}`;
            const raw = root.getPropertyValue(name).trim();
            out.push(raw || FALLBACK[i]);
        }
        return out;
    }

    function hexToRgba(hex, alpha) {
        const h = String(hex).replace('#', '');
        if (h.length !== 6) return `rgba(180, 200, 190, ${alpha})`;
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return `rgba(${r},${g},${b},${alpha})`;
    }

    const root = getComputedStyle(document.documentElement);
    const pastel = load(root);

    global.DizenChartPalette = {
        pastel,
        cycle: (i) => pastel[Math.abs(i) % pastel.length],
        barColors: (n) =>
            Array.from({ length: n }, (_, i) => pastel[i % pastel.length]),
        segmentColors: (n) =>
            Array.from({ length: n }, (_, i) => pastel[i % pastel.length]),
        rgba: hexToRgba,
    };
})(typeof window !== 'undefined' ? window : globalThis);
