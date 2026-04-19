const express = require('express');
const fs = require('fs');
const { BigQuery } = require('@google-cloud/bigquery');
const geoip = require('geoip-lite');
const path = require('path');

function readKeyfileProjectId() {
    const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (!keyPath || !fs.existsSync(keyPath)) return null;
    try {
        const key = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
        return key.project_id || null;
    } catch (_) {
        return null;
    }
}

function resolveProjectId() {
    const fromEnv =
        process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT_ID || '';
    const fromKey = readKeyfileProjectId();
    const placeholder = /^tu[_-]?proyecto$/i.test(fromEnv);
    if (fromEnv && !placeholder) return fromEnv;
    if (fromKey) return fromKey;
    if (fromEnv) return fromEnv;
    return 'tp-integrador-493700';
}

const PROJECT_ID = resolveProjectId();
const SILVER_DATASET =
    process.env.BQ_SILVER_DATASET || 'integrador_silver';
const GOLD_DATASET =
    process.env.BQ_GOLD_DATASET || 'integrador_gold';
const BQ_LOCATION =
    process.env.BQ_LOCATION || 'southamerica-east1';
const PORT = Number(process.env.PORT) || 3000;

const T_S = {
    aptabase: 'aptabase-events',
    bookings: 'bookings',
    sessions: 'sessions',
    tours: 'tours',
    users: 'users',
    dimCustomer: 'dim-customer',
    dimTour: 'dim-tour',
    factDaily: 'fact-daily-snapshot',
    factTourBookings: 'fact-tour-bookings',
    factTourEngagement: 'fact-tour-engagement',
    factUserAppUsage: 'fact-user-app-usage',
};

const bq = (dataset, table) => `\`${PROJECT_ID}.${dataset}.${table}\``;

/**
 * Intenta obtener un TIMESTAMP desde una columna Aptabase almacenada como STRING
 * (ISO-8601, epoch s/ms, etc.). Si la columna ya es TIMESTAMP, CAST a STRING y vuelve.
 */
function aptabaseColParsedTs(col) {
    const c = `\`${col}\``;
    const s = `COALESCE(TRIM(CAST(${c} AS STRING)), '')`;
    return `(
  COALESCE(
    IF(LENGTH(${s}) = 13 AND REGEXP_CONTAINS(${s}, r'^[0-9]+$'),
       TIMESTAMP_MILLIS(SAFE_CAST(${s} AS INT64)), NULL),
    IF(LENGTH(${s}) = 10 AND REGEXP_CONTAINS(${s}, r'^[0-9]+$'),
       TIMESTAMP_SECONDS(SAFE_CAST(${s} AS INT64)), NULL),
    SAFE.PARSE_TIMESTAMP('%Y-%m-%dT%H:%M:%E*S%Ez', NULLIF(${s}, '')),
    SAFE.PARSE_TIMESTAMP('%Y-%m-%dT%H:%M:%S%Ez', NULLIF(${s}, '')),
    SAFE.PARSE_TIMESTAMP('%Y-%m-%dT%H:%M:%S', NULLIF(${s}, '')),
    SAFE.PARSE_TIMESTAMP('%Y-%m-%d %H:%M:%S', NULLIF(${s}, '')),
    SAFE.PARSE_TIMESTAMP('%Y-%m-%d %H:%M:%S %Ez', NULLIF(${s}, '')),
    SAFE_CAST(NULLIF(${s}, '') AS TIMESTAMP)
  )
)`;
}

/** Instante del evento: timestamp → started_at → completed_at (columnas típicas de Aptabase). */
const APTABASE_EVENT_INSTANT = `COALESCE(${aptabaseColParsedTs('timestamp')}, ${aptabaseColParsedTs('started_at')}, ${aptabaseColParsedTs('completed_at')})`;

/** Tipos para filtros opcionales (@country …) cuando el valor puede ser null */
const TOUR_FILTER_PARAM_TYPES = {
    country: 'STRING',
    city: 'STRING',
    type: 'STRING',
    state: 'STRING',
};

