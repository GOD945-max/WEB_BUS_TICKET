/**
 * @file src/models/report.model.js
 * @description [TV5 - Nhóm 5: Vé điện tử, vận hành, báo cáo và trợ lý ảo]
 * Tầng truy vấn SQL PostgreSQL phụ trách 4 mảng nghiệp vụ của Nhóm 5:
 * 1. Vé điện tử & Quản lý danh sách đặt chỗ cho Admin (`bookings`, `tickets`).
 * 2. Nhân viên soát vé (`check-in`) hành khách lên xe theo chuyến tại bến.
 * 3. Báo cáo thống kê Doanh thu, Số vé bán & Tỉ lệ lấp đầy theo Thời gian và theo Tuyến.
 * 4. Truy vấn dữ liệu trực tiếp từ CSDL cho Trợ lý ảo Chatbot (tìm chuyến, tra cứu vé, chính sách/FAQ).
 */

const db = require('../config/db');

/**
 * Chuẩn hóa chuỗi ngày đầu vào định dạng `YYYY-MM-DD` (tránh lỗi cú pháp SQL khi lọc ngày).
 *
 * @param {string|undefined|null} value
 * @returns {string|null}
 */
function normalizeDateOnly(value) {
  const clean = String(value || '').trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return clean;
}

/**
 * Chuẩn hóa từ khóa địa danh phổ biến (VD: "Sài Gòn", "TPHCM", "Đà Lạt", "Nha Trang"...)
 * sang tên tỉnh/thành hoặc tên tuyến chuẩn trong bảng `routes`.
 *
 * @param {string} rawKeyword
 * @returns {string}
 */
function normalizePlaceKeyword(rawKeyword) {
  const raw = String(rawKeyword || '').trim();
  if (!raw) return '';
  const lower = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

  const aliases = [
    { keys: ['sai gon', 'tphcm', 'tp hcm', 'tp.hcm', 'hcm', 'ho chi minh'], target: 'Hồ Chí Minh' },
    { keys: ['da lat', 'dalat', 'bao loc', 'lam dong'], target: 'Lâm Đồng' },
    { keys: ['nha trang', 'cam ranh', 'khanh hoa'], target: 'Khánh Hòa' },
    { keys: ['vung tau', 'ba ria'], target: 'Vũng Tàu' },
    { keys: ['phan thiet', 'mui ne', 'binh thuan'], target: 'Bình Thuận' },
    { keys: ['can tho'], target: 'Cần Thơ' },
    { keys: ['da nang'], target: 'Đà Nẵng' },
    { keys: ['ha noi', 'my dinh'], target: 'Hà Nội' },
    { keys: ['hue', 'thua thien hue'], target: 'Huế' },
    { keys: ['quy nhon', 'binh dinh'], target: 'Bình Định' },
    { keys: ['sa pa', 'sapa', 'lao cai'], target: 'Lào Cai' },
    { keys: ['ha long', 'bai chay', 'mong cai', 'quang ninh'], target: 'Quảng Ninh' },
    { keys: ['hai phong', 'cat ba'], target: 'Hải Phòng' },
  ];

  for (const item of aliases) {
    if (item.keys.some((k) => lower.includes(k))) {
      return item.target;
    }
  }
  return raw;
}

