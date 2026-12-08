/**
 * @file src/controllers/staff-report.controller.js
 * @description [TV5 - Nhóm 5: Vé điện tử, vận hành, báo cáo và trợ lý ảo]
 * Bộ điều khiển xử lý 3 phân hệ vận hành & quản trị của Nhóm 5:
 * 1. Quản lý danh sách Đặt chỗ cho Admin (`/admin/bookings`, xem/in Vé điện tử QR, gửi lại Email QR, hủy đơn & hoàn tiền).
 * 2. Cổng Nhân viên Soát vé tại bến (`/staff/checkin` — chọn chuyến, nhập mã vé/mã đơn hoặc bấm Check-in từng ghế).
 * 3. Dashboard Báo cáo thống kê Doanh thu, Số vé bán & Tỉ lệ lấp đầy (`/admin/dashboard`).
 */

const express = require('express');
const ReportModel = require('../models/report.model');
const mailer = require('../config/mailer');
const { requireRole, setFlash, escapeHtml } = require('../middlewares/auth.middleware');

/**
 * Kiểm tra an toàn URL điều hướng từ header `Referer` (chống Open Redirect).
 * Chỉ cho phép điều hướng về cùng host nội bộ, nếu không hợp lệ thì dùng `fallbackPath`.
 *
 * @param {import('express').Request} req
 * @param {string} [fallbackPath='/admin/bookings']
 * @returns {string}
 */
function getSafeRedirectUrl(req, fallbackPath = '/admin/bookings') {
  const referer = String(req.get('Referer') || '').trim();
  if (!referer) return fallbackPath;

  if (referer.startsWith('/') && !referer.startsWith('//')) {
    return referer;
  }

  try {
    const parsed = new URL(referer);
    const currentHost = String(req.get('host') || '').toLowerCase();
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      currentHost &&
      parsed.host.toLowerCase() === currentHost
    ) {
      const target = `${parsed.pathname}${parsed.search}`;
      return target.startsWith('/') && !target.startsWith('//') ? target : fallbackPath;
    }
  } catch (_) {
    // Bỏ qua Referer không đúng định dạng URL
  }
  return fallbackPath;
}

/** Đánh dấu các thực thể Express `app` đã được tự động gắn thêm các route POST/Preview của Nhóm 5 */
const mountedApps = new WeakSet();

/**
 * Kiểm tra xem một đường dẫn cụ thể với HTTP method tương ứng đã được đăng ký trên `app` hay chưa.
 *
 * @param {import('express').Application} app
 * @param {string} method - `'get'` | `'post'`
 * @param {string} routePath
 * @returns {boolean}
 */
function hasRegisteredRoute(app, method, routePath) {
  if (!app || !app._router || !Array.isArray(app._router.stack)) return false;
  const m = String(method || '').toLowerCase();
  return app._router.stack.some(
    (layer) => layer.route && layer.route.path === routePath && Boolean(layer.route.methods[m])
  );
}

/**
 * Tự động gắn các tuyến đường thao tác POST & xem trước Vé điện tử QR của Nhóm 5 lên `req.app`
 * ngay trong lần truy cập đầu tiên (giúp hoạt động trơn tru 100% mà không cần sửa `src/app.js` của TV2,
 * đồng thời không bị trùng lặp nếu `src/app.js` có khai báo thêm sau này).
 *
 * @param {import('express').Application} app
 */