const app = express();
const bigquery = new BigQuery({ projectId: PROJECT_ID });

function runQuery(sql, params, types) {
    const opts = { query: sql, location: BQ_LOCATION };
    if (params && Object.keys(params).length) {
        opts.params = params;
        if (types && Object.keys(types).length) opts.types = types;
    }
    return bigquery.query(opts);
}

/** Serializa valores de BigQuery (Date, BigQueryDate, Big) para JSON */
function bqVal(v) {
    if (v == null) return null;
    if (typeof v === 'bigint') return Number(v);
    if (typeof v === 'object' && v.constructor && v.constructor.name === 'Big')
        return v.toString();
    if (typeof v === 'object' && 'value' in v) return bqVal(v.value);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return v;
}

function rowsToJson(rows) {
    return (rows || []).map((row) => {
        const o = {};
        for (const [k, v] of Object.entries(row)) o[k] = bqVal(v);
        return o;
    });
}

function strOrNull(q) {
    const s = q == null ? '' : String(q).trim();
    return s === '' ? null : s;
}

function mapRowsToLocations(mapRows) {
    return mapRows
        .map((row) => {
            const ip = String(row.clientIP ?? '')
                .split(',')[0]
                .trim();
            const geo = ip ? geoip.lookup(ip) : null;
            const rawPhoto = row.photoUrl && String(row.photoUrl).trim();
            return {
                name: row.name || 'Usuario',
                photoUrl: rawPhoto || null,
                lat: geo ? geo.ll[0] : null,
                lng: geo ? geo.ll[1] : null,
            };
        })
        .filter((u) => u.lat !== null);
}

let countryCentroidsCache;
function loadCountryCentroids() {
    if (!countryCentroidsCache) {
        const p = path.join(__dirname, 'data', 'country-centroids.json');
        countryCentroidsCache = JSON.parse(fs.readFileSync(p, 'utf8'));
    }
    return countryCentroidsCache;
}

/** Códigos que a veces vienen distinto al ISO2 del dataset de centroides */
const ISO2_ALIASES = { UK: 'GB', EL: 'GR' };

/** Separa ligeramente marcadores en el mismo país (grados ≈ decenas de km). */
function jitterLatLng(lat, lng, index) {
    const golden = 2.39996322972865332;
    const r = 0.09 + (index % 9) * 0.038;
    const angle = index * golden;
    const cosLat = Math.cos((lat * Math.PI) / 180) || 1;
    return [
        lat + r * Math.cos(angle) * 0.42,
        lng + (r * Math.sin(angle) * 0.42) / cosLat,
    ];
}

