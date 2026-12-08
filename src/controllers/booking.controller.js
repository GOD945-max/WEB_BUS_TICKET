/**
 * @file src/controllers/booking.controller.js
 * @description [TV4 - Nhóm 4: Đặt vé, chọn ghế và thanh toán]
 * Controller xử lý trọn bộ luồng nghiệp vụ đặt vé xe khách:
 *  - GET  /dat-ve/:id                    : Hiển thị sơ đồ ghế 1/2 tầng & form đặt vé (hỗ trợ cả Guest Checkout & Customer)
 *  - GET  /api/trips/:id/seats           : API JSON trả về trạng thái ghế theo thời gian thực (AJAX polling không cần F5)
 *  - POST /api/bookings/hold             : API JSON tạo Transaction giữ ghế 10 phút (`pending` / `held`) chống double-booking
 *  - GET  /thanh-toan/:bookingCode       : Trang Cổng thanh toán giả lập với đồng hồ đếm ngược 10 phút & trạng thái đơn
 *  - POST /thanh-toan/:bookingCode/confirm : Xác nhận thanh toán giả lập (`pending` -> `paid`) + gọi TV5 gửi Email Vé điện tử QR
 *  - POST /thanh-toan/:bookingCode/cancel  : Hủy giữ chỗ (`pending` -> `cancelled`) & nhả ghế ngay lập tức
 *  - GET/POST /tra-cuu-ve                : Tra cứu vé trực tuyến bằng `booking_code` (+ SĐT tùy chọn), không cần đăng nhập
 *  - POST /tra-cuu-ve/cancel             : Hủy vé trực tuyến tuân thủ chính sách trước giờ khởi hành >= 24 giờ (hoàn 100%)
 */

const express = require('express');
const BookingModel = require('../models/booking.model');
const mailer = require('../config/mailer');
const {
  cleanString,
  isValidEmail,
  isValidVietnamPhone,
  setFlash,
} = require('../middlewares/auth.middleware');

const PAYMENT_METHOD_LABELS = {
  qr_bank: 'Chuyển khoản QR Ngân hàng (VietQR)',
  momo: 'Ví điện tử MoMo',
  vnpay: 'Cổng thanh toán VNPay-QR',
  atm: 'Thẻ ATM nội địa / Visa / Mastercard',
};

/**
 * Bộ hàm định dạng hiển thị tiếng Việt chuẩn cho EJS templates của TV4.
 */