function ensureActionRoutesMounted(app) {
  if (!app || typeof app.post !== 'function' || mountedApps.has(app)) return;
  mountedApps.add(app);

  if (!hasRegisteredRoute(app, 'post', '/staff/checkin')) {
    app.post('/staff/checkin', requireRole('staff', 'admin'), handleCheckin);
  }
  if (!hasRegisteredRoute(app, 'post', '/admin/bookings/:bookingCode/cancel')) {
    app.post('/admin/bookings/:bookingCode/cancel', requireRole('admin'), cancelBookingAdmin);
  }
  if (!hasRegisteredRoute(app, 'post', '/admin/bookings/:bookingCode/resend-ticket')) {
    app.post(
      '/admin/bookings/:bookingCode/resend-ticket',
      requireRole('admin'),
      resendElectronicTicket
    );
  }
  if (!hasRegisteredRoute(app, 'get', '/admin/bookings/:bookingCode/e-ticket')) {
    app.get('/admin/bookings/:bookingCode/e-ticket', requireRole('admin'), previewElectronicTicket);
  }
  if (!hasRegisteredRoute(app, 'get', '/staff/bookings/:bookingCode/e-ticket')) {
    app.get(
      '/staff/bookings/:bookingCode/e-ticket',
      requireRole('staff', 'admin'),
      previewElectronicTicket
    );
  }
  if (!hasRegisteredRoute(app, 'get', '/admin/dashboard/export-csv')) {
    app.get('/admin/dashboard/export-csv', requireRole('admin'), exportDashboardCsv);
  }
}

/**
 * Đọc và xóa thông báo Flash (`successMsg`, `errorMsg`, `etherealPreviewUrl`) từ Session / Locals.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @returns {{ successMsg: string|null, errorMsg: string|null, etherealPreviewUrl: string|null }}
 */
function consumeFlash(req, res) {
  const locals = (res && res.locals) || {};
  const successMsg = locals.successMsg || (req.session && req.session.successMsg) || null;
  const errorMsg = locals.errorMsg || (req.session && req.session.errorMsg) || null;
  const etherealPreviewUrl = (req.session && req.session.etherealPreviewUrl) || null;

  if (req.session) {
    delete req.session.successMsg;
    delete req.session.errorMsg;
    delete req.session.etherealPreviewUrl;
  }
  return { successMsg, errorMsg, etherealPreviewUrl };
}

/** Bộ hàm định dạng hiển thị tiền tệ VNĐ và ngày giờ chuẩn Việt Nam truyền xuống EJS */
const viewHelpers = {
  fmtMoney(val) {
    return `${new Intl.NumberFormat('vi-VN').format(Number(val || 0))} đ`;
  },
  fmtDateTime(val) {
    if (!val) return '—';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  },
};

// ============================================================================
// 1. QUẢN LÝ ĐẶT CHỖ CHO ADMIN (NGÀY 3 — /admin/bookings)
// ============================================================================

/**
 * Hiển thị trang Admin Quản lý toàn bộ đơn đặt chỗ (`GET /admin/bookings`),
 * hỗ trợ lọc theo trạng thái, tuyến xe, ngày đi và tìm kiếm theo mã đặt chỗ / tên / SĐT / Email.
 */