function mapAptabase48hUserRowsToMarkers(rows) {
    const centroids = loadCountryCentroids();
    return (rows || [])
        .map((row, index) => {
            let code = String(row.country_code ?? '')
                .trim()
                .toUpperCase();
            if (ISO2_ALIASES[code]) code = ISO2_ALIASES[code];
            const ll = centroids[code];
            if (!ll) return null;
            const uidRaw = bqVal(row.user_id);
            const uid =
                uidRaw != null ? String(uidRaw).trim() : '';
            if (!uid) return null;
            const dn = bqVal(row.display_name);
            const rawName = dn != null ? String(dn).trim() : '';
            const displayName = rawName || uid;
            const ph = bqVal(row.photo_url);
            const rawPhoto = ph != null ? String(ph).trim() : '';
            const [lat, lng] = jitterLatLng(ll[0], ll[1], index);
            const cname = bqVal(row.country_name);
            return {
                lat,
                lng,
                name: displayName,
                userId: uid,
                photoUrl: rawPhoto || null,
                countryName: cname != null ? String(cname) : '',
                countryCode: code,
            };
        })
        .filter(Boolean);
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', async (req, res) => {
    try {
        const factTrendQuery = `SELECT processing_date,
                                       total_active_users,
                                       premium_users,
                                       verified_users,
                                       total_bookings,
                                       confirmed_bookings,
                                       total_active_tours
                                FROM ${bq(GOLD_DATASET, T_S.factDaily)}
                                ORDER BY processing_date ASC
                                LIMIT 60`;

        const kpiQuery = `SELECT processing_date,
                                 total_active_users,
                                 premium_users,
                                 verified_users,
                                 total_bookings,
                                 confirmed_bookings,
                                 total_active_tours
                          FROM ${bq(GOLD_DATASET, T_S.factDaily)}
                          ORDER BY processing_date DESC
                          LIMIT 1`;

        const planDistQuery = `SELECT currentPlanName, COUNT(*) AS user_count
                               FROM ${bq(GOLD_DATASET, T_S.dimCustomer)}
                               WHERE NOT COALESCE(is_deleted, FALSE)
                               GROUP BY currentPlanName`;

        const bookingStatusQuery = `SELECT status, COUNT(*) AS cnt
                                      FROM ${bq(SILVER_DATASET, T_S.bookings)}
                                      WHERE NOT is_deleted
                                      GROUP BY status`;

        const bookingsPerDayQuery = `SELECT DATE(SAFE_CAST(createdAt AS TIMESTAMP)) AS day,
                                            COUNT(*) AS bookings
                                     FROM ${bq(SILVER_DATASET, T_S.bookings)}
                                     WHERE NOT is_deleted
                                       AND createdAt IS NOT NULL
                                     GROUP BY 1
                                     ORDER BY day ASC
                                     LIMIT 60`;

        const topCustomersQuery = `SELECT d.user_id,
                                          d.email,
                                          d.currentPlanName,
                                          d.total_sessions,
                                          d.total_bookings,
                                          d.distinct_tours_booked,
                                          d.app_login_count,
                                          d.app_tour_page_views,
                                          d.app_tours_completed,
                                          u.name AS displayName,
                                          u.photoUrl
                                   FROM ${bq(GOLD_DATASET, T_S.dimCustomer)} d
                                   LEFT JOIN ${bq(SILVER_DATASET, T_S.users)} u ON u.id = d.user_id
                                   WHERE NOT COALESCE(d.is_deleted, FALSE)
                                   ORDER BY d.total_sessions DESC
                                   LIMIT 12`;

        const userGalleryQuery = `SELECT u.id, u.name, u.photoUrl
                                  FROM ${bq(SILVER_DATASET, T_S.users)} u
                                  WHERE NOT u.is_deleted
                                  ORDER BY u.name ASC
                                  LIMIT 36`;

        const mapQuery = `SELECT u.name, u.photoUrl, s.clientIP
                          FROM ${bq(SILVER_DATASET, T_S.users)} u
                          JOIN ${bq(SILVER_DATASET, T_S.sessions)} s ON u.id = s.userId
                          WHERE NOT u.is_deleted AND NOT s.is_deleted`;

        const aptabaseEventsQuery = `SELECT event_name, COUNT(*) AS cnt
                                     FROM ${bq(SILVER_DATASET, T_S.aptabase)}
                                     GROUP BY event_name
                                     ORDER BY cnt DESC
                                     LIMIT 14`;

        const aptabaseCountriesQuery = `SELECT country_name, COUNT(*) AS cnt
                                        FROM ${bq(SILVER_DATASET, T_S.aptabase)}
                                        WHERE country_name IS NOT NULL AND country_name != ''
                                        GROUP BY country_name
                                        ORDER BY cnt DESC
                                        LIMIT 12`;

        const topToursEngagementQuery = `SELECT tour_name_en,
                                                tour_city,
                                                tour_country,
                                                tour_page_views,
                                                tour_map_views,
                                                tours_started,
                                                tours_completed,
                                                distinct_users_with_events,
                                                rank_by_page_views
                                         FROM ${bq(GOLD_DATASET, T_S.factTourEngagement)}
                                         WHERE as_of_date = (SELECT MAX(as_of_date) FROM ${bq(GOLD_DATASET, T_S.factTourEngagement)})
                                           AND NOT COALESCE(tour_is_deleted, FALSE)
                                         ORDER BY tour_page_views DESC NULLS LAST
                                         LIMIT 12`;

        const sessionsCountQuery = `SELECT COUNT(*) AS session_count
                                    FROM ${bq(SILVER_DATASET, T_S.sessions)}
                                    WHERE NOT is_deleted`;

        const aptabaseEventsTotalQuery = `SELECT COUNT(*) AS event_count
                                          FROM ${bq(SILVER_DATASET, T_S.aptabase)}`;

        const aptabase48hUsersForMapQuery = `WITH raw AS (
            SELECT
                CAST(user_id AS STRING) AS user_id,
                UPPER(TRIM(country_code)) AS country_code,
                country_name,
                (${APTABASE_EVENT_INSTANT}) AS event_ts
            FROM ${bq(SILVER_DATASET, T_S.aptabase)}
            WHERE (${APTABASE_EVENT_INSTANT}) IS NOT NULL
              AND (${APTABASE_EVENT_INSTANT}) >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 48 HOUR)
              AND user_id IS NOT NULL
              AND TRIM(CAST(user_id AS STRING)) != ''
              AND country_code IS NOT NULL
              AND TRIM(country_code) != ''
        ),
        ev AS (
            SELECT
                user_id,
                country_code,
                ANY_VALUE(country_name) AS country_name,
                MAX(event_ts) AS last_ts
            FROM raw
            GROUP BY user_id, country_code
        ),
        pick AS (
            SELECT
                user_id,
                country_code,
                country_name,
                ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY last_ts DESC) AS rn
            FROM ev
        )
        SELECT p.user_id,
               p.country_code,
               p.country_name,
               u.name AS display_name,
               u.photoUrl AS photo_url
        FROM pick p
        LEFT JOIN ${bq(SILVER_DATASET, T_S.users)} u
          ON CAST(u.id AS STRING) = p.user_id
         AND NOT u.is_deleted
        WHERE p.rn = 1`;

        const aptabase48hTotalQuery = `SELECT COUNT(*) AS event_count_48h
                                       FROM ${bq(SILVER_DATASET, T_S.aptabase)}
                                       WHERE (${APTABASE_EVENT_INSTANT}) IS NOT NULL
                                         AND (${APTABASE_EVENT_INSTANT}) >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 48 HOUR)`;

        const [
            [factTrend],
            [kpiRows],
            [planDist],
            [bookingStatus],
            [bookingsPerDay],
            [topCustomers],
            [userGallery],
            [mapRows],
            [aptabaseEvents],
            [aptabaseCountries],
            [topToursEngagement],
            [sessionsCountRows],
            [aptabaseTotalRows],
            [aptabase48hUsersRows],
            [aptabase48hTotalRow],
        ] = await Promise.all([
            runQuery(factTrendQuery),
            runQuery(kpiQuery),
            runQuery(planDistQuery),
            runQuery(bookingStatusQuery),
            runQuery(bookingsPerDayQuery),
            runQuery(topCustomersQuery),
            runQuery(userGalleryQuery),
            runQuery(mapQuery),
            runQuery(aptabaseEventsQuery),
            runQuery(aptabaseCountriesQuery),
            runQuery(topToursEngagementQuery),
            runQuery(sessionsCountQuery),
            runQuery(aptabaseEventsTotalQuery),
            runQuery(aptabase48hUsersForMapQuery),
            runQuery(aptabase48hTotalQuery),
        ]);

        const aptabase48hTotal = Number(
            aptabase48hTotalRow[0]?.event_count_48h ?? 0,
        );
        const eventMapData = mapAptabase48hUserRowsToMarkers(aptabase48hUsersRows);

        res.render('index', {
            activePage: 'home',
            headerSubtitle: kpiRows[0]
                ? `Snapshot gold · ${bqVal(kpiRows[0].processing_date)}`
                : 'Datos desde BigQuery (gold + silver)',
            kpis: kpiRows[0] || null,
            factTrend,
            planDist,
            bookingStatus,
            bookingsPerDay,
            topCustomers,
            userGallery,
            mapData: mapRowsToLocations(mapRows),
            aptabaseEvents,
            aptabaseCountries,
            topToursEngagement,
            silverKpis: {
                sessionCount: sessionsCountRows[0]?.session_count ?? 0,
                aptabaseEventCount: aptabaseTotalRows[0]?.event_count ?? 0,
            },
            aptabase48hTotal,
            eventMapData,
        });
    } catch (error) {
        console.error('Error en BigQuery:', error);
        res.status(500).send('Error cargando el dashboard');
    }
});

