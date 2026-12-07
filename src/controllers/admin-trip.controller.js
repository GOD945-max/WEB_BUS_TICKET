// src/controllers/admin-trip.controller.js  (TV3 - Nhóm 3)
const tripModel = require('../models/trip.model');

// Cột trong DB là TIMESTAMP (không múi giờ) và ô nhập datetime-local cũng là giờ Việt Nam,
// nên lưu nguyên chuỗi "YYYY-MM-DDTHH:MM". Chuỗi cùng định dạng so sánh được bằng toán tử < >.
function cleanDateTime(value) {
  const v = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? v : null;
}

// Không truyền timeZone: giờ trong DB đã là giờ VN, Date do pg tạo ra đọc lại bằng chính múi giờ tiến trình nên khớp.
const fmtVN = (v, opts) => (v ? new Date(v).toLocaleString('vi-VN', opts) : '');
const helpers = {
  fmtDateTime: v => fmtVN(v, { dateStyle: 'short', timeStyle: 'short' }),
  fmtStopTime: v => (typeof v === 'string' ? v.slice(0, 5) : fmtVN(v, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })),
  fmtMoney: n => new Intl.NumberFormat('vi-VN').format(n || 0) + 'đ'
};

// Dùng cơ chế flash của TV1 (req.session.successMsg / errorMsg, middleware checkAccountActive đưa vào res.locals)
const { setFlash } = require('../middlewares/auth.middleware');

// Lấy thông báo từ res.locals (nếu TV2 đã gắn checkAccountActive) hoặc trực tiếp từ session
function takeFlash(req, res) {
  const successMsg = res.locals.successMsg || req.session.successMsg || null;
  const errorMsg = res.locals.errorMsg || req.session.errorMsg || null;
  delete req.session.successMsg;
  delete req.session.errorMsg;
  return { successMsg, errorMsg };
}

// GET /admin/trips
exports.listSchedule = async (req, res, next) => {
  try {
    const [trips, options, stopsByTrip] = await Promise.all([
      tripModel.getAllTripsForAdmin(),
      tripModel.getFormOptions(),
      tripModel.getStopsGroupedByTrip()
    ]);
    res.render('admin/trips/schedule', {
      title: 'Quản lý chuyến xe',
      currentUser: req.session.user,
      ...takeFlash(req, res),
      trips,
      stopsByTrip,
      transitions: tripModel.ALLOWED_TRANSITIONS,
      ...options,
      ...helpers
    });
  } catch (err) {
    next(err);
  }
};

// POST /admin/trips  -> tạo chuyến nháp
exports.createTrip = async (req, res) => {
  try {
    const routeId = parseInt(req.body.routeId, 10);
    const busId = parseInt(req.body.busId, 10) || null;
    const ticketPrice = Number(req.body.ticketPrice);
    const departureTime = cleanDateTime(req.body.departureTime);
    const arrivalTime = cleanDateTime(req.body.arrivalTime);

    if (!routeId) throw new Error('Vui lòng chọn tuyến.');
    if (!departureTime || !arrivalTime) throw new Error('Vui lòng nhập giờ khởi hành và giờ đến.');
    if (arrivalTime <= departureTime) throw new Error('Giờ đến phải sau giờ khởi hành.');
    if (!(ticketPrice > 0)) throw new Error('Giá vé phải lớn hơn 0.');

    await tripModel.createTripDraft({ routeId, busId, departureTime, arrivalTime, ticketPrice });
    setFlash(req, 'success', 'Đã tạo chuyến mới ở trạng thái nháp.');
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  res.redirect('/admin/trips');
};

// POST /admin/trips/:id/stops  -> thêm hoặc xóa điểm dừng (phân biệt bằng body.action)
exports.manageStops = async (req, res) => {
  const tripId = parseInt(req.params.id, 10);
  try {
    if (req.body.action === 'delete') {
      await tripModel.deleteTripStop(parseInt(req.body.stopId, 10));
      setFlash(req, 'success', 'Đã xóa điểm dừng.');
    } else {
      const stationId = parseInt(req.body.stationId, 10);
      const stopOrder = parseInt(req.body.stopOrder, 10) || 1;
      const stopTime = cleanDateTime(req.body.stopTime);
      if (!stationId) throw new Error('Vui lòng chọn bến.');
      if (!stopTime) throw new Error('Vui lòng nhập giờ đón/trả.');
      await tripModel.addTripStop({ tripId, stationId, stopType: req.body.stopType, stopTime, stopOrder });
      setFlash(req, 'success', 'Đã thêm điểm dừng.');
    }
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  res.redirect('/admin/trips');
};

// POST /admin/trips/:id/status  -> đổi trạng thái theo vòng đời
exports.changeStatus = async (req, res) => {
  const tripId = parseInt(req.params.id, 10);
  const labels = { active: 'mở bán', departed: 'xuất bến', completed: 'hoàn thành', cancelled: 'hủy (hoàn tiền 100%)' };
  try {
    const newStatus = req.body.status;
    if (!labels[newStatus]) throw new Error('Trạng thái không hợp lệ.');
    await tripModel.updateTripStatus(tripId, newStatus);
    setFlash(req, 'success', `Đã ${labels[newStatus]} chuyến #${tripId}.`);
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  res.redirect('/admin/trips');
};