async function renderAdminBookings(req, res, next) {
  try {
    ensureActionRoutesMounted(req.app);

    const filters = {
      status: String(req.query.status || '').trim(),
      routeId: String(req.query.routeId || '').trim(),
      date: String(req.query.date || '').trim(),
      keyword: String(req.query.keyword || '').trim(),
    };

    const [bookings, routes] = await Promise.all([
      ReportModel.getAllBookingsForAdmin(filters),
      ReportModel.getActiveRoutesList(),
    ]);

    const stats = bookings.reduce(
      (acc, item) => {
        acc.total += 1;
        if (item.status === 'paid') acc.paid += 1;
        if (item.status === 'checked_in') acc.checkedIn += 1;
        if (item.status === 'pending') acc.pending += 1;
        if (item.status === 'cancelled') acc.cancelled += 1;
        if (item.status === 'expired') acc.expired += 1;
        if (item.status === 'paid' || item.status === 'checked_in') {
          acc.netRevenue += Number(item.total_amount || 0) - Number(item.refund_amount || 0);
        }
        return acc;
      },
      { total: 0, paid: 0, checkedIn: 0, pending: 0, cancelled: 0, expired: 0, netRevenue: 0 }
    );

    return res.render('admin/bookings', {
      title: 'Quản lý Đặt chỗ & Vé điện tử',
      currentUser: (res.locals && res.locals.currentUser) || (req.session && req.session.user) || null,
      ...consumeFlash(req, res),
      bookings,
      routes,
      filters,
      stats,
      ...viewHelpers,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Xử lý Admin bấm Hủy đơn đặt chỗ & Hoàn tiền 100% (`POST /admin/bookings/:bookingCode/cancel`).
 */
async function cancelBookingAdmin(req, res) {
  const bookingCode = String(req.params.bookingCode || req.body.bookingCode || '').trim();
  try {
    const cancelled = await ReportModel.adminCancelAndRefundBooking(bookingCode);
    const refundFormatted = viewHelpers.fmtMoney(cancelled.refund_amount);
    const msg =
      Number(cancelled.refund_amount) > 0
        ? `Đã hủy đơn #${cancelled.booking_code}, nhả ghế và ghi nhận hoàn tiền 100% (${refundFormatted}).`
        : `Đã hủy đơn giữ chỗ #${cancelled.booking_code} và nhả ghế thành công.`;
    setFlash(req, 'success', msg);
  } catch (err) {
    setFlash(req, 'danger', err.message || 'Không thể hủy đơn đặt chỗ.');
  }
  return res.redirect(getSafeRedirectUrl(req, '/admin/bookings'));
}

/**
 * Xử lý Admin bấm Gửi lại Email Vé điện tử QR (`POST /admin/bookings/:bookingCode/resend-ticket`).
 */
async function resendElectronicTicket(req, res) {
  const bookingCode = String(req.params.bookingCode || req.body.bookingCode || '').trim();
  try {
    const protocol = req.protocol || 'http';
    const host = req.get('host') || 'localhost:3000';
    const baseUrl = `${protocol}://${host}`;

    const result = await mailer.sendElectronicTicketEmail(bookingCode, { baseUrl });
    if (result.previewUrl && req.session) {
      req.session.etherealPreviewUrl = result.previewUrl;
    }
    setFlash(
      req,
      'success',
      `Đã tạo mã QR và gửi Email Vé điện tử #${result.bookingCode} tới ${result.to}.`
    );
  } catch (err) {
    setFlash(req, 'danger', err.message || 'Không gửi được Email vé điện tử.');
  }
  return res.redirect(getSafeRedirectUrl(req, '/admin/bookings'));
}

/**
 * Mở xem & in trực tiếp bản Vé điện tử QR (`e-ticket.ejs`) ngay trên trình duyệt
 * (`GET /admin/bookings/:bookingCode/e-ticket` hoặc `/staff/bookings/:bookingCode/e-ticket`).
 */
async function previewElectronicTicket(req, res, next) {
  try {
    const bookingCode = String(req.params.bookingCode || '').trim();
    const protocol = req.protocol || 'http';
    const host = req.get('host') || 'localhost:3000';
    const baseUrl = `${protocol}://${host}`;

    const { html, booking } = await mailer.renderElectronicTicketHtml(bookingCode, { baseUrl });

    const safeBookingCode = escapeHtml(booking.booking_code);
    const safePassengerName = escapeHtml(booking.passenger_name);

    const toolbarHtml = `
      <div style="background:#0F172A;color:#FFFFFF;padding:10px 20px;font-family:Arial,sans-serif;display:flex;justify-content:space-between;align-items:center;gap:12px;position:sticky;top:0;z-index:999;">
        <div style="font-size:13px;">
          <strong>Xem trước Vé điện tử QR:</strong> Mã đơn <span style="color:#FDBA74;font-weight:bold;">#${safeBookingCode}</span> (${safePassengerName})
        </div>
        <div style="display:flex;gap:8px;">
          <button onclick="window.print()" style="background:#EA580C;color:#FFFFFF;border:none;padding:7px 14px;border-radius:6px;font-weight:bold;cursor:pointer;font-size:13px;">
            In vé / Lưu PDF
          </button>
          <button onclick="window.close(); history.back();" style="background:#334155;color:#FFFFFF;border:none;padding:7px 14px;border-radius:6px;cursor:pointer;font-size:13px;">
            Quay lại
          </button>
        </div>
      </div>
      <style>@media print { div[style*="position:sticky"] { display: none !important; } }</style>
    `;

    const injectedHtml = html.replace(/<body([^>]*)>/i, `<body$1>${toolbarHtml}`);
    return res.status(200).send(injectedHtml);
  } catch (err) {
    setFlash(req, 'danger', err.message || 'Không tìm thấy vé điện tử.');
    return res.redirect('/admin/bookings');
  }
}

// ============================================================================
// 2. CỔNG NHÂN VIÊN SOÁT VÉ TẠI BẾN (NGÀY 4 — /staff/checkin)
// ============================================================================

/**
 * Hiển thị cổng Nhân viên Soát vé hành khách theo chuyến (`GET /staff/checkin`).
 */
async function renderCheckin(req, res, next) {
  try {
    ensureActionRoutesMounted(req.app);

    const filters = {
      date: String(req.query.date || '').trim(),
      routeId: String(req.query.routeId || '').trim(),
      q: String(req.query.q || '').trim(),
    };

    const [trips, routes] = await Promise.all([
      ReportModel.getTripsForCheckin({ date: filters.date, routeId: filters.routeId }),
      ReportModel.getActiveRoutesList(),
    ]);

    let selectedTripId = parseInt(req.query.tripId, 10) || null;
    let selectedTrip = trips.find((t) => t.id === selectedTripId) || null;

    // Nếu chưa chọn chuyến, ưu tiên tự chọn chuyến đang có khách đặt vé để thuận tiện soát vé ngay
    if (!selectedTrip && trips.length > 0) {
      selectedTrip =
        trips.find((t) => Number(t.paid_tickets_count) > 0) ||
        trips.find((t) => Number(t.valid_tickets_count) > 0) ||
        trips[0];
      selectedTripId = selectedTrip ? selectedTrip.id : null;
    }

    const allPassengers = selectedTripId ? await ReportModel.getPassengersByTrip(selectedTripId) : [];

    // Tính tiến độ soát vé trên TOÀN BỘ hành khách của chuyến trước khi lọc từ khóa tìm kiếm `q`
    const checkinStats = allPassengers.reduce(
      (acc, p) => {
        if (p.ticket_status === 'paid') acc.waiting += 1;
        if (p.ticket_status === 'checked_in') acc.checkedIn += 1;
        if (p.ticket_status === 'held') acc.held += 1;
        return acc;
      },
      { waiting: 0, checkedIn: 0, held: 0 }
    );
    const totalValid = checkinStats.waiting + checkinStats.checkedIn;
    checkinStats.totalValid = totalValid;
    checkinStats.progressPercent =
      totalValid > 0 ? Math.round((checkinStats.checkedIn * 100) / totalValid) : 0;

    // Hỗ trợ lọc nhanh tên / SĐT / mã ghế ngay trong chuyến đang chọn
    let passengers = allPassengers;
    if (filters.q) {
      const kw = filters.q.toLowerCase();
      passengers = allPassengers.filter(
        (p) =>
          String(p.seat_code || '').toLowerCase().includes(kw) ||
          String(p.ticket_code || '').toLowerCase().includes(kw) ||
          String(p.booking_code || '').toLowerCase().includes(kw) ||
          String(p.passenger_name || '').toLowerCase().includes(kw) ||
          String(p.passenger_phone || '').toLowerCase().includes(kw)
      );
    }

    return res.render('staff/checkin', {
      title: 'Cổng Nhân viên Soát vé (Check-in) tại bến',
      currentUser: (res.locals && res.locals.currentUser) || (req.session && req.session.user) || null,
      ...consumeFlash(req, res),
      trips,
      routes,
      selectedTrip,
      selectedTripId,
      passengers,
      checkinStats,
      filters,
      lastCheckedSeats: String(req.query.checkedSeats || '').trim(),
      ...viewHelpers,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Xử lý thao tác bấm nút "Check-in lên xe" hoặc nhập nhanh Mã vé / Mã đặt chỗ (`POST /staff/checkin`).
 */
async function handleCheckin(req, res) {
  const code = String(req.body.code || req.body.ticketOrBookingCode || '').trim();
  const currentTripId = parseInt(req.body.tripId, 10) || null;
  const enforceTrip = String(req.body.enforceTrip || '') === '1';
  const staffUser = (res.locals && res.locals.currentUser) || (req.session && req.session.user) || null;
  const staffUserId = staffUser && staffUser.id ? staffUser.id : null;

  try {
    const result = await ReportModel.checkInTicket({
      ticketOrBookingCode: code,
      staffUserId,
      tripId: enforceTrip ? currentTripId : null,
    });

    const seatsStr = result.checkedInSeats.join(', ');
    setFlash(
      req,
      'success',
      `Soát vé thành công! Hành khách ${result.passengerName} (${result.passengerPhone}) — Ghế: ${seatsStr} (Đơn #${result.bookingCode}) đã lên xe.`
    );

    const targetTripId = result.tripId || currentTripId || '';
    return res.redirect(
      `/staff/checkin?tripId=${encodeURIComponent(targetTripId)}&checkedSeats=${encodeURIComponent(
        seatsStr
      )}`
    );
  } catch (err) {
    setFlash(req, 'danger', err.message || 'Không thể soát vé.');
    const backTrip = currentTripId ? `?tripId=${encodeURIComponent(currentTripId)}` : '';
    return res.redirect(`/staff/checkin${backTrip}`);
  }
}

// ============================================================================
// 3. DASHBOARD BÁO CÁO & THỐNG KÊ (NGÀY 5 — /admin/dashboard)
// ============================================================================

/**
 * Thoát chuỗi an toàn khi xuất tệp CSV mở trực tiếp trên Microsoft Excel (UTF-8 BOM).
 *
 * @param {any} val
 * @returns {string}
 */
function escapeCsvCell(val) {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Hiển thị trang Dashboard Báo cáo Doanh thu, Số vé bán & Tỉ lệ lấp đầy (`GET /admin/dashboard`),
 * đồng thời hỗ trợ trả JSON khi có `?format=json`.
 */
async function renderDashboard(req, res, next) {
  try {
    ensureActionRoutesMounted(req.app);

    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const groupBy = req.query.groupBy === 'month' ? 'month' : 'day';

    const [summary, revenueByTime, revenueByRoute] = await Promise.all([
      ReportModel.getOverviewMetrics({ startDate, endDate }),
      ReportModel.getRevenueAndTicketsByTime({ startDate, endDate, groupBy }),
      ReportModel.getRevenueAndOccupancyByRoute({ startDate, endDate }),
    ]);

    if (String(req.query.format || '').toLowerCase() === 'json') {
      return res.json({
        success: true,
        filters: { startDate, endDate, groupBy },
        summary,
        revenueByTime,
        revenueByRoute,
      });
    }

    return res.render('admin/dashboard', {
      title: 'Dashboard Thống kê Doanh thu & Tỉ lệ lấp đầy',
      currentUser: (res.locals && res.locals.currentUser) || (req.session && req.session.user) || null,
      ...consumeFlash(req, res),
      summary,
      revenueByTime,
      revenueByRoute,
      filters: { startDate, endDate, groupBy },
      ...viewHelpers,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Xuất báo cáo thống kê Doanh thu & Tỉ lệ lấp đầy (Theo thời gian & Theo tuyến) ra file CSV (`GET /admin/dashboard/export-csv`).
 */
async function exportDashboardCsv(req, res, next) {
  try {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const groupBy = req.query.groupBy === 'month' ? 'month' : 'day';

    const [summary, revenueByTime, revenueByRoute] = await Promise.all([
      ReportModel.getOverviewMetrics({ startDate, endDate }),
      ReportModel.getRevenueAndTicketsByTime({ startDate, endDate, groupBy }),
      ReportModel.getRevenueAndOccupancyByRoute({ startDate, endDate }),
    ]);

    const lines = [];
    lines.push('BAO CAO THONG KE DOANH THU VA TI LE LAP DAY - BUSTICKET');
    lines.push(
      [
        'Tu ngay',
        escapeCsvCell(startDate || 'Tat ca'),
        'Den ngay',
        escapeCsvCell(endDate || 'Tat ca'),
      ].join(',')
    );
    lines.push(
      [
        'Tong doanh thu (VND)',
        escapeCsvCell(summary.total_revenue),
        'Tong ve da ban',
        escapeCsvCell(summary.total_tickets_sold),
        'Tong chuyen',
        escapeCsvCell(summary.total_trips),
        'Ti le lap day TB (%)',
        escapeCsvCell(summary.avg_occupancy_rate),
      ].join(',')
    );
    lines.push('');

    lines.push('1. THONG KE THEO THOI GIAN');
    lines.push('Moc thoi gian,So chuyen,Tong ghe cung ung,So ve da ban,Ti le lap day (%),Doanh thu (VND)');
    revenueByTime.forEach((row) => {
      lines.push(
        [
          escapeCsvCell(row.period_label),
          escapeCsvCell(row.trip_count),
          escapeCsvCell(row.total_capacity),
          escapeCsvCell(row.tickets_sold),
          escapeCsvCell(row.occupancy_rate),
          escapeCsvCell(row.revenue),
        ].join(',')
      );
    });
    lines.push('');

    lines.push('2. THONG KE THEO TUYEN XE');
    lines.push('Ma tuyen,Ten tuyen,Tinh di,Tinh den,So chuyen,Tong ghe cung ung,So ve da ban,Ti le lap day (%),Doanh thu (VND)');
    revenueByRoute.forEach((row) => {
      lines.push(
        [
          escapeCsvCell(row.route_id),
          escapeCsvCell(row.route_name),
          escapeCsvCell(row.origin_province),
          escapeCsvCell(row.destination_province),
          escapeCsvCell(row.trip_count),
          escapeCsvCell(row.total_capacity),
          escapeCsvCell(row.tickets_sold),
          escapeCsvCell(row.occupancy_rate),
          escapeCsvCell(row.revenue),
        ].join(',')
      );
    });

    const csvContent = `\uFEFF${lines.join('\r\n')}\r\n`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="busticket_dashboard_report.csv"'
    );
    return res.status(200).send(csvContent);
  } catch (err) {
    return next(err);
  }
}

// Router tích hợp phòng khi cần mount trực tiếp trong app.js
const router = express.Router();
router.get('/admin/bookings', requireRole('admin'), renderAdminBookings);
router.post('/admin/bookings/:bookingCode/cancel', requireRole('admin'), cancelBookingAdmin);
router.post(
  '/admin/bookings/:bookingCode/resend-ticket',
  requireRole('admin'),
  resendElectronicTicket
);
router.get('/admin/bookings/:bookingCode/e-ticket', requireRole('admin'), previewElectronicTicket);
router.get('/staff/checkin', requireRole('staff', 'admin'), renderCheckin);
router.post('/staff/checkin', requireRole('staff', 'admin'), handleCheckin);
router.get(
  '/staff/bookings/:bookingCode/e-ticket',
  requireRole('staff', 'admin'),
  previewElectronicTicket
);
router.get('/admin/dashboard', requireRole('admin'), renderDashboard);
router.get('/admin/dashboard/export-csv', requireRole('admin'), exportDashboardCsv);

module.exports = {
  router,
  renderAdminBookings,
  cancelBookingAdmin,
  resendElectronicTicket,
  previewElectronicTicket,
  renderCheckin,
  handleCheckin,
  renderDashboard,
  exportDashboardCsv,
};