async function loadTourDimFilters() {
    const countryQ = `SELECT DISTINCT country AS v
                      FROM ${bq(GOLD_DATASET, T_S.dimTour)}
                      WHERE NOT COALESCE(is_deleted, FALSE)
                        AND country IS NOT NULL AND TRIM(country) != ''
                      ORDER BY 1`;
    const cityQ = `SELECT DISTINCT city AS v
                   FROM ${bq(GOLD_DATASET, T_S.dimTour)}
                   WHERE NOT COALESCE(is_deleted, FALSE)
                     AND city IS NOT NULL AND TRIM(city) != ''
                   ORDER BY 1
                   LIMIT 400`;
    const typeQ = `SELECT DISTINCT type AS v
                   FROM ${bq(GOLD_DATASET, T_S.dimTour)}
                   WHERE NOT COALESCE(is_deleted, FALSE)
                     AND type IS NOT NULL AND TRIM(type) != ''
                   ORDER BY 1`;
    const stateQ = `SELECT DISTINCT state AS v
                    FROM ${bq(GOLD_DATASET, T_S.dimTour)}
                    WHERE NOT COALESCE(is_deleted, FALSE)
                      AND state IS NOT NULL AND TRIM(state) != ''
                    ORDER BY 1`;
    const [[countries], [cities], [types], [states]] = await Promise.all([
        runQuery(countryQ),
        runQuery(cityQ),
        runQuery(typeQ),
        runQuery(stateQ),
    ]);
    return {
        countries: (countries || []).map((r) => r.v).filter(Boolean),
        cities: (cities || []).map((r) => r.v).filter(Boolean),
        types: (types || []).map((r) => r.v).filter(Boolean),
        states: (states || []).map((r) => r.v).filter(Boolean),
    };
}

