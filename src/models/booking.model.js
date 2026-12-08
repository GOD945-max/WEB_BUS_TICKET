/**
 * @file src/models/booking.model.js
 * @description [TV4 - Nhóm 4: Đặt vé, chọn ghế và thanh toán]
 * Tầng truy vấn SQL PostgreSQL & Giao dịch ACID (Transaction + SELECT FOR UPDATE) cho toàn bộ
 * vòng đời Đặt chỗ (`Booking Lifecycle` theo Hình 1 của đề bài):
 * - Lấy sơ đồ ghế 1/2 tầng và trạng thái ghế thời gian thực (`held`, `paid`, `checked_in`).
 * - Giữ ghế tạm thời 10 phút (`pending` / `held`) chống đặt trùng ghế bằng Transaction + Unique Partial Index.
 * - Tự động giải phóng ghế giữ quá hạn 10 phút (`pending` -> `expired`).
 * - Xác nhận thanh toán giả lập (`pending` -> `paid`).
 * - Tra cứu đơn đặt chỗ bằng `booking_code` (hỗ trợ cả Customer & Guest Checkout).
 * - Hủy vé theo chính sách (`pending` hủy ngay; `paid` hủy trước giờ khởi hành >= 24 giờ, hoàn 100%).
 */

const crypto = require('crypto');
const db = require('../config/db');

const HOLD_MINUTES = 10;
const MAX_SEATS_PER_BOOKING = 5;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Tạo mã đặt chỗ ngẫu nhiên 8 ký tự chuẩn định dạng `BTxxxxxx` (<= VARCHAR(15)),
 * giúp mã vé từng ghế `TK-BTxxxxxx-A01` luôn có độ dài 15 ký tự (<= VARCHAR(20)).
 *
 * @returns {string}
 */
function generateBookingCode() {
  let suffix = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i += 1) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `BT${suffix}`;
}

/**
 * Chuẩn hóa số điện thoại để so sánh linh hoạt (loại bỏ khoảng trắng, dấu chấm, gạch ngang).
 *
 * @param {string} phone
 * @returns {string}
 */
function normalizePhone(phone) {
  return String(phone || '').replace(/[\s.-]/g, '').trim();
}

/**
 * Trích xuất tập hợp toàn bộ mã ghế hợp lệ từ `seat_layouts.seat_map_json`.
 *
 * @param {object|string|null} rawSeatMap
 * @returns {{ parsedMap: { floor1: string[], floor2: string[] }, validSeats: Set<string> }}
 */
function parseSeatMap(rawSeatMap) {
  let parsed = rawSeatMap;
  if (typeof rawSeatMap === 'string') {
    try {
      parsed = JSON.parse(rawSeatMap);
    } catch (_) {
      parsed = {};
    }
  }
  const floor1 = Array.isArray(parsed && parsed.floor1)
    ? parsed.floor1.map((s) => String(s).trim().toUpperCase()).filter(Boolean)
    : [];
  const floor2 = Array.isArray(parsed && parsed.floor2)
    ? parsed.floor2.map((s) => String(s).trim().toUpperCase()).filter(Boolean)
    : [];

  const validSeats = new Set([...floor1, ...floor2]);
  return {
    parsedMap: { floor1, floor2 },
    validSeats,
  };
}

/**
 * Helper tạo lỗi có gắn HTTP statusCode để Controller trả về mã HTTP chuẩn.
 *
 * @param {string} message
 * @param {number} [statusCode=400]
 * @returns {Error}
 */
function createAppError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Giải phóng toàn bộ các đơn giữ chỗ quá hạn 10 phút (`pending` -> `expired`) và vé `held` -> `expired`
 * trên một client Transaction có sẵn (dùng nội bộ trước khi khóa ghế hoặc xác nhận thanh toán).
 *
 * @param {import('pg').PoolClient} client
 * @returns {Promise<number>} Số lượng đơn vừa chuyển sang `expired`
 */
async function releaseExpiredOnClient(client) {
  const { rows } = await client.query(
    `UPDATE bookings
     SET status = 'expired'
     WHERE status = 'pending'
       AND hold_expires_at IS NOT NULL
       AND hold_expires_at <= NOW()
     RETURNING id`
  );
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    await client.query(
      `UPDATE tickets
       SET status = 'expired'
       WHERE booking_id = ANY($1::int[])
         AND status = 'held'`,
      [ids]
    );
  }
  return rows.length;
}

