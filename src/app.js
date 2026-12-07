// [TV2 - Nhóm 2 & TV1 - Bảo mật chung] Khởi tạo Express, cấu hình EJS, Session, Security Headers & Định tuyến 5 Nhóm Full-Stack
require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');

const AuthController = require('./controllers/auth.controller');
const AdminCatalogController = require('./controllers/admin-catalog.controller');
const AdminTripController = require('./controllers/admin-trip.controller');
const CustomerTripController = require('./controllers/customer-trip.controller');
const BookingController = require('./controllers/booking.controller');
const StaffReportController = require('./controllers/staff-report.controller');
const ChatbotController = require('./controllers/chatbot.controller');
const BookingModel = require('./models/booking.model');
const { checkAccountActive, requireRole } = require('./middlewares/auth.middleware');

const app = express();
const PORT = process.env.PORT || 3000;

// Ẩn thông tin framework Express (chống fingerprint)
app.disable('x-powered-by');

// Security Headers chuẩn cho toàn bộ ứng dụng (TV1 - Bảo mật chung)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Cấu hình View Engine EJS (SSR)
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Middlewares (giới hạn kích thước payload 2MB tránh DoS)
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(
  session({
    name: 'busticket.sid',
    secret: process.env.SESSION_SECRET || 'bus-ticket-booking-secret-key-2026',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 1000 * 60 * 60 * 24,
    },
  })
);

app.use((req, res, next) => {
  res.locals.currentPath = req.path || '/';
  next();
});

app.use(checkAccountActive);

// === NHÓM 1 (TV1): TÀI KHOẢN, XÁC THỰC & BẢO MẬT ===
app.use('/', AuthController.router);
app.use('/admin', requireRole('admin'));
app.use('/staff', requireRole('staff', 'admin'));

// === NHÓM 2 (TV2): DANH MỤC VẬN HÀNH, NỘI DUNG & TRANG TĨNH TAILWIND ===
app.get(['/gioi-thieu', '/chinh-sach', '/faq'], AdminCatalogController.staticPage);
app.get(['/tin-tuc', '/tin-tuc/:slug'], AdminCatalogController.news);
for (const kind of ['stations', 'routes', 'seat-layouts', 'buses', 'articles']) {
  const router = express.Router();
  router.get('/', AdminCatalogController.list);
  router.post('/', AdminCatalogController.save);
  router.post('/:id', AdminCatalogController.save);
  if (['stations', 'routes'].includes(kind)) router.post('/:id/toggle', AdminCatalogController.toggle);
  if (['seat-layouts', 'articles'].includes(kind)) router.post('/:id/delete', AdminCatalogController.remove);
  app.use(`/admin/${kind}`, router);
}

// === NHÓM 3 (TV3): LỊCH CHẠY & TÌM KIẾM CHUYẾN ===
app.get('/', CustomerTripController.renderHome);
app.get('/tim-chuyen', CustomerTripController.renderSearchResults);
app.get('/chuyen-xe/:id', CustomerTripController.renderTripDetail);
app.get('/admin/trips', AdminTripController.listSchedule);
app.post('/admin/trips', AdminTripController.createTrip);
app.post('/admin/trips/:id/stops', AdminTripController.manageStops);
app.post('/admin/trips/:id/status', AdminTripController.changeStatus);
app.get('/api/provinces/suggest', CustomerTripController.apiSuggestProvinces);
app.get('/api/trips/filter', CustomerTripController.apiFilterTrips);

// === NHÓM 4 (TV4): ĐẶT VÉ, CHỌN GHẾ & THANH TOÁN ===
app.get('/dat-ve/:id', BookingController.renderSeatBooking);
app.get('/thanh-toan/:bookingCode', BookingController.renderPayment);
app.get('/tra-cuu-ve', BookingController.renderLookupTicket);
app.get('/api/trips/:id/seats', BookingController.apiGetTripSeats);

// === NHÓM 5 (TV5): VÉ ĐIỆN TỬ, VẬN HÀNH, BÁO CÁO & TRỢ LÝ ẢO ===
app.use('/', StaffReportController.router);
app.post('/api/chatbot/ask', ChatbotController.ask);

// === XỬ LÝ LỖI 404 (KHÔNG TÌM THẤY TRANG / API) ===
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      success: false,
      message: 'API endpoint không tồn tại.',
    });
  }
  return res.status(404).render('errors/error', {
    title: '404 - Không tìm thấy trang',
    statusCode: 404,
    errorTitle: 'Không tìm thấy trang yêu cầu',
    errorMessage: 'Đường dẫn bạn truy cập không tồn tại hoặc đã bị gỡ bỏ.',
  });
});

// === XỬ LÝ LỖI HỆ THỐNG TOÀN CỤC 500 (KHÔNG LỘ STACK TRACE RA TRÌNH DUYỆT) ===
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[BUS-TICKET-WEB Error]:', err && err.stack ? err.stack : err);
  const status = err && Number.isInteger(err.status) && err.status >= 400 && err.status < 600
    ? err.status
    : 500;

  if (req.path.startsWith('/api/')) {
    return res.status(status).json({
      success: false,
      message: status === 500 ? 'Hệ thống đang gặp sự cố tạm thời. Vui lòng thử lại sau.' : err.message,
    });
  }

  return res.status(status).render('errors/error', {
    title: `${status} - Lỗi hệ thống`,
    statusCode: status,
    errorTitle: status === 403 ? 'Không có quyền truy cập' : 'Đã xảy ra lỗi hệ thống',
    errorMessage:
      status === 500
        ? 'Hệ thống đang gặp sự cố tạm thời. Vui lòng thử lại sau hoặc quay về trang chủ.'
        : err.message || 'Yêu cầu không hợp lệ.',
  });
});

// Job ngầm 30 giây/lần tự động nhả ghế giữ quá hạn 10 phút (pending -> expired)
const releaseTimer = setInterval(async () => {
  try {
    await BookingModel.releaseExpiredHolds();
  } catch (_) {
    // Bỏ qua lỗi khi DB chưa sẵn sàng
  }
}, 30000);
if (typeof releaseTimer.unref === 'function') {
  releaseTimer.unref();
}

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[BUS-TICKET-WEB] Server đang chạy tại http://localhost:${PORT}`);
  });
}

module.exports = app;