app.get('/tours', async (req, res) => {
    try {
        const country = strOrNull(req.query.country);
        const city = strOrNull(req.query.city);
        const type = strOrNull(req.query.type);
        const state = strOrNull(req.query.state);

        const filters = await loadTourDimFilters();

        const engagementSql = `SELECT tour_id,
                                        tour_name_en,
                                        tour_city,
                                        tour_country,
                                        tour_type,
                                        tour_state,
                                        tour_required_plan,
                                        tour_page_views,
                                        tour_map_views,
                                        tours_started,
                                        tours_completed,
                                        distinct_users_with_events,
                                        rank_by_page_views,
                                        rank_by_map_views,
                                        rank_by_completions,
                                        rank_by_starts,
                                        as_of_date
                                 FROM ${bq(GOLD_DATASET, T_S.factTourEngagement)}
                                 WHERE as_of_date = (SELECT MAX(as_of_date) FROM ${bq(GOLD_DATASET, T_S.factTourEngagement)})
                                   AND NOT COALESCE(tour_is_deleted, FALSE)
                                   AND (@country IS NULL OR tour_country = @country)
                                   AND (@city IS NULL OR tour_city = @city)
                                   AND (@type IS NULL OR tour_type = @type)
                                   AND (@state IS NULL OR tour_state = @state)
                                 ORDER BY rank_by_page_views ASC NULLS LAST
                                 LIMIT 120`;

        const bookingsSql = `SELECT b.tour_id,
                                    b.total_bookings,
                                    b.confirmed_bookings,
                                    b.distinct_users_with_bookings,
                                    b.as_of_date,
                                    d.tour_name_en,
                                    d.city AS dim_city,
                                    d.country AS dim_country,
                                    d.type AS dim_type,
                                    d.state AS dim_state
                             FROM ${bq(GOLD_DATASET, T_S.factTourBookings)} b
                             LEFT JOIN ${bq(GOLD_DATASET, T_S.dimTour)} d ON d.tour_id = b.tour_id
                             WHERE b.as_of_date = (SELECT MAX(as_of_date) FROM ${bq(GOLD_DATASET, T_S.factTourBookings)})
                               AND (d.tour_id IS NULL OR NOT COALESCE(d.is_deleted, FALSE))
                               AND (@country IS NULL OR d.country = @country)
                               AND (@city IS NULL OR d.city = @city)
                               AND (@type IS NULL OR d.type = @type)
                               AND (@state IS NULL OR d.state = @state)
                             ORDER BY b.total_bookings DESC NULLS LAST
                             LIMIT 120`;

        const params = {
            country,
            city,
            type,
            state,
        };

        const [[engagementRows], [bookingRows]] = await Promise.all([
            runQuery(engagementSql, params, TOUR_FILTER_PARAM_TYPES),
            runQuery(bookingsSql, params, TOUR_FILTER_PARAM_TYPES),
        ]);

        const maxEngagementDate = engagementRows[0]?.as_of_date;
        const maxBookingDate = bookingRows[0]?.as_of_date;

        res.render('tours', {
            activePage: 'tours',
            headerSubtitle:
                'Engagement y reservas por tour (gold) · filtros por dimensión',
            filters,
            query: { country, city, type, state },
            engagementRows,
            bookingRows,
            maxEngagementDate: bqVal(maxEngagementDate),
            maxBookingDate: bqVal(maxBookingDate),
            engagementPayload: rowsToJson(engagementRows),
            bookingPayload: rowsToJson(bookingRows),
        });
    } catch (error) {
        console.error('Error /tours:', error);
        res.status(500).send('Error cargando tours');
    }
});