const BookingModel = {
  HOLD_MINUTES,
  MAX_SEATS_PER_BOOKING,
  generateBookingCode,
  parseSeatMap,

  /**
   * Tự động giải phóng các đơn giữ ghế quá hạn 10 phút (`pending` -> `expired`).
   * Được gọi định kỳ bởi Job ngầm mỗi 30 giây trong `src/app.js` và trước khi truy vấn sơ đồ ghế.
   *
   * @returns {Promise<number>} Số đơn hết hạn đã được nhả ghế
   */
  async releaseExpiredHolds() {
    const client = await db.getClient();
    try {
      await client.query('BEGIN');
      const count = await releaseExpiredOnClient(client);
      await client.query('COMMIT');
      return count;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  /**
   * Lấy danh sách các ghế đang bị chiếm (`held`, `paid`, `checked_in`) của một chuyến xe
   * (tự động dọn các ghế giữ quá hạn 10 phút trước khi trả kết quả).
   *
   * @param {number|string} tripId
   * @returns {Promise<Array<{ seat_code: string, status: string, hold_expires_at: Date|null, remaining_seconds: number }>>}
   */
  async getOccupiedSeats(tripId) {
    const parsedTripId = parseInt(tripId, 10);
    if (!Number.isInteger(parsedTripId) || parsedTripId <= 0) {
      return [];
    }

    await this.releaseExpiredHolds();

    const { rows } = await db.query(
      `SELECT
         tk.seat_code,
         tk.status,
         b.hold_expires_at,
         CASE
           WHEN tk.status = 'held' AND b.hold_expires_at IS NOT NULL
             THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (b.hold_expires_at - NOW()))))::int
           ELSE 0
         END AS remaining_seconds
       FROM tickets tk
       JOIN bookings b ON b.id = tk.booking_id
       WHERE tk.trip_id = $1
         AND tk.status IN ('held', 'paid', 'checked_in')
       ORDER BY tk.seat_code ASC`,
      [parsedTripId]
    );
    return rows;
  },

  /**
   * Lấy đầy đủ dữ liệu cho trang Chọn ghế & Đặt vé (`/dat-ve/:id`) và API `/api/trips/:id/seats`:
   * Thông tin chuyến, tuyến, xe, sơ đồ ghế 1/2 tầng (`layout`), điểm đón/điểm trả (`pickups`, `dropoffs`)
   * và danh sách ghế đang bị chiếm (`occupiedSeats`).
   *
   * @param {number|string} tripId
   * @returns {Promise<object|null>}
   */
  async getTripForBooking(tripId) {
    const parsedTripId = parseInt(tripId, 10);
    if (!Number.isInteger(parsedTripId) || parsedTripId <= 0) {
      return null;
    }

    await this.releaseExpiredHolds();

    const tripSql = `
      SELECT
        t.id,
        t.route_id,
        t.bus_id,
        t.departure_time,
        t.arrival_time,
        t.ticket_price,
        t.status,
        (t.departure_time > NOW()) AS is_upcoming,
        r.name AS route_name,
        r.origin_province,
        r.destination_province,
        r.distance_km,
        r.duration_hours,
        bu.license_plate,
        bu.bus_type,
        bu.amenities,
        bu.status AS bus_status,
        sl.id AS seat_layout_id,
        sl.name AS layout_name,
        sl.total_seats,
        sl.total_floors,
        sl.rows_per_floor,
        sl.cols_per_floor,
        sl.seat_map_json
      FROM trips t
      JOIN routes r ON r.id = t.route_id
      LEFT JOIN buses bu ON bu.id = t.bus_id
      LEFT JOIN seat_layouts sl ON sl.id = bu.seat_layout_id
      WHERE t.id = $1
      LIMIT 1
    `;

    const { rows: tripRows } = await db.query(tripSql, [parsedTripId]);
    const trip = tripRows[0];
    if (!trip) return null;

    const [stopsRes, occupiedSeats] = await Promise.all([
      db.query(
        `SELECT
           ts.id,
           ts.trip_id,
           ts.station_id,
           ts.stop_type,
           ts.stop_time,
           ts.stop_order,
           st.name AS station_name,
           st.province,
           st.address
         FROM trip_stops ts
         JOIN stations st ON st.id = ts.station_id
         WHERE ts.trip_id = $1
         ORDER BY ts.stop_order ASC, ts.stop_time ASC`,
        [parsedTripId]
      ),
      db.query(
        `SELECT
           tk.seat_code,
           tk.status,
           b.hold_expires_at,
           CASE
             WHEN tk.status = 'held' AND b.hold_expires_at IS NOT NULL
               THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (b.hold_expires_at - NOW()))))::int
             ELSE 0
           END AS remaining_seconds
         FROM tickets tk
         JOIN bookings b ON b.id = tk.booking_id
         WHERE tk.trip_id = $1
           AND tk.status IN ('held', 'paid', 'checked_in')
         ORDER BY tk.seat_code ASC`,
        [parsedTripId]
      ),
    ]);

    const { parsedMap } = parseSeatMap(trip.seat_map_json);
    const stops = stopsRes.rows;
    const pickups = stops.filter((s) => s.stop_type === 'pickup');
    const dropoffs = stops.filter((s) => s.stop_type === 'dropoff');
    const occupied = occupiedSeats.rows;

    const totalSeats = Number(trip.total_seats || parsedMap.floor1.length + parsedMap.floor2.length || 0);
    const availableSeats = Math.max(0, totalSeats - occupied.length);

    return {
      trip: {
        ...trip,
        total_seats: totalSeats,
        available_seats: availableSeats,
        is_bookable: trip.status === 'active' && Boolean(trip.is_upcoming) && Boolean(trip.bus_id),
      },
      layout: {
        id: trip.seat_layout_id,
        name: trip.layout_name || 'Sơ đồ tiêu chuẩn',
        total_seats: totalSeats,
        total_floors: Number(trip.total_floors || (parsedMap.floor2.length > 0 ? 2 : 1)),
        rows_per_floor: Number(trip.rows_per_floor || 6),
        cols_per_floor: Number(trip.cols_per_floor || 2),
        seat_map: parsedMap,
      },
      pickups,
      dropoffs,
      occupiedSeats: occupied,
    };
  },

  /**
   * Giao dịch ACID giữ ghế tạm thời 10 phút (`pending` / `held`) chống tranh chấp ghế (Race Condition):
   * - Khóa dòng chuyến xe (`FOR UPDATE`), kiểm tra chuyến đang `active` & chưa khởi hành.
   * - Kiểm tra mã ghế hợp lệ theo sơ đồ xe và chưa bị ai giữ/mua.
   * - Hỗ trợ cả Khách hàng đã đăng nhập (`userId`) và Khách vãng lai (`userId = null` - Guest Checkout).
   * - Bắt lỗi Unique Partial Index (`23505`) bảo vệ tuyệt đối chống đặt trùng ghế.
   *
   * @param {object} payload
   * @param {number|string} payload.tripId
   * @param {number|null} [payload.userId=null]
   * @param {number|string|null} [payload.pickupStopId=null]
   * @param {number|string|null} [payload.dropoffStopId=null]
   * @param {string} payload.passengerName
   * @param {string} payload.passengerPhone
   * @param {string} payload.passengerEmail
   * @param {string[]} payload.seatCodes
   * @returns {Promise<{ booking: object, tickets: Array<object>, remainingSeconds: number }>}
   */
  async createSeatHoldTransaction({
    tripId,
    userId = null,
    pickupStopId = null,
    dropoffStopId = null,
    passengerName,
    passengerPhone,
    passengerEmail,
    seatCodes,
  }) {
    const parsedTripId = parseInt(tripId, 10);
    if (!Number.isInteger(parsedTripId) || parsedTripId <= 0) {
      throw createAppError('Mã chuyến xe không hợp lệ.', 400);
    }

    const cleanSeats = [
      ...new Set(
        (Array.isArray(seatCodes) ? seatCodes : [])
          .map((s) => String(s || '').trim().toUpperCase())
          .filter(Boolean)
      ),
    ];

    if (cleanSeats.length === 0) {
      throw createAppError('Vui lòng chọn ít nhất 1 ghế trên sơ đồ.', 400);
    }
    if (cleanSeats.length > MAX_SEATS_PER_BOOKING) {
      throw createAppError(`Mỗi đơn chỉ được chọn tối đa ${MAX_SEATS_PER_BOOKING} ghế.`, 400);
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      // 1. Dọn các đơn quá hạn 10 phút ngay trong Transaction để nhả ghế trước khi kiểm tra
      await releaseExpiredOnClient(client);

      // 2. Khóa dòng chuyến xe & lấy thông tin sơ đồ ghế
      const { rows: tripRows } = await client.query(
        `SELECT
           t.id,
           t.bus_id,
           t.departure_time,
           t.ticket_price,
           t.status,
           (t.departure_time > NOW()) AS is_upcoming,
           sl.seat_map_json
         FROM trips t
         LEFT JOIN buses bu ON bu.id = t.bus_id
         LEFT JOIN seat_layouts sl ON sl.id = bu.seat_layout_id
         WHERE t.id = $1
         FOR UPDATE OF t`,
        [parsedTripId]
      );

      const trip = tripRows[0];
      if (!trip) {
        throw createAppError('Không tìm thấy chuyến xe yêu cầu.', 404);
      }
      if (trip.status !== 'active') {
        throw createAppError('Chuyến xe này hiện không ở trạng thái mở bán, không thể đặt vé.', 400);
      }
      if (!trip.is_upcoming) {
        throw createAppError('Chuyến xe đã qua giờ khởi hành, không thể đặt vé.', 400);
      }
      if (!trip.bus_id) {
        throw createAppError('Chuyến xe chưa được gán xe vận hành.', 400);
      }

      // 3. Kiểm tra tất cả mã ghế gửi lên đều tồn tại trong sơ đồ của xe
      const { validSeats } = parseSeatMap(trip.seat_map_json);
      if (validSeats.size > 0) {
        const invalidSeats = cleanSeats.filter((sc) => !validSeats.has(sc));
        if (invalidSeats.length > 0) {
          throw createAppError(`Mã ghế không hợp lệ cho xe này: ${invalidSeats.join(', ')}.`, 400);
        }
      }

      // 4. Xác thực điểm đón / điểm trả thuộc đúng chuyến xe
      const { rows: tripStops } = await client.query(
        `SELECT id, stop_type FROM trip_stops WHERE trip_id = $1`,
        [parsedTripId]
      );
      const validPickups = new Set(tripStops.filter((s) => s.stop_type === 'pickup').map((s) => s.id));
      const validDropoffs = new Set(tripStops.filter((s) => s.stop_type === 'dropoff').map((s) => s.id));

      let resolvedPickupId = pickupStopId ? parseInt(pickupStopId, 10) : null;
      let resolvedDropoffId = dropoffStopId ? parseInt(dropoffStopId, 10) : null;

      if (validPickups.size > 0) {
        if (!resolvedPickupId || !validPickups.has(resolvedPickupId)) {
          throw createAppError('Vui lòng chọn điểm đón hợp lệ của chuyến xe.', 400);
        }
      } else {
        resolvedPickupId = null;
      }

      if (validDropoffs.size > 0) {
        if (!resolvedDropoffId || !validDropoffs.has(resolvedDropoffId)) {
          throw createAppError('Vui lòng chọn điểm trả hợp lệ của chuyến xe.', 400);
        }
      } else {
        resolvedDropoffId = null;
      }

      // 5. Khóa kiểm tra các ghế đã có người giữ hoặc đã mua
      const { rows: conflicts } = await client.query(
        `SELECT seat_code, status
         FROM tickets
         WHERE trip_id = $1
           AND seat_code = ANY($2::varchar[])
           AND status IN ('held', 'paid', 'checked_in')
         FOR UPDATE`,
        [parsedTripId, cleanSeats]
      );
      if (conflicts.length > 0) {
        const takenList = conflicts.map((c) => c.seat_code).join(', ');
        throw createAppError(
          `Ghế ${takenList} vừa có hành khách khác giữ hoặc đã bán. Vui lòng chọn ghế khác!`,
          409
        );
      }

      // 6. Sinh mã đặt chỗ duy nhất & tạo bản ghi bookings (status = 'pending', giữ ghế 10 phút)
      const ticketPrice = Number(trip.ticket_price || 0);
      const totalAmount = ticketPrice * cleanSeats.length;
      const parsedUserId = userId ? parseInt(userId, 10) : null;

      let booking = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidateCode = generateBookingCode();
        const { rows: existing } = await client.query(
          'SELECT 1 FROM bookings WHERE booking_code = $1 LIMIT 1',
          [candidateCode]
        );
        if (existing.length > 0) continue;

        const { rows: insBooking } = await client.query(
          `INSERT INTO bookings (
             booking_code, user_id, trip_id, pickup_stop_id, dropoff_stop_id,
             passenger_name, passenger_phone, passenger_email,
             seat_count, total_amount, status, hold_expires_at, refund_amount
           )
           VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8,
             $9, $10, 'pending', NOW() + INTERVAL '${HOLD_MINUTES} minutes', 0
           )
           RETURNING *,
             GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (hold_expires_at - NOW()))))::int AS remaining_seconds`,
          [
            candidateCode,
            Number.isInteger(parsedUserId) ? parsedUserId : null,
            parsedTripId,
            resolvedPickupId,
            resolvedDropoffId,
            String(passengerName).trim(),
            String(passengerPhone).trim(),
            String(passengerEmail).trim(),
            cleanSeats.length,
            totalAmount,
          ]
        );
        booking = insBooking[0];
        break;
      }

      if (!booking) {
        throw createAppError('Không thể tạo mã đặt chỗ duy nhất. Vui lòng thử lại.', 500);
      }

      // 7. Tạo bản ghi vé điện tử cho từng ghế với trạng thái 'held'
      const insertedTickets = [];
      for (const seatCode of cleanSeats) {
        const ticketCode = `TK-${booking.booking_code}-${seatCode}`;
        const { rows: tkRows } = await client.query(
          `INSERT INTO tickets (booking_id, trip_id, seat_code, ticket_code, price, status)
           VALUES ($1, $2, $3, $4, $5, 'held')
           RETURNING *`,
          [booking.id, parsedTripId, seatCode, ticketCode, ticketPrice]
        );
        insertedTickets.push(tkRows[0]);
      }

      await client.query('COMMIT');
      return {
        booking,
        tickets: insertedTickets,
        remainingSeconds: Number(booking.remaining_seconds || HOLD_MINUTES * 60),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      if (err && err.code === '23505' && String(err.constraint || '').includes('seat')) {
        throw createAppError(
          'Một hoặc nhiều ghế bạn chọn vừa được hành khách khác giữ trước. Vui lòng chọn ghế khác!',
          409
        );
      }
      throw err;
    } finally {
      client.release();
    }
  },

  /**
   * Lấy đầy đủ chi tiết đơn đặt chỗ theo `bookingCode` (dùng cho trang Thanh toán & Tra cứu vé).
   * Tự động giải phóng ghế quá hạn trước khi đọc để trạng thái luôn chính xác tuyệt đối.
   *
   * @param {string} bookingCode
   * @param {object} [options]
   * @param {string} [options.phone] - Tùy chọn đối chiếu SĐT nếu người dùng nhập kèm khi tra cứu
   * @returns {Promise<object|null>}
   */
  async getBookingDetails(bookingCode, { phone = '' } = {}) {
    const cleanCode = String(bookingCode || '').trim().toUpperCase();
    if (!cleanCode) return null;

    await this.releaseExpiredHolds();

    const sql = `
      SELECT
        b.id,
        b.booking_code,
        b.user_id,
        b.trip_id,
        b.pickup_stop_id,
        b.dropoff_stop_id,
        b.passenger_name,
        b.passenger_phone,
        b.passenger_email,
        b.seat_count,
        b.total_amount,
        b.refund_amount,
        b.status,
        b.hold_expires_at,
        b.created_at,
        CASE
          WHEN b.status = 'pending' AND b.hold_expires_at IS NOT NULL
            THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (b.hold_expires_at - NOW()))))::int
          ELSE 0
        END AS remaining_seconds,
        (b.status = 'pending' AND b.hold_expires_at > NOW()) AS can_pay,
        (
          b.status = 'pending'
          OR (b.status = 'paid' AND tr.departure_time >= NOW() + INTERVAL '24 hours')
        ) AS can_cancel,
        ROUND(EXTRACT(EPOCH FROM (tr.departure_time - NOW())) / 3600.0, 1) AS hours_until_departure,
        tr.departure_time,
        tr.arrival_time,
        tr.ticket_price,
        tr.status AS trip_status,
        r.id AS route_id,
        r.name AS route_name,
        r.origin_province,
        r.destination_province,
        r.distance_km,
        r.duration_hours,
        bu.license_plate,
        bu.bus_type,
        bu.amenities,
        pst.name AS pickup_station_name,
        pst.address AS pickup_station_address,
        ps.stop_time AS pickup_time,
        dst.name AS dropoff_station_name,
        dst.address AS dropoff_station_address,
        ds.stop_time AS dropoff_time
      FROM bookings b
      JOIN trips tr ON tr.id = b.trip_id
      JOIN routes r ON r.id = tr.route_id
      LEFT JOIN buses bu ON bu.id = tr.bus_id
      LEFT JOIN trip_stops ps ON ps.id = b.pickup_stop_id
      LEFT JOIN stations pst ON pst.id = ps.station_id
      LEFT JOIN trip_stops ds ON ds.id = b.dropoff_stop_id
      LEFT JOIN stations dst ON dst.id = ds.station_id
      WHERE UPPER(b.booking_code) = $1
      LIMIT 1
    `;

    const { rows } = await db.query(sql, [cleanCode]);
    const booking = rows[0];
    if (!booking) return null;

    const cleanPhone = normalizePhone(phone);
    if (cleanPhone && normalizePhone(booking.passenger_phone) !== cleanPhone) {
      return null;
    }

    const { rows: tickets } = await db.query(
      `SELECT
         tk.id,
         tk.ticket_code,
         tk.seat_code,
         tk.price,
         tk.status,
         tk.checked_in_at
       FROM tickets tk
       WHERE tk.booking_id = $1
       ORDER BY tk.seat_code ASC`,
      [booking.id]
    );

    return {
      ...booking,
      booking_status: booking.status,
      remaining_seconds: Number(booking.remaining_seconds || 0),
      can_pay: Boolean(booking.can_pay),
      can_cancel: Boolean(booking.can_cancel),
      tickets,
      seat_codes: tickets.map((t) => t.seat_code).join(', '),
    };
  },

  /**
   * Xác nhận Thanh toán giả lập (`pending` -> `paid`) trong Transaction an toàn:
   * - Nếu đơn đã quá hạn 10 phút -> chuyển sang `expired`, nhả ghế và báo lỗi hết hạn.
   * - Nếu hợp lệ -> cập nhật `bookings.status = 'paid'` & `tickets.status = 'paid'`.
   *
   * @param {string} bookingCode
   * @returns {Promise<object>} Chi tiết đơn đặt chỗ sau khi thanh toán thành công
   */
  async confirmPayment(bookingCode) {
    const cleanCode = String(bookingCode || '').trim().toUpperCase();
    if (!cleanCode) {
      throw createAppError('Mã đặt chỗ không hợp lệ.', 400);
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      const { rows } = await client.query(
        `SELECT
           b.id,
           b.booking_code,
           b.status,
           b.hold_expires_at,
           (b.hold_expires_at IS NOT NULL AND b.hold_expires_at > NOW()) AS within_hold_window,
           tr.status AS trip_status
         FROM bookings b
         JOIN trips tr ON tr.id = b.trip_id
         WHERE UPPER(b.booking_code) = $1
         FOR UPDATE OF b`,
        [cleanCode]
      );

      const booking = rows[0];
      if (!booking) {
        throw createAppError(`Không tìm thấy đơn đặt chỗ ${cleanCode}.`, 404);
      }

      if (booking.status === 'paid' || booking.status === 'checked_in') {
        await client.query('COMMIT');
        return { alreadyPaid: true, booking: await this.getBookingDetails(cleanCode) };
      }

      if (booking.status === 'cancelled') {
        throw createAppError(`Đơn đặt chỗ ${cleanCode} đã bị hủy trước đó, không thể thanh toán.`, 400);
      }

      if (booking.status === 'expired' || !booking.within_hold_window) {
        await client.query(`UPDATE bookings SET status = 'expired' WHERE id = $1`, [booking.id]);
        await client.query(
          `UPDATE tickets SET status = 'expired' WHERE booking_id = $1 AND status = 'held'`,
          [booking.id]
        );
        await client.query('COMMIT');
        throw createAppError(
          `Đơn đặt chỗ ${cleanCode} đã hết thời gian giữ ghế 10 phút (expired). Vui lòng chọn ghế lại.`,
          400
        );
      }

      if (booking.trip_status !== 'active') {
        throw createAppError('Chuyến xe không còn ở trạng thái mở bán, không thể hoàn tất thanh toán.', 400);
      }

      await client.query(
        `UPDATE bookings
         SET status = 'paid',
             hold_expires_at = NULL
         WHERE id = $1`,
        [booking.id]
      );

      await client.query(
        `UPDATE tickets
         SET status = 'paid'
         WHERE booking_id = $1 AND status = 'held'`,
        [booking.id]
      );

      await client.query('COMMIT');
      return { alreadyPaid: false, booking: await this.getBookingDetails(cleanCode) };
    } catch (err) {
      if (err && !err.statusCode) {
        await client.query('ROLLBACK');
      } else {
        try {
          await client.query('ROLLBACK');
        } catch (_) {
          // Trường hợp đã COMMIT nhánh expired ở trên
        }
      }
      throw err;
    } finally {
      client.release();
    }
  },

  /**
   * Hủy đơn đặt chỗ (hỗ trợ cả Khách đăng nhập và Khách vãng lai tra cứu bằng `booking_code`):
   * - Đơn `pending` (đang giữ chỗ 10p): Hủy ngay lập tức (`cancelled`, `refund_amount = 0`) & nhả ghế.
   * - Đơn `paid` (đã thanh toán): Chỉ cho hủy trước giờ khởi hành >= 24 giờ (`cancelled`, `refund_amount = total_amount`) & nhả ghế.
   *
   * @param {string} bookingCode
   * @param {object} [options]
   * @param {string} [options.phone] - Nếu truyền SĐT sẽ đối chiếu khớp với đơn
   * @returns {Promise<object>} Đơn đặt chỗ sau khi hủy
   */
  async cancelBooking(bookingCode, { phone = '' } = {}) {
    const cleanCode = String(bookingCode || '').trim().toUpperCase();
    if (!cleanCode) {
      throw createAppError('Vui lòng cung cấp mã đặt chỗ cần hủy.', 400);
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      await releaseExpiredOnClient(client);

      const { rows } = await client.query(
        `SELECT
           b.*,
           tr.departure_time,
           (
             b.status = 'pending'
             OR (b.status = 'paid' AND tr.departure_time >= NOW() + INTERVAL '24 hours')
           ) AS can_cancel
         FROM bookings b
         JOIN trips tr ON tr.id = b.trip_id
         WHERE UPPER(b.booking_code) = $1
         FOR UPDATE OF b`,
        [cleanCode]
      );

      const booking = rows[0];
      if (!booking) {
        throw createAppError(`Không tìm thấy đơn đặt chỗ ${cleanCode}.`, 404);
      }

      const cleanPhone = normalizePhone(phone);
      if (cleanPhone && normalizePhone(booking.passenger_phone) !== cleanPhone) {
        throw createAppError('Số điện thoại không khớp với thông tin đơn đặt chỗ.', 403);
      }

      if (!booking.can_cancel) {
        if (booking.status === 'cancelled') {
          throw createAppError(`Đơn đặt chỗ ${cleanCode} đã được hủy trước đó.`, 400);
        }
        if (booking.status === 'expired') {
          throw createAppError(`Đơn đặt chỗ ${cleanCode} đã hết hạn giữ chỗ (expired) và đã nhả ghế.`, 400);
        }
        if (booking.status === 'checked_in') {
          throw createAppError(`Đơn ${cleanCode} đã soát vé lên xe (checked-in), không thể hủy.`, 400);
        }
        if (booking.status === 'paid') {
          throw createAppError(
            'Theo chính sách nhà xe, chỉ được phép hủy vé đã thanh toán trước giờ khởi hành tối thiểu 24 giờ.',
            400
          );
        }
        throw createAppError('Đơn đặt chỗ không đủ điều kiện để hủy.', 400);
      }

      const refundAmount = booking.status === 'paid' ? Number(booking.total_amount || 0) : 0;

      const { rows: updatedRows } = await client.query(
        `UPDATE bookings
         SET status = 'cancelled',
             hold_expires_at = NULL,
             refund_amount = $2
         WHERE id = $1
         RETURNING *`,
        [booking.id, refundAmount]
      );

      await client.query(
        `UPDATE tickets
         SET status = 'cancelled'
         WHERE booking_id = $1 AND status IN ('held', 'paid')`,
        [booking.id]
      );

      await client.query('COMMIT');
      return {
        ...updatedRows[0],
        previous_status: booking.status,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },
};

module.exports = BookingModel;
