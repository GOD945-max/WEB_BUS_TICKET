// src/models/trip.model.js  (TV3 - Nhóm 3)
// Toàn bộ SQL cho trips, trip_stops, vòng đời chuyến, tìm kiếm & chi tiết chuyến.
const db = require('../config/db');
const pool = db.pool || db; // config/db.js của TV1 có thể export { pool } hoặc chính pool

// Schema dùng TIMESTAMP (không múi giờ). Dữ liệu seed Kaggle ghi giờ bằng NOW() + INTERVAL,
// tức là giờ theo múi giờ của phiên PostgreSQL. LOCALTIMESTAMP cũng là giờ theo múi giờ đó,
// nên so sánh luôn cùng hệ quy chiếu với dữ liệu, bất kể DB đặt múi giờ nào.
// YÊU CẦU: đặt múi giờ PostgreSQL = Asia/Ho_Chi_Minh để giờ hiển thị trùng giờ thật tại Việt Nam
// (docker-compose: PGTZ/TZ = Asia/Ho_Chi_Minh, hoặc ALTER DATABASE ... SET timezone TO 'Asia/Ho_Chi_Minh').
const NOW_VN = 'LOCALTIMESTAMP';

// Tìm kiếm không phân biệt dấu ("Ha" khớp "Hà Nội", "Da Lat" khớp "Đà Lạt") bằng extension unaccent.
// Tự thử bật extension; nếu máy chủ DB không có thì quay về ILIKE thường, không làm hỏng chức năng.
let unaccentReady = null;
async function ensureUnaccent() {
  if (unaccentReady !== null) return unaccentReady;
  const works = async () => {
    try { await pool.query("SELECT unaccent('Hà')"); return true; } catch (e) { return false; }
  };
  if (await works()) return (unaccentReady = true);
  try { await pool.query('CREATE EXTENSION IF NOT EXISTS unaccent'); } catch (e) { /* không đủ quyền hoặc thiếu contrib */ }
  return (unaccentReady = await works());
}
// Dấu ? sẽ được thay bằng tham số $n do hàm gọi quyết định
const likeCol = (col, ua) => (ua ? `unaccent(${col}) ILIKE unaccent(?)` : `${col} ILIKE ?`);

/* ================================================================
 * A. NHÓM HÀM CHO ADMIN
 * ================================================================ */

// Dữ liệu đổ vào các ô chọn ở form tạo chuyến (tuyến, xe đang hoạt động, bến)
async function getFormOptions() {
  const [routes, buses, stations] = await Promise.all([
    pool.query('SELECT id, name, base_price FROM routes WHERE is_active ORDER BY name'),
    pool.query(
      `SELECT b.id, b.license_plate, b.bus_type, sl.total_seats
         FROM buses b JOIN seat_layouts sl ON sl.id = b.seat_layout_id
        WHERE b.status = 'active' ORDER BY b.license_plate`
    ),
    pool.query('SELECT id, name, province FROM stations WHERE is_active ORDER BY province, name')
  ]);
  return { routes: routes.rows, buses: buses.rows, stations: stations.rows };
}

async function getAllTripsForAdmin() {
  const { rows } = await pool.query(
    `SELECT t.*, r.name AS route_name, b.license_plate, b.bus_type, sl.total_seats,
            (SELECT COUNT(*) FROM tickets tk
              WHERE tk.trip_id = t.id AND tk.status IN ('held','paid','checked_in'))::int AS booked_seats,
            (SELECT COUNT(*) FROM trip_stops s
              WHERE s.trip_id = t.id AND s.stop_type = 'pickup')::int AS pickup_count,
            (SELECT COUNT(*) FROM trip_stops s
              WHERE s.trip_id = t.id AND s.stop_type = 'dropoff')::int AS dropoff_count
       FROM trips t
       JOIN routes r ON r.id = t.route_id
       LEFT JOIN buses b ON b.id = t.bus_id
       LEFT JOIN seat_layouts sl ON sl.id = b.seat_layout_id
      ORDER BY t.departure_time DESC`
  );
  return rows;
}

async function createTripDraft({ routeId, busId, departureTime, arrivalTime, ticketPrice }) {
  const { rows } = await pool.query(
    `INSERT INTO trips (route_id, bus_id, departure_time, arrival_time, ticket_price, status)
     VALUES ($1, $2, $3, $4, $5, 'draft') RETURNING *`,
    [routeId, busId || null, departureTime, arrivalTime, ticketPrice]
  );
  return rows[0];
}

async function getTripById(tripId) {
  const { rows } = await pool.query('SELECT * FROM trips WHERE id = $1', [tripId]);
  return rows[0] || null;
}