app.get('/usage', async (req, res) => {
    try {
        const limit = Math.min(
            80,
            Math.max(10, parseInt(String(req.query.limit || '40'), 10) || 40),
        );

        const usageSql = `SELECT u.user_id,
                                 u.login_count,
                                 u.tour_page_views,
                                 u.tour_map_views,
                                 u.tours_started,
                                 u.tours_completed,
                                 u.total_app_events,
                                 u.as_of_date,
                                 c.email,
                                 c.currentPlanName,
                                 c.total_bookings AS customer_total_bookings,
                                 c.total_sessions AS customer_total_sessions
                          FROM ${bq(GOLD_DATASET, T_S.factUserAppUsage)} u
                          LEFT JOIN ${bq(GOLD_DATASET, T_S.dimCustomer)} c
                            ON c.user_id = u.user_id AND NOT COALESCE(c.is_deleted, FALSE)
                          WHERE u.as_of_date = (SELECT MAX(as_of_date) FROM ${bq(GOLD_DATASET, T_S.factUserAppUsage)})
                          ORDER BY u.total_app_events DESC
                          LIMIT ${limit}`;

        const [[usageRows], [maxDateRow]] = await Promise.all([
            runQuery(usageSql),
            runQuery(
                `SELECT MAX(as_of_date) AS d FROM ${bq(GOLD_DATASET, T_S.factUserAppUsage)}`,
            ),
        ]);

        const asOf = maxDateRow[0]?.d;

        res.render('usage', {
            activePage: 'usage',
            headerSubtitle: `Uso agregado en la app (gold.fact-user-app-usage) · ${bqVal(asOf) || ''}`,
            usageRows,
            limit,
            asOfDate: bqVal(asOf),
            usagePayload: rowsToJson(usageRows),
        });
    } catch (error) {
        console.error('Error /usage:', error);
        res.status(500).send('Error cargando uso de la app');
    }
});

