// src/controllers/customer-trip.controller.js  (TV3 - Nhóm 3)
const tripModel = require('../models/trip.model');

// Giờ trong DB là TIMESTAMP giờ VN: không ép timeZone khi hiển thị (xem ghi chú ở trip.model.js)
const fmtVN = (v, opts) => (v ? new Date(v).toLocaleString('vi-VN', opts) : '');
const helpers = {
  fmtMoney: n => new Intl.NumberFormat('vi-VN').format(n || 0) + 'đ',
  fmtTime: v => fmtVN(v, { hour: '2-digit', minute: '2-digit' }),
  fmtDate: v => fmtVN(v, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }),
  fmtStopTime: v => (typeof v === 'string' ? v.slice(0, 5) : fmtVN(v, { hour: '2-digit', minute: '2-digit' }))
};

// Gom tham số tìm kiếm từ query string (dùng chung cho trang và API)
function readFilters(q) {
  return {
    origin: (q.origin || '').trim(),
    dest: (q.dest || '').trim(),
    date: (q.date || '').trim(),
    timeSlot: (q.timeSlot || '').trim(),
    busType: (q.busType || '').trim(),
    minPrice: q.minPrice,
    maxPrice: q.maxPrice,
    sort: q.sort || 'time_asc'
  };
}

// GET /
exports.renderHome = async (req, res, next) => {
  try {
    const [routes, upcoming, promotions] = await Promise.all([
      tripModel.getFeaturedRoutes(6),
      tripModel.searchTrips({ sort: 'time_asc' }),
      tripModel.getPromotions(3)
    ]);
    res.render('customer/home', {
      title: 'Đặt vé xe khách liên tỉnh',
      currentUser: req.session.user,
      routes,
      upcomingTrips: upcoming.slice(0, 6),
      promotions,
      ...helpers
    });
  } catch (err) {
    next(err);
  }
};

// GET /tim-chuyen
exports.renderSearchResults = async (req, res, next) => {
  try {
    const filters = readFilters(req.query);
    const [trips, busTypes] = await Promise.all([
      tripModel.searchTrips(filters),
      tripModel.getActiveBusTypes()
    ]);
    res.render('customer/search-results', {
      title: 'Kết quả tìm chuyến',
      currentUser: req.session.user,
      filters,
      trips,
      busTypes,
      ...helpers
    });
  } catch (err) {
    next(err);
  }
};

// GET /chuyen-xe/:id
exports.renderTripDetail = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const detail = Number.isInteger(id) ? await tripModel.getTripDetailById(id) : null;
    if (!detail) {
      return res.status(404).render('customer/trip-detail', {
        title: 'Không tìm thấy chuyến xe',
        currentUser: req.session.user,
        notFound: true,
        trip: null, pickups: [], dropoffs: [],
        ...helpers
      });
    }
    res.render('customer/trip-detail', {
      title: detail.trip.route_name,
      currentUser: req.session.user,
      notFound: false,
      ...detail,
      ...helpers
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/provinces/suggest?keyword=...
exports.apiSuggestProvinces = async (req, res) => {
  try {
    const data = await tripModel.suggestProvinces(req.query.keyword);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Không lấy được gợi ý.' });
  }
};

// GET /api/trips/filter?origin=&dest=&date=&timeSlot=&busType=&minPrice=&maxPrice=&sort=
exports.apiFilterTrips = async (req, res) => {
  try {
    const trips = await tripModel.searchTrips(readFilters(req.query));
    res.json({ success: true, trips });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Không lọc được danh sách chuyến.' });
  }
};