const ReportModel = {
  // ==========================================================================
  // PHẦN 1: VÉ ĐIỆN TỬ & ADMIN QUẢN LÝ ĐẶT CHỖ (BOOKINGS & TICKETS)
  // ==========================================================================

  /**
   * Lấy đầy đủ chi tiết đơn đặt chỗ kèm thông tin chuyến, tuyến, xe, điểm đón/trả
   * và danh sách từng vé ghế để hiển thị / gửi Email Vé điện tử QR (`e-ticket.ejs`).
   *
   * @param {string} bookingCode - Mã đặt chỗ (VD: `BT2601`, `FUTA839201`)
   * @returns {Promise<object|null>}
   */
  async getElectronicTicketDetails(bookingCode) {
    const cleanCode = String(bookingCode || '').trim().toUpperCase();
    if (!cleanCode) return null;

    const bookingSql = `
      SELECT
        b.id,
        b.booking_code,
        b.user_id,
        b.trip_id,
        b.passenger_name,
        b.passenger_phone,
        b.passenger_email,
        b.seat_count,
        b.total_amount,
        b.refund_amount,
        b.status AS booking_status,
        b.hold_expires_at,
        b.created_at,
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

    const { rows } = await db.query(bookingSql, [cleanCode]);
    const booking = rows[0];
    if (!booking) return null;

    const ticketsSql = `
      SELECT
        tk.id,
        tk.ticket_code,
        tk.seat_code,
        tk.price,
        tk.status,
        tk.checked_in_at,
        tk.checked_in_by,
        u.full_name AS checked_in_by_name
      FROM tickets tk
      LEFT JOIN users u ON u.id = tk.checked_in_by
      WHERE tk.booking_id = $1
      ORDER BY tk.seat_code ASC
    `;
    const { rows: tickets } = await db.query(ticketsSql, [booking.id]);

    return {
      ...booking,
      tickets,
      seat_codes: tickets.map((t) => t.seat_code).join(', '),
    };
  },

  /**
   * Lấy danh sách tuyến xe đang hoạt động để đổ vào ô lọc trên trang Admin Bookings / Soát vé.
   *
   * @returns {Promise<Array<object>>}
   */
  async getActiveRoutesList() {
    const { rows } = await db.query(
      `SELECT id, name, origin_province, destination_province
       FROM routes
       ORDER BY is_active DESC, name ASC`
    );
    return rows;
  },

  /**
   * Lấy danh sách toàn bộ đơn đặt chỗ cho trang Admin (`/admin/bookings`),
   * hỗ trợ lọc theo trạng thái đơn, tuyến xe, ngày khởi hành và từ khóa (Mã đơn / Họ tên / SĐT / Email).
   *
   * @param {object} [filters]
   * @param {string} [filters.status]
   * @param {number|string} [filters.routeId]
   * @param {string} [filters.date] - Định dạng `YYYY-MM-DD`
   * @param {string} [filters.keyword]
   * @returns {Promise<Array<object>>}
   */
  async getAllBookingsForAdmin({ status, routeId, date, keyword } = {}) {
    const conditions = [];
    const params = [];

    const validStatuses = ['pending', 'paid', 'checked_in', 'cancelled', 'expired'];
    if (status && validStatuses.includes(String(status).trim())) {
      params.push(String(status).trim());
      conditions.push(`b.status = $${params.length}`);
    }

    const parsedRouteId = parseInt(routeId, 10);
    if (Number.isInteger(parsedRouteId) && parsedRouteId > 0) {
      params.push(parsedRouteId);
      conditions.push(`tr.route_id = $${params.length}`);
    }

    const cleanDate = normalizeDateOnly(date);
    if (cleanDate) {
      params.push(cleanDate);
      conditions.push(`DATE(tr.departure_time) = $${params.length}::date`);
    }

    const cleanKeyword = String(keyword || '').trim();
    if (cleanKeyword) {
      params.push(`%${cleanKeyword}%`);
      const idx = params.length;
      conditions.push(
        `(b.booking_code ILIKE $${idx}
          OR b.passenger_name ILIKE $${idx}
          OR b.passenger_phone ILIKE $${idx}
          OR b.passenger_email ILIKE $${idx})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT
        b.id,
        b.booking_code,
        b.passenger_name,
        b.passenger_phone,
        b.passenger_email,
        b.seat_count,
        b.total_amount,
        b.refund_amount,
        b.status,
        b.hold_expires_at,
        b.created_at,
        tr.id AS trip_id,
        tr.departure_time,
        tr.arrival_time,
        tr.status AS trip_status,
        r.id AS route_id,
        r.name AS route_name,
        r.origin_province,
        r.destination_province,
        bu.license_plate,
        bu.bus_type,
        pst.name AS pickup_station_name,
        dst.name AS dropoff_station_name,
        COALESCE(
          STRING_AGG(tk.seat_code, ', ' ORDER BY tk.seat_code),
          ''
        ) AS seat_codes,
        COALESCE(
          JSON_AGG(
            JSON_BUILD_OBJECT(
              'id', tk.id,
              'ticket_code', tk.ticket_code,
              'seat_code', tk.seat_code,
              'price', tk.price,
              'status', tk.status,
              'checked_in_at', tk.checked_in_at
            )
            ORDER BY tk.seat_code
          ) FILTER (WHERE tk.id IS NOT NULL),
          '[]'::json
        ) AS tickets
      FROM bookings b
      JOIN trips tr ON tr.id = b.trip_id
      JOIN routes r ON r.id = tr.route_id
      LEFT JOIN buses bu ON bu.id = tr.bus_id
      LEFT JOIN trip_stops ps ON ps.id = b.pickup_stop_id
      LEFT JOIN stations pst ON pst.id = ps.station_id
      LEFT JOIN trip_stops ds ON ds.id = b.dropoff_stop_id
      LEFT JOIN stations dst ON dst.id = ds.station_id
      LEFT JOIN tickets tk ON tk.booking_id = b.id
      ${whereClause}
      GROUP BY
        b.id, tr.id, r.id, bu.id, pst.name, dst.name
      ORDER BY b.created_at DESC, b.id DESC
    `;

    const { rows } = await db.query(sql, params);
    return rows;
  },

  /**
   * Hỗ trợ Admin hủy đơn đặt chỗ và hoàn tiền 100% (nếu đơn đã `paid`) trong một Transaction an toàn,
   * đồng thời chuyển toàn bộ vé của đơn sang `cancelled` để tự động nhả ghế trên sơ đồ.
   *
   * @param {string} bookingCode - Mã đặt chỗ cần hủy
   * @returns {Promise<object>} Bản ghi booking sau khi hủy
   */
  async adminCancelAndRefundBooking(bookingCode) {
    const cleanCode = String(bookingCode || '').trim().toUpperCase();
    if (!cleanCode) {
      throw new Error('Mã đặt chỗ không hợp lệ.');
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      const { rows } = await client.query(
        `SELECT id, booking_code, status, total_amount
         FROM bookings
         WHERE UPPER(booking_code) = $1
         FOR UPDATE`,
        [cleanCode]
      );
      const booking = rows[0];
      if (!booking) {
        throw new Error(`Không tìm thấy đơn đặt chỗ ${cleanCode}.`);
      }
      if (booking.status === 'cancelled') {
        throw new Error(`Đơn đặt chỗ ${cleanCode} đã ở trạng thái hủy trước đó.`);
      }
      if (booking.status === 'expired') {
        throw new Error(`Đơn ${cleanCode} đã hết hạn giữ chỗ (expired) và tự động nhả ghế trước đó, không thể hủy lại.`);
      }
      if (booking.status === 'checked_in') {
        throw new Error(`Đơn ${cleanCode} đã soát vé lên xe (checked-in), không thể hủy.`);
      }

      const refundAmount = booking.status === 'paid' ? Number(booking.total_amount) : 0;

      const { rows: updatedRows } = await client.query(
        `UPDATE bookings
         SET status = 'cancelled',
             refund_amount = $2
         WHERE id = $1
         RETURNING id, booking_code, status, total_amount, refund_amount`,
        [booking.id, refundAmount]
      );

      await client.query(
        `UPDATE tickets
         SET status = 'cancelled'
         WHERE booking_id = $1 AND status IN ('held', 'paid')`,
        [booking.id]
      );

      await client.query('COMMIT');
      return updatedRows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  // ==========================================================================
  // PHẦN 2: NHÂN VIÊN SOÁT VÉ TẠI BẾN (STAFF CHECK-IN)
  // ==========================================================================

  /**
   * Lấy danh sách các chuyến xe phục vụ màn hình Nhân viên soát vé (`/staff/checkin`),
   * kèm thống kê nhanh số vé chờ soát (`paid`) và số vé đã lên xe (`checked_in`).
   *
   * @param {object} [filters]
   * @param {string} [filters.date] - Lọc theo ngày khởi hành (`YYYY-MM-DD`)
   * @param {number|string} [filters.routeId] - Lọc theo tuyến
   * @returns {Promise<Array<object>>}
   */
  async getTripsForCheckin({ date, routeId } = {}) {
    const conditions = [`tr.status IN ('active', 'departed', 'completed')`];
    const params = [];

    const cleanDate = normalizeDateOnly(date);
    if (cleanDate) {
      params.push(cleanDate);
      conditions.push(`DATE(tr.departure_time) = $${params.length}::date`);
    }

    const parsedRouteId = parseInt(routeId, 10);
    if (Number.isInteger(parsedRouteId) && parsedRouteId > 0) {
      params.push(parsedRouteId);
      conditions.push(`tr.route_id = $${params.length}`);
    }

    const sql = `
      SELECT
        tr.id,
        tr.departure_time,
        tr.arrival_time,
        tr.ticket_price,
        tr.status,
        r.id AS route_id,
        r.name AS route_name,
        r.origin_province,
        r.destination_province,
        bu.license_plate,
        bu.bus_type,
        COALESCE(sl.total_seats, 0) AS total_seats,
        COUNT(tk.id) FILTER (WHERE tk.status = 'paid')::int AS paid_tickets_count,
        COUNT(tk.id) FILTER (WHERE tk.status = 'checked_in')::int AS checked_in_count,
        COUNT(tk.id) FILTER (WHERE tk.status IN ('paid', 'checked_in'))::int AS valid_tickets_count
      FROM trips tr
      JOIN routes r ON r.id = tr.route_id
      LEFT JOIN buses bu ON bu.id = tr.bus_id
      LEFT JOIN seat_layouts sl ON sl.id = bu.seat_layout_id
      LEFT JOIN tickets tk ON tk.trip_id = tr.id
      WHERE ${conditions.join(' AND ')}
      GROUP BY tr.id, r.id, bu.id, sl.total_seats
      ORDER BY
        CASE WHEN tr.status = 'active' THEN 0 WHEN tr.status = 'departed' THEN 1 ELSE 2 END,
        tr.departure_time ASC
    `;

    const { rows } = await db.query(sql, params);
    return rows;
  },

  /**
   * Lấy danh sách hành khách và từng vé ghế của một chuyến xe cụ thể để nhân viên soát vé tại bến.
   *
   * @param {number|string} tripId
   * @returns {Promise<Array<object>>}
   */
  async getPassengersByTrip(tripId) {
    const parsedTripId = parseInt(tripId, 10);
    if (!Number.isInteger(parsedTripId) || parsedTripId <= 0) {
      return [];
    }

    const sql = `
      SELECT
        tk.id AS ticket_id,
        tk.ticket_code,
        tk.seat_code,
        tk.price,
        tk.status AS ticket_status,
        tk.checked_in_at,
        tk.checked_in_by,
        staff_user.full_name AS checked_in_by_name,
        b.id AS booking_id,
        b.booking_code,
        b.passenger_name,
        b.passenger_phone,
        b.passenger_email,
        b.status AS booking_status,
        pst.name AS pickup_station_name,
        ps.stop_time AS pickup_time,
        dst.name AS dropoff_station_name
      FROM tickets tk
      JOIN bookings b ON b.id = tk.booking_id
      LEFT JOIN trip_stops ps ON ps.id = b.pickup_stop_id
      LEFT JOIN stations pst ON pst.id = ps.station_id
      LEFT JOIN trip_stops ds ON ds.id = b.dropoff_stop_id
      LEFT JOIN stations dst ON dst.id = ds.station_id
      LEFT JOIN users staff_user ON staff_user.id = tk.checked_in_by
      WHERE tk.trip_id = $1
        AND tk.status IN ('paid', 'checked_in', 'held')
      ORDER BY
        CASE tk.status
          WHEN 'paid' THEN 0
          WHEN 'checked_in' THEN 1
          ELSE 2
        END,
        tk.seat_code ASC
    `;

    const { rows } = await db.query(sql, [parsedTripId]);
    return rows;
  },

  /**
   * Thực hiện soát vé lên xe (`check-in`) theo `ticket_code` (từng ghế) hoặc `booking_code` (cả đơn).
   * - Chỉ cho phép check-in vé đang ở trạng thái `paid`.
   * - Ghi nhận `checked_in_at = CURRENT_TIMESTAMP`, `checked_in_by = staffUserId`.
   * - Tự động chuyển `bookings.status = 'checked_in'` nếu toàn bộ vé hợp lệ trong đơn đã soát xong.
   *
   * @param {object} params
   * @param {string} params.ticketOrBookingCode - Mã vé (`TK-...`) hoặc Mã đặt chỗ (`BT...`)
   * @param {number|null} params.staffUserId - ID nhân viên thực hiện soát vé
   * @param {number|string|null} [params.tripId] - Nếu có chọn chuyến thì kiểm tra khớp chuyến
   * @returns {Promise<object>} Kết quả soát vé kèm danh sách ghế đã check-in
   */
  async checkInTicket({ ticketOrBookingCode, staffUserId = null, tripId = null }) {
    const code = String(ticketOrBookingCode || '').trim().toUpperCase();
    if (!code) {
      throw new Error('Vui lòng nhập mã vé hoặc mã đặt chỗ để soát vé.');
    }

    const parsedStaffId = staffUserId ? parseInt(staffUserId, 10) : null;
    const parsedTripId = tripId ? parseInt(tripId, 10) : null;

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      // 1. Ưu tiên tìm chính xác theo ticket_code, nếu không có thì tìm theo booking_code
      let { rows: matchedTickets } = await client.query(
        `SELECT
           tk.id,
           tk.ticket_code,
           tk.seat_code,
           tk.status,
           tk.trip_id,
           tk.booking_id,
           b.booking_code,
           b.passenger_name,
           b.passenger_phone
         FROM tickets tk
         JOIN bookings b ON b.id = tk.booking_id
         WHERE UPPER(tk.ticket_code) = $1
         FOR UPDATE OF tk, b`,
        [code]
      );

      if (matchedTickets.length === 0) {
        const byBooking = await client.query(
          `SELECT
             tk.id,
             tk.ticket_code,
             tk.seat_code,
             tk.status,
             tk.trip_id,
             tk.booking_id,
             b.booking_code,
             b.passenger_name,
             b.passenger_phone
           FROM tickets tk
           JOIN bookings b ON b.id = tk.booking_id
           WHERE UPPER(b.booking_code) = $1
           ORDER BY tk.seat_code ASC
           FOR UPDATE OF tk, b`,
          [code]
        );
        matchedTickets = byBooking.rows;
      }

      if (matchedTickets.length === 0) {
        throw new Error(`Không tìm thấy mã vé hoặc mã đặt chỗ "${code}" trong hệ thống.`);
      }

      if (
        Number.isInteger(parsedTripId) &&
        parsedTripId > 0 &&
        matchedTickets[0].trip_id !== parsedTripId
      ) {
        throw new Error(
          `Mã "${code}" thuộc chuyến xe #${matchedTickets[0].trip_id}, không thuộc chuyến #${parsedTripId} đang chọn.`
        );
      }

      // 2. Kiểm tra điều kiện trạng thái vé phải là 'paid'
      const paidTickets = matchedTickets.filter((t) => t.status === 'paid');
      if (paidTickets.length === 0) {
        const statuses = [...new Set(matchedTickets.map((t) => t.status))];
        if (statuses.every((s) => s === 'checked_in')) {
          throw new Error(`Mã "${code}" đã được soát vé lên xe (checked-in) trước đó.`);
        }
        if (statuses.includes('held')) {
          throw new Error(`Vé "${code}" đang ở trạng thái giữ chỗ tạm thời (chưa thanh toán), không thể soát vé.`);
        }
        if (statuses.includes('cancelled')) {
          throw new Error(`Vé "${code}" đã bị hủy, không hợp lệ để lên xe.`);
        }
        if (statuses.includes('expired')) {
          throw new Error(`Vé "${code}" đã hết hạn giữ chỗ, không còn hiệu lực.`);
        }
        throw new Error(`Trạng thái vé "${code}" không hợp lệ để soát vé (${statuses.join(', ')}).`);
      }

      const ticketIdsToCheckIn = paidTickets.map((t) => t.id);
      const bookingId = matchedTickets[0].booking_id;

      // 3. Cập nhật vé sang 'checked_in'
      const { rows: updatedTickets } = await client.query(
        `UPDATE tickets
         SET status = 'checked_in',
             checked_in_at = CURRENT_TIMESTAMP,
             checked_in_by = $2
         WHERE id = ANY($1::int[])
         RETURNING id, ticket_code, seat_code, status, checked_in_at, checked_in_by`,
        [ticketIdsToCheckIn, Number.isInteger(parsedStaffId) ? parsedStaffId : null]
      );

      // 4. Nếu tất cả vé hợp lệ trong đơn đều đã 'checked_in' thì đồng bộ trạng thái đơn bookings
      const { rows: remainingPaid } = await client.query(
        `SELECT COUNT(*)::int AS remaining_paid
         FROM tickets
         WHERE booking_id = $1 AND status = 'paid'`,
        [bookingId]
      );
      if (remainingPaid[0].remaining_paid === 0) {
        await client.query(
          `UPDATE bookings
           SET status = 'checked_in'
           WHERE id = $1 AND status = 'paid'`,
          [bookingId]
        );
      }

      await client.query('COMMIT');

      return {
        bookingCode: matchedTickets[0].booking_code,
        tripId: matchedTickets[0].trip_id,
        passengerName: matchedTickets[0].passenger_name,
        passengerPhone: matchedTickets[0].passenger_phone,
        checkedInSeats: updatedTickets.map((t) => t.seat_code),
        updatedTickets,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  },

  // ==========================================================================
  // PHẦN 3: BÁO CÁO & THỐNG KÊ (THEO THỜI GIAN & THEO TUYẾN XE)
  // ==========================================================================

  /**
   * Hàm tóm tắt nhanh giữ tương thích ngược cho `staff-report.controller.js`.
   *
   * @returns {Promise<object>}
   */
  async getDashboardSummary() {
    return this.getOverviewMetrics();
  },

  /**
   * Lấy 4 chỉ số KPI tổng quan trên Dashboard (`/admin/dashboard`):
   * - Tổng doanh thu thực thu (`paid` + `checked_in`, trừ `refund_amount`)
   * - Tổng số vé đã bán
   * - Tổng số chuyến xe vận hành
   * - Tỉ lệ lấp đầy trung bình (`%`)
   *
   * @param {object} [range]
   * @param {string} [range.startDate] - `YYYY-MM-DD`
   * @param {string} [range.endDate] - `YYYY-MM-DD`
   * @returns {Promise<object>}
   */
  async getOverviewMetrics({ startDate, endDate } = {}) {
    const cleanStart = normalizeDateOnly(startDate);
    const cleanEnd = normalizeDateOnly(endDate);

    const tripConditions = [`tr.status IN ('active', 'departed', 'completed')`];
    const params = [];

    if (cleanStart) {
      params.push(cleanStart);
      tripConditions.push(`DATE(tr.departure_time) >= $${params.length}::date`);
    }
    if (cleanEnd) {
      params.push(cleanEnd);
      tripConditions.push(`DATE(tr.departure_time) <= $${params.length}::date`);
    }

    const whereTrips = `WHERE ${tripConditions.join(' AND ')}`;

    const sql = `
      WITH filtered_trips AS (
        SELECT
          tr.id,
          COALESCE(sl.total_seats, 0) AS total_seats
        FROM trips tr
        LEFT JOIN buses bu ON bu.id = tr.bus_id
        LEFT JOIN seat_layouts sl ON sl.id = bu.seat_layout_id
        ${whereTrips}
      ),
      booking_stats AS (
        SELECT
          COALESCE(
            SUM(b.total_amount - b.refund_amount) FILTER (WHERE b.status IN ('paid', 'checked_in')),
            0
          )::numeric AS total_revenue,
          COUNT(b.id) FILTER (WHERE b.status IN ('paid', 'checked_in'))::int AS paid_bookings,
          COUNT(b.id) FILTER (WHERE b.status = 'cancelled')::int AS cancelled_bookings
        FROM bookings b
        JOIN filtered_trips ft ON ft.id = b.trip_id
      ),
      ticket_stats AS (
        SELECT
          COUNT(tk.id) FILTER (WHERE tk.status IN ('paid', 'checked_in'))::int AS total_tickets_sold,
          COUNT(tk.id) FILTER (WHERE tk.status = 'checked_in')::int AS checked_in_tickets
        FROM tickets tk
        JOIN filtered_trips ft ON ft.id = tk.trip_id
      ),
      capacity_stats AS (
        SELECT
          COUNT(ft.id)::int AS total_trips,
          COALESCE(SUM(ft.total_seats), 0)::int AS total_capacity
        FROM filtered_trips ft
      )
      SELECT
        bs.total_revenue,
        bs.paid_bookings,
        bs.cancelled_bookings,
        ts.total_tickets_sold,
        ts.checked_in_tickets,
        cs.total_trips,
        cs.total_capacity,
        COALESCE(
          ROUND(
            (ts.total_tickets_sold::numeric * 100.0) / NULLIF(cs.total_capacity, 0),
            1
          ),
          0
        ) AS avg_occupancy_rate
      FROM booking_stats bs
      CROSS JOIN ticket_stats ts
      CROSS JOIN capacity_stats cs
    `;

    const { rows } = await db.query(sql, params);
    return rows[0];
  },

  /**
   * Thống kê Doanh thu, Số vé bán và Tỉ lệ lấp đầy (`%`) THEO THỜI GIAN (ngày hoặc tháng)
   * phục vụ Biểu đồ 1 trên Dashboard.
   *
   * @param {object} [options]
   * @param {string} [options.startDate] - `YYYY-MM-DD`
   * @param {string} [options.endDate] - `YYYY-MM-DD`
   * @param {'day'|'month'} [options.groupBy='day']
   * @returns {Promise<Array<object>>}
   */
  async getRevenueAndTicketsByTime({ startDate, endDate, groupBy = 'day' } = {}) {
    const cleanStart = normalizeDateOnly(startDate);
    const cleanEnd = normalizeDateOnly(endDate);
    const periodFormat = groupBy === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';

    const conditions = [`tr.status IN ('active', 'departed', 'completed')`];
    const params = [periodFormat];

    if (cleanStart) {
      params.push(cleanStart);
      conditions.push(`DATE(tr.departure_time) >= $${params.length}::date`);
    }
    if (cleanEnd) {
      params.push(cleanEnd);
      conditions.push(`DATE(tr.departure_time) <= $${params.length}::date`);
    }

    const sql = `
      WITH trip_metrics AS (
        SELECT
          tr.id AS trip_id,
          TO_CHAR(tr.departure_time, $1) AS period_label,
          COALESCE(sl.total_seats, 0) AS total_seats,
          COALESCE(
            (SELECT SUM(b.total_amount - b.refund_amount)
             FROM bookings b
             WHERE b.trip_id = tr.id AND b.status IN ('paid', 'checked_in')),
            0
          )::numeric AS trip_revenue,
          (SELECT COUNT(*)::int
           FROM tickets tk
           WHERE tk.trip_id = tr.id AND tk.status IN ('paid', 'checked_in')) AS sold_seats
        FROM trips tr
        LEFT JOIN buses bu ON bu.id = tr.bus_id
        LEFT JOIN seat_layouts sl ON sl.id = bu.seat_layout_id
        WHERE ${conditions.join(' AND ')}
      )
      SELECT
        period_label,
        COUNT(trip_id)::int AS trip_count,
        COALESCE(SUM(sold_seats), 0)::int AS tickets_sold,
        COALESCE(SUM(total_seats), 0)::int AS total_capacity,
        COALESCE(SUM(trip_revenue), 0)::numeric AS revenue,
        COALESCE(
          ROUND(
            (SUM(sold_seats)::numeric * 100.0) / NULLIF(SUM(total_seats), 0),
            1
          ),
          0
        ) AS occupancy_rate
      FROM trip_metrics
      GROUP BY period_label
      ORDER BY period_label ASC
    `;

    const { rows } = await db.query(sql, params);
    return rows;
  },

  /**
   * Thống kê Doanh thu, Số vé bán và Tỉ lệ lấp đầy (`occupancy_rate %`) THEO TỪNG TUYẾN XE (`routes`)
   * phục vụ Biểu đồ 2 và bảng chi tiết trên Dashboard.
   *
   * @param {object} [options]
   * @param {string} [options.startDate] - `YYYY-MM-DD`
   * @param {string} [options.endDate] - `YYYY-MM-DD`
   * @returns {Promise<Array<object>>}
   */
  async getRevenueAndOccupancyByRoute({ startDate, endDate } = {}) {
    const cleanStart = normalizeDateOnly(startDate);
    const cleanEnd = normalizeDateOnly(endDate);

    const tripFilterClauses = [`tr.status IN ('active', 'departed', 'completed')`];
    const params = [];

    if (cleanStart) {
      params.push(cleanStart);
      tripFilterClauses.push(`DATE(tr.departure_time) >= $${params.length}::date`);
    }
    if (cleanEnd) {
      params.push(cleanEnd);
      tripFilterClauses.push(`DATE(tr.departure_time) <= $${params.length}::date`);
    }

    const sql = `
      WITH route_trip_metrics AS (
        SELECT
          r.id AS route_id,
          r.name AS route_name,
          r.origin_province,
          r.destination_province,
          tr.id AS trip_id,
          COALESCE(sl.total_seats, 0) AS total_seats,
          COALESCE(
            (SELECT SUM(b.total_amount - b.refund_amount)
             FROM bookings b
             WHERE b.trip_id = tr.id AND b.status IN ('paid', 'checked_in')),
            0
          )::numeric AS trip_revenue,
          (SELECT COUNT(*)::int
           FROM tickets tk
           WHERE tk.trip_id = tr.id AND tk.status IN ('paid', 'checked_in')) AS sold_seats
        FROM routes r
        LEFT JOIN trips tr
          ON tr.route_id = r.id
         AND ${tripFilterClauses.join(' AND ')}
        LEFT JOIN buses bu ON bu.id = tr.bus_id
        LEFT JOIN seat_layouts sl ON sl.id = bu.seat_layout_id
      )
      SELECT
        route_id,
        route_name,
        origin_province,
        destination_province,
        COUNT(trip_id)::int AS trip_count,
        COALESCE(SUM(sold_seats), 0)::int AS tickets_sold,
        COALESCE(SUM(total_seats), 0)::int AS total_capacity,
        COALESCE(SUM(trip_revenue), 0)::numeric AS revenue,
        COALESCE(
          ROUND(
            (SUM(sold_seats)::numeric * 100.0) / NULLIF(SUM(total_seats), 0),
            1
          ),
          0
        ) AS occupancy_rate
      FROM route_trip_metrics
      GROUP BY route_id, route_name, origin_province, destination_province
      HAVING COUNT(trip_id) > 0
      ORDER BY revenue DESC, tickets_sold DESC, route_name ASC
    `;

    const { rows } = await db.query(sql, params);
    return rows;
  },

  // ==========================================================================
  // PHẦN 4: TRUY VẤN CƠ SỞ DỮ LIỆU CHO TRỢ LÝ ẢO (CHATBOT)
  // ==========================================================================

  /**
   * Tìm nhanh các chuyến xe đang mở bán (`active`) theo từ khóa điểm đi / điểm đến trong câu chat
   * (Hỗ trợ ánh xạ tên gọi thông dụng như "Sài Gòn" -> "Hồ Chí Minh", "Đà Lạt" -> "Lâm Đồng").
   *
   * @param {object} params
   * @param {string} [params.originKeyword]
   * @param {string} [params.destinationKeyword]
   * @param {string} [params.date] - `YYYY-MM-DD`
   * @param {number} [params.limit=5]
   * @returns {Promise<Array<object>>}
   */
  async searchTripsForChatbot({ originKeyword = '', destinationKeyword = '', date = '', limit = 5 } = {}) {
    const conditions = [`tr.status = 'active'`, `tr.departure_time >= CURRENT_TIMESTAMP - INTERVAL '1 hour'`];
    const params = [];

    const normOrigin = normalizePlaceKeyword(originKeyword);
    if (normOrigin) {
      params.push(`%${normOrigin}%`);
      const idx = params.length;
      conditions.push(`(r.origin_province ILIKE $${idx} OR r.name ILIKE $${idx})`);
    }

    const normDest = normalizePlaceKeyword(destinationKeyword);
    if (normDest) {
      params.push(`%${normDest}%`);
      const idx = params.length;
      conditions.push(`(r.destination_province ILIKE $${idx} OR r.name ILIKE $${idx})`);
    }

    const cleanDate = normalizeDateOnly(date);
    if (cleanDate) {
      params.push(cleanDate);
      conditions.push(`DATE(tr.departure_time) = $${params.length}::date`);
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 5, 1), 10);
    params.push(safeLimit);

    const sql = `
      SELECT
        tr.id,
        tr.departure_time,
        tr.arrival_time,
        tr.ticket_price,
        r.name AS route_name,
        r.origin_province,
        r.destination_province,
        bu.bus_type,
        bu.license_plate,
        GREATEST(
          COALESCE(sl.total_seats, 0) - COUNT(tk.id) FILTER (WHERE tk.status IN ('held', 'paid', 'checked_in')),
          0
        )::int AS available_seats
      FROM trips tr
      JOIN routes r ON r.id = tr.route_id
      LEFT JOIN buses bu ON bu.id = tr.bus_id
      LEFT JOIN seat_layouts sl ON sl.id = bu.seat_layout_id
      LEFT JOIN tickets tk ON tk.trip_id = tr.id
      WHERE ${conditions.join(' AND ')}
      GROUP BY tr.id, r.id, bu.id, sl.total_seats
      ORDER BY tr.departure_time ASC
      LIMIT $${params.length}
    `;

    const { rows } = await db.query(sql, params);
    return rows;
  },

  /**
   * Tra cứu nhanh thông tin đơn đặt chỗ hoặc mã vé lẻ khi khách hỏi Chatbot (VD: "Tra cứu vé BT2601").
   *
   * @param {string} code - Mã đặt chỗ hoặc mã vé
   * @returns {Promise<object|null>}
   */
  async lookupBookingForChatbot(code) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) return null;

    // Thử tìm theo booking_code trước
    const directBooking = await this.getElectronicTicketDetails(cleanCode);
    if (directBooking) return directBooking;

    // Nếu người dùng nhập ticket_code lẻ (VD: TK-BT2601-A01), suy ngược ra booking_code
    const { rows } = await db.query(
      `SELECT b.booking_code
       FROM tickets tk
       JOIN bookings b ON b.id = tk.booking_id
       WHERE UPPER(tk.ticket_code) = $1
       LIMIT 1`,
      [cleanCode]
    );
    if (rows[0] && rows[0].booking_code) {
      return this.getElectronicTicketDetails(rows[0].booking_code);
    }
    return null;
  },

  /**
   * Lấy các bài viết Chính sách hoàn/hủy vé (`policy`) và Câu hỏi thường gặp (`faq`) từ bảng `articles`
   * để Trợ lý ảo Chatbot trích dẫn đúng dữ liệu trong CSDL.
   *
   * @returns {Promise<Array<object>>}
   */
  async getPolicyAndFaqArticles() {
    const { rows } = await db.query(
      `SELECT id, title, slug, category, summary, content
       FROM articles
       WHERE is_published = TRUE
         AND category IN ('policy', 'faq')
       ORDER BY category ASC, id ASC`
    );
    return rows;
  },
};

ReportModel.normalizeDateOnly = normalizeDateOnly;

module.exports = ReportModel;