app.get('/silver', async (req, res) => {
    try {
        const osQuery = `SELECT os_name, COUNT(*) AS cnt
                         FROM ${bq(SILVER_DATASET, T_S.aptabase)}
                         WHERE os_name IS NOT NULL AND TRIM(os_name) != ''
                         GROUP BY os_name
                         ORDER BY cnt DESC
                         LIMIT 12`;

        const appVersionQuery = `SELECT app_version, COUNT(*) AS cnt
                                 FROM ${bq(SILVER_DATASET, T_S.aptabase)}
                                 WHERE app_version IS NOT NULL AND TRIM(app_version) != ''
                                 GROUP BY app_version
                                 ORDER BY cnt DESC
                                 LIMIT 12`;

        const eventsByDayQuery = `SELECT DATE((${APTABASE_EVENT_INSTANT})) AS day,
                                         COUNT(*) AS cnt
                                  FROM ${bq(SILVER_DATASET, T_S.aptabase)}
                                  WHERE (${APTABASE_EVENT_INSTANT}) IS NOT NULL
                                  GROUP BY 1
                                  HAVING day IS NOT NULL
                                  ORDER BY day DESC
                                  LIMIT 45`;

        const toursSilverCountQuery = `SELECT COUNT(*) AS n
                                       FROM ${bq(SILVER_DATASET, T_S.tours)}
                                       WHERE NOT is_deleted`;

        const usersSilverCountQuery = `SELECT COUNT(*) AS n
                                       FROM ${bq(SILVER_DATASET, T_S.users)}
                                       WHERE NOT is_deleted`;

        const bookingsSilverCountQuery = `SELECT COUNT(*) AS n
                                          FROM ${bq(SILVER_DATASET, T_S.bookings)}
                                          WHERE NOT is_deleted`;

        const [
            [osDist],
            [appVersions],
            [eventsByDay],
            [toursN],
            [usersN],
            [bookingsN],
        ] = await Promise.all([
            runQuery(osQuery),
            runQuery(appVersionQuery),
            runQuery(eventsByDayQuery),
            runQuery(toursSilverCountQuery),
            runQuery(usersSilverCountQuery),
            runQuery(bookingsSilverCountQuery),
        ]);

        res.render('silver', {
            activePage: 'silver',
            headerSubtitle: 'Eventos Aptabase y volúmenes en tablas silver',
            osDist,
            appVersions,
            eventsByDay,
            silverCounts: {
                tours: toursN[0]?.n ?? 0,
                users: usersN[0]?.n ?? 0,
                bookings: bookingsN[0]?.n ?? 0,
            },
            silverPayload: {
                osDist: rowsToJson(osDist),
                appVersions: rowsToJson(appVersions),
                eventsByDay: rowsToJson(eventsByDay),
            },
        });
    } catch (error) {
        console.error('Error /silver:', error);
        res.status(500).send('Error cargando capa silver');
    }
});

app.get('/api/tour-engagement', async (req, res) => {
    try {
        const country = strOrNull(req.query.country);
        const city = strOrNull(req.query.city);
        const type = strOrNull(req.query.type);
        const state = strOrNull(req.query.state);
        const sql = `SELECT tour_id,
                            tour_name_en,
                            tour_city,
                            tour_country,
                            tour_type,
                            tour_state,
                            tour_page_views,
                            tour_map_views,
                            tours_started,
                            tours_completed,
                            distinct_users_with_events,
                            rank_by_page_views
                     FROM ${bq(GOLD_DATASET, T_S.factTourEngagement)}
                     WHERE as_of_date = (SELECT MAX(as_of_date) FROM ${bq(GOLD_DATASET, T_S.factTourEngagement)})
                       AND NOT COALESCE(tour_is_deleted, FALSE)
                       AND (@country IS NULL OR tour_country = @country)
                       AND (@city IS NULL OR tour_city = @city)
                       AND (@type IS NULL OR tour_type = @type)
                       AND (@state IS NULL OR tour_state = @state)
                     ORDER BY rank_by_page_views ASC NULLS LAST
                     LIMIT 200`;
        const [rows] = await runQuery(
            sql,
            {
                country,
                city,
                type,
                state,
            },
            TOUR_FILTER_PARAM_TYPES,
        );
        res.json({ rows: rowsToJson(rows) });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'query_failed' });
    }
});

app.listen(PORT, () =>
    console.log(`Dizen Analytics corriendo en http://localhost:${PORT}`),
);