async function getTripStops(tripId) {
  const { rows } = await pool.query(
    `SELECT s.id, s.trip_id, s.station_id, s.stop_type, s.stop_time, s.stop_order,
            st.name AS station_name, st.province, st.address
       FROM trip_stops s JOIN stations st ON st.id = s.station_id
      WHERE s.trip_id = $1
      ORDER BY s.stop_order, s.stop_time`,
    [tripId]
  );
  return rows;
}

// Trả về { [tripId]: [stops...] } để schedule.ejs dựng modal cho từng chuyến chỉ với 1 query
async function getStopsGroupedByTrip() {
  const { rows } = await pool.query(
    `SELECT s.id, s.trip_id, s.station_id, s.stop_type, s.stop_time, s.stop_order,
            st.name AS station_name, st.province
       FROM trip_stops s JOIN stations st ON st.id = s.station_id
      ORDER BY s.trip_id, s.stop_order, s.stop_time`
  );
  const grouped = {};
  rows.forEach(r => { (grouped[r.trip_id] = grouped[r.trip_id] || []).push(r); });
  return grouped;
}

async function addTripStop({ tripId, stationId, stopType, stopTime, stopOrder }) {
  const trip = await getTripById(tripId);
  if (!trip) throw new Error('Không tìm thấy chuyến xe.');
  if (!['draft', 'active'].includes(trip.status))
    throw new Error('Chỉ được chỉnh điểm dừng khi chuyến ở trạng thái nháp hoặc đang mở bán.');
  if (!['pickup', 'dropoff'].includes(stopType)) throw new Error('Loại điểm dừng không hợp lệ.');

  const dup = await pool.query(
    'SELECT 1 FROM trip_stops WHERE trip_id = $1 AND station_id = $2 AND stop_type = $3',
    [tripId, stationId, stopType]
  );
  if (dup.rowCount) throw new Error('Bến này đã được thêm với cùng loại điểm dừng.');

  const { rows } = await pool.query(
    `INSERT INTO trip_stops (trip_id, station_id, stop_type, stop_time, stop_order)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [tripId, stationId, stopType, stopTime, stopOrder]
  );
  return rows[0];
}

async function deleteTripStop(stopId) {
  const { rows } = await pool.query(
    `SELECT s.id, s.trip_id, s.stop_type, t.status
       FROM trip_stops s JOIN trips t ON t.id = s.trip_id WHERE s.id = $1`,
    [stopId]
  );
  const stop = rows[0];
  if (!stop) throw new Error('Không tìm thấy điểm dừng.');
  if (!['draft', 'active'].includes(stop.status))
    throw new Error('Không thể xóa điểm dừng của chuyến đã xuất bến, hoàn thành hoặc đã hủy.');

  // Chuyến đang mở bán phải luôn còn ít nhất 1 điểm đón và 1 điểm trả
  if (stop.status === 'active') {
    const left = await pool.query(
      'SELECT COUNT(*)::int AS n FROM trip_stops WHERE trip_id = $1 AND stop_type = $2 AND id <> $3',
      [stop.trip_id, stop.stop_type, stopId]
    );
    if (left.rows[0].n === 0)
      throw new Error('Chuyến đang mở bán phải còn ít nhất 1 điểm đón và 1 điểm trả.');
  }
  await pool.query('DELETE FROM trip_stops WHERE id = $1', [stopId]);
  return stop.trip_id;
}

/* ----------------------------------------------------------------
 * Vòng đời chuyến (đúng Hình 1 của đề bài)
 *   draft     -> active | cancelled
 *   active    -> departed | cancelled
 *   departed  -> completed
 *   completed, cancelled -> (kết thúc)
 * ---------------------------------------------------------------- */
const ALLOWED_TRANSITIONS = {
  draft: ['active', 'cancelled'],
  active: ['departed', 'cancelled'],
  departed: ['completed'],
  completed: [],
  cancelled: []
};

async function updateTripStatus(tripId, newStatus) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query('SELECT * FROM trips WHERE id = $1 FOR UPDATE', [tripId]);
    const trip = rows[0];
    if (!trip) throw new Error('Không tìm thấy chuyến xe.');

    const allowed = ALLOWED_TRANSITIONS[trip.status] || [];
    if (!allowed.includes(newStatus))
      throw new Error(`Không thể chuyển chuyến từ "${trip.status}" sang "${newStatus}".`);

    // draft -> active: cần xe đang hoạt động + ít nhất 1 điểm đón và 1 điểm trả
    if (newStatus === 'active') {
      if (!trip.bus_id) throw new Error('Chuyến chưa được gán xe.');
      const bus = await client.query('SELECT status FROM buses WHERE id = $1', [trip.bus_id]);
      if (!bus.rows[0] || bus.rows[0].status !== 'active')
        throw new Error('Xe được gán đang bảo trì hoặc không tồn tại.');

      const stops = await client.query(
        'SELECT DISTINCT stop_type FROM trip_stops WHERE trip_id = $1', [tripId]
      );
      const types = stops.rows.map(r => r.stop_type);
      if (!types.includes('pickup') || !types.includes('dropoff'))
        throw new Error('Cần thêm ít nhất 1 điểm đón và 1 điểm trả trước khi mở bán.');
    }

    // hủy chuyến: hoàn tiền 100% cho đơn đã thanh toán (paid), đơn đang giữ (pending) hủy với refund_amount = 0
    if (newStatus === 'cancelled') {
      await client.query(
        `UPDATE bookings
            SET status = 'cancelled',
                hold_expires_at = NULL,
                refund_amount = CASE WHEN status = 'paid' THEN total_amount ELSE 0 END
          WHERE trip_id = $1 AND status IN ('pending', 'paid')`,
        [tripId]
      );
      await client.query(
        `UPDATE tickets SET status = 'cancelled'
          WHERE trip_id = $1 AND status IN ('held', 'paid')`,
        [tripId]
      );
    }

    await client.query('UPDATE trips SET status = $2 WHERE id = $1', [tripId, newStatus]);
    await client.query('COMMIT');
    return { id: tripId, from: trip.status, to: newStatus };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/* ================================================================
 * B. NHÓM HÀM CHO KHÁCH HÀNG
 * ================================================================ */

// Gợi ý tỉnh/thành và tên bến khớp từ khóa (autocomplete), không phân biệt dấu
async function suggestProvinces(keyword) {
  const kw = String(keyword || '').trim();
  if (!kw) return [];
  const ua = await ensureUnaccent();
  const fill = (sql, n) => sql.split('?').join('$' + n);
  const { rows } = await pool.query(
    `SELECT label FROM (
        SELECT DISTINCT province AS label FROM stations
         WHERE is_active AND ${fill(likeCol('province', ua), 1)}
        UNION
        SELECT DISTINCT name AS label FROM stations
         WHERE is_active AND ${fill(likeCol('name', ua), 1)}
     ) x
     ORDER BY CASE WHEN ${fill(likeCol('label', ua), 2)} THEN 0 ELSE 1 END, label
     LIMIT 8`,
    ['%' + kw + '%', kw + '%']   // $1: chứa từ khóa, $2: bắt đầu bằng từ khóa (ưu tiên lên đầu)
  );
  return rows.map(r => r.label);
}

const ORDER_BY = {
  price_asc: 't.ticket_price ASC',
  price_desc: 't.ticket_price DESC',
  time_asc: 't.departure_time ASC',
  time_desc: 't.departure_time DESC'
};

// Tìm chuyến: chỉ lấy chuyến active, tính ghế trống, lọc & sắp xếp
async function searchTrips({ origin, dest, date, timeSlot, busType, minPrice, maxPrice, sort } = {}) {
  const ua = await ensureUnaccent();
  const params = [];
  const where = ["t.status = 'active'", `t.departure_time > ${NOW_VN}`];
  const add = (sql, val) => {
    params.push(val);
    where.push(sql.split('?').join('$' + params.length)); // mọi dấu ? trong cùng điều kiện dùng chung 1 tham số
  };

  // Tuyến lưu tên tỉnh (vd "Lâm Đồng") còn người dùng hay gõ tên thành phố/bến (vd "Đà Lạt"),
  // nên khớp thêm với tỉnh và tên bến của điểm đón (điểm đi) / điểm trả (điểm đến) của chuyến.
  const stopMatch = type => `EXISTS (SELECT 1 FROM trip_stops s JOIN stations st ON st.id = s.station_id
      WHERE s.trip_id = t.id AND s.stop_type = '${type}' AND (${likeCol('st.province', ua)} OR ${likeCol('st.name', ua)}))`;
  if (origin) add(`(${likeCol('r.origin_province', ua)} OR ${stopMatch('pickup')})`, '%' + origin + '%');
  if (dest) add(`(${likeCol('r.destination_province', ua)} OR ${stopMatch('dropoff')})`, '%' + dest + '%');
  if (/^\d{4}-\d{2}-\d{2}$/.test(date || ''))
    add('t.departure_time::date = ?', date);
  if (busType) add('b.bus_type = ?', busType);
  if (minPrice !== undefined && minPrice !== '' && !isNaN(minPrice)) add('t.ticket_price >= ?', Number(minPrice));
  if (maxPrice !== undefined && maxPrice !== '' && !isNaN(maxPrice)) add('t.ticket_price <= ?', Number(maxPrice));

  // timeSlot dạng '06:00-12:00'
  if (/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(timeSlot || '')) {
    const [from, to] = timeSlot.split('-').map(s => parseInt(s, 10));
    params.push(from, to);
    const hour = 'EXTRACT(HOUR FROM t.departure_time)';
    where.push(`${hour} >= $${params.length - 1} AND ${hour} < $${params.length}`);
  }

  const orderBy = ORDER_BY[sort] || ORDER_BY.time_asc; // whitelist, không nối chuỗi từ người dùng

  const { rows } = await pool.query(
    `SELECT t.id, r.name AS route_name, r.origin_province, r.destination_province,
            to_char(t.departure_time, 'YYYY-MM-DD"T"HH24:MI:SS') AS departure_time,
            to_char(t.arrival_time,   'YYYY-MM-DD"T"HH24:MI:SS') AS arrival_time,
            t.ticket_price,
            b.bus_type, sl.total_seats,
            (sl.total_seats - COUNT(tk.id))::int AS available_seats
       FROM trips t
       JOIN routes r ON r.id = t.route_id
       JOIN buses b ON b.id = t.bus_id
       JOIN seat_layouts sl ON sl.id = b.seat_layout_id
       LEFT JOIN tickets tk ON tk.trip_id = t.id AND tk.status IN ('held','paid','checked_in')
      WHERE ${where.join(' AND ')}
      GROUP BY t.id, r.id, b.id, sl.id
      ORDER BY ${orderBy}`,
    params
  );
  return rows;
}

// Các loại xe đang có chuyến mở bán (đổ vào bộ lọc)
async function getActiveBusTypes() {
  const { rows } = await pool.query(
    `SELECT DISTINCT b.bus_type FROM trips t JOIN buses b ON b.id = t.bus_id
      WHERE t.status = 'active' AND t.departure_time > ${NOW_VN} ORDER BY b.bus_type`
  );
  return rows.map(r => r.bus_type);
}

// Chi tiết chuyến + danh sách điểm đón/trả
async function getTripDetailById(tripId) {
  const tripRes = await pool.query(
    `SELECT t.id, t.status, t.departure_time, t.arrival_time, t.ticket_price,
            (t.departure_time > ${NOW_VN}) AS is_upcoming,
            r.name AS route_name, r.origin_province, r.destination_province,
            r.distance_km, r.duration_hours,
            b.license_plate, b.bus_type, b.amenities, sl.total_seats, sl.total_floors,
            (sl.total_seats - (SELECT COUNT(*) FROM tickets tk
                WHERE tk.trip_id = t.id AND tk.status IN ('held','paid','checked_in')))::int AS available_seats
       FROM trips t
       JOIN routes r ON r.id = t.route_id
       LEFT JOIN buses b ON b.id = t.bus_id
       LEFT JOIN seat_layouts sl ON sl.id = b.seat_layout_id
      WHERE t.id = $1`,
    [tripId]
  );
  const trip = tripRes.rows[0];
  if (!trip) return null;
  const stops = await getTripStops(tripId);
  return {
    trip,
    pickups: stops.filter(s => s.stop_type === 'pickup'),
    dropoffs: stops.filter(s => s.stop_type === 'dropoff')
  };
}

// Tuyến nổi bật cho trang chủ (nhiều chuyến sắp chạy nhất, kèm giá thấp nhất)
async function getFeaturedRoutes(limit = 6) {
  const { rows } = await pool.query(
    `SELECT r.id, r.name, r.origin_province, r.destination_province, r.duration_hours,
            COALESCE(MIN(t.ticket_price), r.base_price) AS min_price,
            COUNT(t.id)::int AS upcoming_trips
       FROM routes r
       LEFT JOIN trips t ON t.route_id = r.id AND t.status = 'active' AND t.departure_time > ${NOW_VN}
      WHERE r.is_active
      GROUP BY r.id
      ORDER BY upcoming_trips DESC, r.name
      LIMIT $1`,
    [limit]
  );
  return rows;
}

// Ưu đãi nổi bật (bài viết do TV2 quản lý, TV3 chỉ đọc)
async function getPromotions(limit = 3) {
  const { rows } = await pool.query(
    `SELECT id, title, slug, summary, thumbnail_url
       FROM articles
      WHERE category = 'promotion' AND is_published
      ORDER BY created_at DESC LIMIT $1`,
    [limit]
  );
  return rows;
}

module.exports = {
  ALLOWED_TRANSITIONS,
  getFormOptions,
  getAllTripsForAdmin,
  createTripDraft,
  getTripById,
  getTripStops,
  getStopsGroupedByTrip,
  addTripStop,
  deleteTripStop,
  updateTripStatus,
  suggestProvinces,
  searchTrips,
  getActiveBusTypes,
  getTripDetailById,
  getFeaturedRoutes,
  getPromotions
};