const viewHelpers = {
  fmtMoney(amount) {
    const num = Number(amount || 0);
    return `${num.toLocaleString('vi-VN')} đ`;
  },
  fmtDateTime(value) {
    if (!value) return '--';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  },
  fmtTime(value) {
    if (!value) return '--:--';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  },
  fmtDate(value) {
    if (!value) return '--/--/----';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('vi-VN', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  },
  fmtCountdown(totalSeconds) {
    const secs = Math.max(0, parseInt(totalSeconds, 10) || 0);
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    return `${m}:${s}`;
  },
  busTypeLabel(busType) {
    const map = {
      sleeper: 'Giường nằm cao cấp',
      limousine: 'Limousine VIP',
      seater: 'Ghế ngồi tiêu chuẩn',
    };
    return map[String(busType || '').toLowerCase()] || busType || 'Xe khách liên tỉnh';
  },
  bookingStatusInfo(status) {
    const map = {
      pending: {
        label: 'Đang giữ ghế (chờ thanh toán)',
        badgeClass: 'text-bg-warning',
        icon: 'bi-hourglass-split',
      },
      paid: {
        label: 'Đã thanh toán',
        badgeClass: 'text-bg-success',
        icon: 'bi-check-circle-fill',
      },
      checked_in: {
        label: 'Đã soát vé lên xe',
        badgeClass: 'text-bg-primary',
        icon: 'bi-patch-check-fill',
      },
      cancelled: {
        label: 'Đã hủy vé',
        badgeClass: 'text-bg-danger',
        icon: 'bi-x-circle-fill',
      },
      expired: {
        label: 'Hết hạn giữ chỗ (10 phút)',
        badgeClass: 'text-bg-secondary',
        icon: 'bi-clock-history',
      },
    };
    return (
      map[String(status || '').toLowerCase()] || {
        label: status || 'Không xác định',
        badgeClass: 'text-bg-secondary',
        icon: 'bi-question-circle',
      }
    );
  },
  ticketStatusInfo(status) {
    const map = {
      held: { label: 'Đang giữ chỗ', badgeClass: 'text-bg-warning' },
      paid: { label: 'Hợp lệ (Đã thanh toán)', badgeClass: 'text-bg-success' },
      checked_in: { label: 'Đã lên xe', badgeClass: 'text-bg-primary' },
      cancelled: { label: 'Đã hủy', badgeClass: 'text-bg-danger' },
      expired: { label: 'Hết hạn', badgeClass: 'text-bg-secondary' },
    };
    return (
      map[String(status || '').toLowerCase()] || {
        label: status || 'Không rõ',
        badgeClass: 'text-bg-secondary',
      }
    );
  },
  paymentMethodLabel(method) {
    return PAYMENT_METHOD_LABELS[method] || PAYMENT_METHOD_LABELS.qr_bank;
  },
};

/**
 * Xây dựng đường dẫn gốc `baseUrl` (ví dụ `http://localhost:3000`) phục vụ liên kết trong Email Vé điện tử QR.
 *
 * @param {import('express').Request} req
 * @returns {string}
 */
function resolveBaseUrl(req) {
  if (process.env.APP_URL) return String(process.env.APP_URL).replace(/\/+$/, '');
  const protocol = req.protocol || 'http';
  const host = req.get && req.get('host') ? req.get('host') : `localhost:${process.env.PORT || 3000}`;
  return `${protocol}://${host}`;
}

/**
 * Chuẩn hóa chuỗi địa chỉ trả về từ `BookingModel.getTripForBooking` hoặc lỗi 404 thân thiện.
 */
function renderNotFoundPage(res, title, message) {
  return res.status(404).render('errors/error', {
    title: `404 - ${title}`,
    statusCode: 404,
    errorTitle: title,
    errorMessage: message,
  });
}

/**
 * Chuyển đổi cấu trúc `seat_map` (`{ floor1: [...], floor2: [...] }`) từ CSDL
 * thành mảng các tầng chuẩn để EJS vẽ lưới 1 tầng hoặc 2 tầng trực quan.
 *
 * @param {object} layout
 * @returns {Array<{ floor: number, label: string, seats: string[] }>}
 */
function buildFloorsArray(layout) {
  if (!layout) return [];
  if (Array.isArray(layout.floors) && layout.floors.length > 0) {
    return layout.floors;
  }
  const seatMap = layout.seat_map || {};
  const floor1 = Array.isArray(seatMap.floor1) ? seatMap.floor1 : [];
  const floor2 = Array.isArray(seatMap.floor2) ? seatMap.floor2 : [];
  const floors = [];
  if (floor1.length > 0) {
    floors.push({
      floor: 1,
      label: floor2.length > 0 ? 'Tầng 1 (Tầng dưới)' : 'Sơ đồ chỗ ngồi',
      seats: floor1,
    });
  }
  if (floor2.length > 0) {
    floors.push({
      floor: 2,
      label: 'Tầng 2 (Tầng trên)',
      seats: floor2,
    });
  }
  return floors;
}

/**
 * Chuyển đổi danh sách ghế đã giữ / đã bán từ mảng SQL sang map `{ [seatCode]: { status, ... } }`
 * giúp tra cứu O(1) trên cả EJS và AJAX Polling phía trình duyệt.
 *
 * @param {Array<object>|object} occupiedSeats
 * @returns {Record<string, object>}
 */
function occupiedListToMap(occupiedSeats) {
  if (!occupiedSeats) return {};
  if (!Array.isArray(occupiedSeats)) return occupiedSeats;
  const map = {};
  for (const item of occupiedSeats) {
    if (item && item.seat_code) {
      map[String(item.seat_code).toUpperCase()] = {
        status: item.status,
        hold_expires_at: item.hold_expires_at || null,
        remaining_seconds: Number(item.remaining_seconds || 0),
      };
    }
  }
  return map;
}

const BookingController = {
  /**
   * GET /dat-ve/:id
   * Hiển thị giao diện Chọn ghế trực quan 1/2 tầng & Form thông tin hành khách (Guest Checkout / Customer).
   */
  async renderSeatBooking(req, res, next) {
    try {
      const tripId = parseInt(req.params.id, 10);
      if (!Number.isInteger(tripId) || tripId <= 0) {
        return renderNotFoundPage(
          res,
          'Không tìm thấy chuyến xe',
          'Mã chuyến xe không hợp lệ. Vui lòng quay lại trang Tìm chuyến để chọn lại.'
        );
      }

      const tripData = await BookingModel.getTripForBooking(tripId);
      if (!tripData || !tripData.trip) {
        return renderNotFoundPage(
          res,
          'Không tìm thấy chuyến xe',
          `Chuyến xe #${tripId} không tồn tại hoặc đã bị gỡ khỏi hệ thống.`
        );
      }

      const { trip, layout, pickups, dropoffs, occupiedSeats } = tripData;
      const layoutWithFloors = {
        ...layout,
        floors: buildFloorsArray(layout),
      };
      const occupiedMap = occupiedListToMap(occupiedSeats);

      return res.render('customer/trip-detail-booking', {
        title: `Chọn ghế & Đặt vé – ${trip.route_name}`,
        trip,
        tripId: trip.id,
        layout: layoutWithFloors,
        pickups: pickups || [],
        dropoffs: dropoffs || [],
        occupiedSeats: occupiedMap,
        maxSeats: BookingModel.MAX_SEATS_PER_BOOKING,
        holdMinutes: BookingModel.HOLD_MINUTES,
        helpers: viewHelpers,
      });
    } catch (err) {
      return next(err);
    }
  },

  /**
   * GET /api/trips/:id/seats
   * API JSON phục vụ AJAX Polling (cập nhật trạng thái ghế trống / đang giữ / đã bán liên tục không cần F5).
   */
  async apiGetTripSeats(req, res, next) {
    try {
      const tripId = parseInt(req.params.id, 10);
      if (!Number.isInteger(tripId) || tripId <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Mã chuyến xe không hợp lệ.',
        });
      }

      const tripData = await BookingModel.getTripForBooking(tripId);
      if (!tripData || !tripData.trip) {
        return res.status(404).json({
          success: false,
          message: 'Không tìm thấy chuyến xe yêu cầu.',
        });
      }

      const { trip, occupiedSeats } = tripData;
      const occupiedMap = occupiedListToMap(occupiedSeats);

      return res.json({
        success: true,
        tripId: trip.id,
        status: trip.status,
        isBookable: Boolean(trip.is_bookable),
        ticketPrice: Number(trip.ticket_price || 0),
        totalSeats: trip.total_seats,
        availableSeats: trip.available_seats,
        occupiedSeats: occupiedMap,
        occupiedList: Array.isArray(occupiedSeats) ? occupiedSeats : [],
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      return next(err);
    }
  },

  /**
   * POST /api/bookings/hold
   * API JSON giữ ghế 10 phút trong Transaction SQL chống đặt trùng (Double-Booking).
   * Hỗ trợ đầy đủ cả Khách đã đăng nhập (`req.session.user.id`) và Khách vãng lai (`userId = null`).
   */
  async apiHoldSeats(req, res) {
    try {
      const body = req.body || {};
      const tripId = parseInt(body.tripId, 10);

      let rawSeats = body.seats;
      if (typeof rawSeats === 'string') {
        rawSeats = rawSeats
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
      const seats = Array.isArray(rawSeats)
        ? [...new Set(rawSeats.map((s) => cleanString(s).toUpperCase()).filter(Boolean))]
        : [];

      const passengerName = cleanString(body.passengerName);
      const passengerPhone = cleanString(body.passengerPhone);
      const passengerEmail = cleanString(body.passengerEmail).toLowerCase();
      const pickupStopId = body.pickupStopId ? parseInt(body.pickupStopId, 10) : null;
      const dropoffStopId = body.dropoffStopId ? parseInt(body.dropoffStopId, 10) : null;

      if (!Number.isInteger(tripId) || tripId <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Mã chuyến xe không hợp lệ.',
        });
      }

      if (seats.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Vui lòng chọn ít nhất 1 ghế trống trên sơ đồ trước khi tiếp tục.',
        });
      }

      if (seats.length > BookingModel.MAX_SEATS_PER_BOOKING) {
        return res.status(400).json({
          success: false,
          message: `Mỗi đơn đặt chỗ chỉ được chọn tối đa ${BookingModel.MAX_SEATS_PER_BOOKING} ghế.`,
        });
      }

      if (passengerName.length < 2 || passengerName.length > 100) {
        return res.status(400).json({
          success: false,
          message: 'Họ và tên hành khách phải từ 2 đến 100 ký tự.',
        });
      }

      if (!isValidVietnamPhone(passengerPhone)) {
        return res.status(400).json({
          success: false,
          message: 'Số điện thoại không hợp lệ (vui lòng nhập đủ 10 chữ số bắt đầu bằng số 0).',
        });
      }

      if (!isValidEmail(passengerEmail)) {
        return res.status(400).json({
          success: false,
          message: 'Địa chỉ email không hợp lệ (dùng để nhận Vé điện tử kèm mã QR).',
        });
      }

      const userId =
        req.session && req.session.user && req.session.user.id ? req.session.user.id : null;

      const result = await BookingModel.createSeatHoldTransaction({
        tripId,
        seatCodes: seats,
        passengerName,
        passengerPhone,
        passengerEmail,
        pickupStopId: Number.isInteger(pickupStopId) && pickupStopId > 0 ? pickupStopId : null,
        dropoffStopId: Number.isInteger(dropoffStopId) && dropoffStopId > 0 ? dropoffStopId : null,
        userId,
      });

      const bookingCode = result.booking.booking_code;

      return res.status(201).json({
        success: true,
        message: `Đã giữ ${result.booking.seat_count} ghế (${seats.join(', ')}) trong ${BookingModel.HOLD_MINUTES} phút! Đang chuyển sang cổng thanh toán...`,
        bookingCode,
        status: result.booking.status,
        holdExpiresAt: result.booking.hold_expires_at,
        remainingSeconds: result.remainingSeconds,
        seatCount: result.booking.seat_count,
        totalAmount: Number(result.booking.total_amount || 0),
        redirectUrl: `/thanh-toan/${encodeURIComponent(bookingCode)}`,
      });
    } catch (err) {
      const status =
        err && Number.isInteger(err.statusCode || err.status)
          ? err.statusCode || err.status
          : 500;
      if (status >= 500) {
        console.error('[BookingController.apiHoldSeats] Lỗi hệ thống:', err);
      }
      return res.status(status).json({
        success: false,
        message:
          status >= 500
            ? 'Không thể thực hiện giữ ghế lúc này. Vui lòng thử lại sau.'
            : err.message,
      });
    }
  },

  /**
   * GET /thanh-toan/:bookingCode
   * Hiển thị Cổng thanh toán giả lập kèm đồng hồ đếm ngược 10 phút, hoặc Vé điện tử QR khi đã thanh toán.
   */
  async renderPayment(req, res, next) {
    try {
      const bookingCode = cleanString(req.params.bookingCode).toUpperCase();
      if (!bookingCode) {
        return renderNotFoundPage(
          res,
          'Không tìm thấy đơn đặt chỗ',
          'Vui lòng kiểm tra lại mã đặt chỗ của bạn.'
        );
      }

      const booking = await BookingModel.getBookingDetails(bookingCode);
      if (!booking) {
        return renderNotFoundPage(
          res,
          'Không tìm thấy đơn đặt chỗ',
          `Đơn đặt chỗ "${bookingCode}" không tồn tại trong hệ thống.`
        );
      }

      let qrDataUrl = null;
      if (booking.status === 'paid' || booking.status === 'checked_in') {
        try {
          qrDataUrl = await mailer.generateQrDataUrl(booking.booking_code);
        } catch (qrErr) {
          console.warn('[BookingController.renderPayment] Không tạo được ảnh QR:', qrErr.message);
        }
      }

      let etherealPreviewUrl = null;
      let lastPaymentMethod = 'qr_bank';
      if (req.session) {
        if (req.session.etherealPreviewUrl) {
          etherealPreviewUrl = req.session.etherealPreviewUrl;
          delete req.session.etherealPreviewUrl;
        }
        if (req.session.lastPaymentMethod) {
          lastPaymentMethod = req.session.lastPaymentMethod;
          delete req.session.lastPaymentMethod;
        }
      }

      return res.render('customer/payment', {
        title:
          booking.status === 'paid' || booking.status === 'checked_in'
            ? `Thanh toán thành công – ${booking.booking_code}`
            : `Thanh toán giữ chỗ – ${booking.booking_code}`,
        booking,
        bookingCode: booking.booking_code,
        qrDataUrl,
        etherealPreviewUrl,
        lastPaymentMethod,
        justPaid: req.query.paid === '1',
        holdMinutes: BookingModel.HOLD_MINUTES,
        helpers: viewHelpers,
      });
    } catch (err) {
      return next(err);
    }
  },

  /**
   * POST /thanh-toan/:bookingCode/confirm
   * Giả lập Thanh toán thành công: cập nhật `pending` -> `paid` trong Transaction và gọi TV5 gửi Email Vé điện tử QR.
   */
  async confirmPayment(req, res) {
    const bookingCode = cleanString(req.params.bookingCode).toUpperCase();
    const rawMethod = cleanString(req.body && req.body.paymentMethod);
    const paymentMethod = PAYMENT_METHOD_LABELS[rawMethod] ? rawMethod : 'qr_bank';

    if (!bookingCode) {
      setFlash(req, 'error', 'Mã đặt chỗ không hợp lệ.');
      return res.redirect('/tra-cuu-ve');
    }

    try {
      const result = await BookingModel.confirmPayment(bookingCode);
      const booking = result.booking;

      if (req.session) {
        req.session.lastPaymentMethod = paymentMethod;
      }

      if (!result.alreadyPaid) {
        let emailNotice = '';
        try {
          const mailResult = await mailer.sendElectronicTicketEmail(bookingCode, {
            baseUrl: resolveBaseUrl(req),
          });
          if (mailResult && mailResult.previewUrl && req.session) {
            req.session.etherealPreviewUrl = mailResult.previewUrl;
          }
          emailNotice = ` Vé điện tử kèm mã QR đã được gửi tới email ${booking.passenger_email}.`;
        } catch (mailErr) {
          console.warn(
            `[BookingController.confirmPayment] Thanh toán đã xong nhưng gửi email QR cho ${bookingCode} lỗi:`,
            mailErr.message
          );
          emailNotice = ' Bạn có thể lưu trực tiếp mã QR bên dưới hoặc tra cứu vé bất kỳ lúc nào.';
        }

        setFlash(
          req,
          'success',
          `Thanh toán thành công đơn ${bookingCode} qua ${viewHelpers.paymentMethodLabel(paymentMethod)}!${emailNotice}`
        );
      } else {
        setFlash(req, 'success', `Đơn đặt chỗ ${bookingCode} đã được thanh toán hoàn tất.`);
      }

      return res.redirect(`/thanh-toan/${encodeURIComponent(bookingCode)}?paid=1`);
    } catch (err) {
      setFlash(
        req,
        'error',
        err && err.message ? err.message : 'Không thể xác nhận thanh toán. Vui lòng thử lại.'
      );
      return res.redirect(`/thanh-toan/${encodeURIComponent(bookingCode)}`);
    }
  },

  /**
   * POST /thanh-toan/:bookingCode/cancel
   * Hủy đơn đang giữ ghế (`pending` -> `cancelled`) từ trang thanh toán và nhả ghế ngay lập tức.
   */
  async cancelHold(req, res) {
    const bookingCode = cleanString(req.params.bookingCode).toUpperCase();
    if (!bookingCode) {
      setFlash(req, 'error', 'Mã đặt chỗ không hợp lệ.');
      return res.redirect('/tra-cuu-ve');
    }

    try {
      const cancelled = await BookingModel.cancelBooking(bookingCode);
      if (cancelled.previous_status === 'paid') {
        setFlash(
          req,
          'success',
          `Đã hủy vé ${bookingCode} thành công. Số tiền hoàn 100%: ${viewHelpers.fmtMoney(cancelled.refund_amount)}.`
        );
      } else {
        setFlash(
          req,
          'success',
          `Đã hủy giữ chỗ ${bookingCode}. Các ghế đã được giải phóng về trạng thái trống.`
        );
      }
      return res.redirect(`/thanh-toan/${encodeURIComponent(bookingCode)}`);
    } catch (err) {
      setFlash(
        req,
        'error',
        err && err.message ? err.message : 'Không thể hủy đơn đặt chỗ này.'
      );
      return res.redirect(`/thanh-toan/${encodeURIComponent(bookingCode)}`);
    }
  },

  /**
   * GET /tra-cuu-ve & POST /tra-cuu-ve
   * Trang tra cứu & hủy vé trực tuyến theo `booking_code` (hỗ trợ cả Khách vãng lai không cần đăng nhập).
   */
  async renderLookupTicket(req, res, next) {
    try {
      const source = req.method === 'POST' ? req.body || {} : req.query || {};
      const bookingCode = cleanString(source.bookingCode || source.code).toUpperCase();
      const phone = cleanString(source.phone);
      const searched = Boolean(bookingCode);

      let booking = null;
      let qrDataUrl = null;
      let lookupError = null;

      if (searched) {
        booking = await BookingModel.getBookingDetails(bookingCode, { phone });
        if (!booking) {
          lookupError = phone
            ? `Không tìm thấy đơn đặt chỗ "${bookingCode}" khớp với số điện thoại "${phone}". Vui lòng kiểm tra lại.`
            : `Không tìm thấy đơn đặt chỗ "${bookingCode}". Vui lòng kiểm tra lại mã đặt chỗ (ví dụ: BT1001).`;
        } else if (booking.status === 'paid' || booking.status === 'checked_in') {
          try {
            qrDataUrl = await mailer.generateQrDataUrl(booking.booking_code);
          } catch (qrErr) {
            console.warn('[BookingController.renderLookupTicket] Không tạo được QR:', qrErr.message);
          }
        }
      }

      return res.render('customer/lookup-ticket', {
        title: booking
          ? `Tra cứu vé ${booking.booking_code}`
          : 'Tra cứu & Hủy vé bằng mã đặt chỗ',
        booking,
        searched,
        lookupError,
        qrDataUrl,
        query: {
          bookingCode,
          phone,
        },
        helpers: viewHelpers,
      });
    } catch (err) {
      return next(err);
    }
  },

  /**
   * POST /tra-cuu-ve/cancel
   * Thực hiện hủy vé từ trang Tra cứu vé (áp dụng chính sách hủy >= 24h hoàn 100% cho vé `paid`, hủy ngay cho `pending`).
   */
  async cancelLookupTicket(req, res) {
    const bookingCode = cleanString(req.body && req.body.bookingCode).toUpperCase();
    const phone = cleanString(req.body && req.body.phone);

    if (!bookingCode) {
      setFlash(req, 'error', 'Vui lòng nhập mã đặt chỗ cần hủy.');
      return res.redirect('/tra-cuu-ve');
    }

    const redirectParams = new URLSearchParams({ bookingCode });
    if (phone) redirectParams.set('phone', phone);

    try {
      const cancelled = await BookingModel.cancelBooking(bookingCode, { phone });
      if (cancelled.previous_status === 'paid') {
        setFlash(
          req,
          'success',
          `Hủy vé ${bookingCode} thành công! Số tiền hoàn lại 100%: ${viewHelpers.fmtMoney(cancelled.refund_amount)} và các ghế đã được mở bán lại.`
        );
      } else {
        setFlash(
          req,
          'success',
          `Đã hủy giữ chỗ ${bookingCode} thành công và hoàn trả ghế về trạng thái trống.`
        );
      }
      return res.redirect(`/tra-cuu-ve?${redirectParams.toString()}`);
    } catch (err) {
      setFlash(
        req,
        'error',
        err && err.message ? err.message : 'Không thể hủy vé theo yêu cầu.'
      );
      return res.redirect(`/tra-cuu-ve?${redirectParams.toString()}`);
    }
  },
};

const router = express.Router();
router.get('/dat-ve/:id', BookingController.renderSeatBooking);
router.get('/api/trips/:id/seats', BookingController.apiGetTripSeats);
router.post('/api/bookings/hold', BookingController.apiHoldSeats);
router.get('/thanh-toan/:bookingCode', BookingController.renderPayment);
router.post('/thanh-toan/:bookingCode/confirm', BookingController.confirmPayment);
router.post('/thanh-toan/:bookingCode/cancel', BookingController.cancelHold);
router.get('/tra-cuu-ve', BookingController.renderLookupTicket);
router.post('/tra-cuu-ve', BookingController.renderLookupTicket);
router.post('/tra-cuu-ve/cancel', BookingController.cancelLookupTicket);

BookingController.router = router;
BookingController.viewHelpers = viewHelpers;

module.exports = BookingController;
