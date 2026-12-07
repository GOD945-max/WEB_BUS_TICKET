/**
 * @file src/config/mailer.js
 * @description [TV5 - Nhóm 5: Vé điện tử, vận hành, báo cáo và trợ lý ảo]
 * Cấu hình dịch vụ gửi Email (Nodemailer) & Sinh mã QR Vé điện tử (`qrcode`):
 * - Tương thích ngược 100% với hàm `sendMail({ to, subject, html })` mà Nhóm 1 (`auth.controller.js`) đang gọi.
 * - Tự động kiểm tra biến môi trường SMTP: nếu chưa cấu hình SMTP thật (hoặc đang để giá trị mẫu),
 *   tự động khởi tạo tài khoản test **Ethereal Email** và in đường link xem trực tiếp Email ra Terminal
 *   để Giảng viên & các thành viên bấm xem ngay khi demo.
 * - Cung cấp bộ hàm sinh ảnh mã QR (`QRCode.toDataURL`), kết xuất HTML `src/views/emails/e-ticket.ejs`
 *   và gửi Email Vé điện tử QR ngay khi đơn chuyển sang trạng thái `paid`.
 */

const path = require('path');
const ejs = require('ejs');
const nodemailer = require('nodemailer');
const QRCode = require('qrcode');
require('dotenv').config();

const DEFAULT_FROM =
  process.env.SMTP_FROM || '"BusTicket - Hệ thống Vé Xe Liên Tỉnh" <no-reply@busticket.vn>';

/**
 * Kiểm tra xem người dùng đã cấu hình tài khoản SMTP thật trong `.env` hay chưa
 * (loại trừ các giá trị giữ chỗ mặc định trong `.env.example`).
 *
 * @returns {boolean}
 */
function hasRealSmtpCredentials() {
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  if (!user || !pass) return false;

  const placeholderUsers = ['your_email@example.com', 'example@gmail.com', 'user@example.com'];
  const placeholderPasses = ['your_app_password', 'your_password', 'password'];

  if (placeholderUsers.includes(user.toLowerCase())) return false;
  if (placeholderPasses.includes(pass.toLowerCase())) return false;
  return true;
}

/** Transporter mặc định giữ tương thích ngược nếu module khác truy cập trực tiếp */
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.ethereal.email',
  port: Number(process.env.SMTP_PORT) || 587,
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: {
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
});

/** Bộ nhớ đệm transporter thực tế (SMTP thật hoặc tài khoản Ethereal tự động) */
let cachedRuntimeTransporter = null;
let cachedTransportMode = null;

/**
 * Lấy Transporter sẵn sàng gửi mail:
 * 1. Nếu có cấu hình SMTP thật trong `.env` -> dùng SMTP thật.
 * 2. Nếu chưa cấu hình -> tự động tạo tài khoản test Ethereal Email (`nodemailer.createTestAccount()`).
 * 3. Nếu máy đang offline hoàn toàn không gọi được Ethereal -> fallback sang `jsonTransport` an toàn
 *    để luồng đặt vé / đăng ký không bao giờ bị lỗi sập tiến trình.
 *
 * @returns {Promise<{ client: import('nodemailer').Transporter, mode: 'smtp'|'ethereal'|'offline-json' }>}
 */
async function getActiveTransporter() {
  if (hasRealSmtpCredentials()) {
    return { client: transporter, mode: 'smtp' };
  }

  if (cachedRuntimeTransporter && cachedTransportMode) {
    return { client: cachedRuntimeTransporter, mode: cachedTransportMode };
  }

  try {
    const testAccount = await nodemailer.createTestAccount();
    cachedRuntimeTransporter = nodemailer.createTransport({
      host: testAccount.smtp.host,
      port: testAccount.smtp.port,
      secure: testAccount.smtp.secure,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });
    cachedTransportMode = 'ethereal';
    console.log(`[Mailer] Đã khởi tạo tự động tài khoản Ethereal Email test: ${testAccount.user}`);
    return { client: cachedRuntimeTransporter, mode: 'ethereal' };
  } catch (err) {
    console.warn(
      '[Mailer] Không kết nối được Ethereal Email (môi trường offline), chuyển sang chế độ giả lập JSON:',
      err.message
    );
    cachedRuntimeTransporter = nodemailer.createTransport({ jsonTransport: true });
    cachedTransportMode = 'offline-json';
    return { client: cachedRuntimeTransporter, mode: 'offline-json' };
  }
}

/**
 * Gửi email chung (dùng cho cả xác thực tài khoản Nhóm 1 và vé điện tử QR Nhóm 5).
 * Nếu gửi qua Ethereal Email, tự động in link xem giao diện email trực tuyến ra Console.
 *
 * @param {object} mailOptions
 * @param {string} mailOptions.to - Địa chỉ email người nhận
 * @param {string} mailOptions.subject - Tiêu đề email
 * @param {string} mailOptions.html - Nội dung HTML
 * @param {string} [mailOptions.text] - Nội dung văn bản thuần (tùy chọn)
 * @param {Array<object>} [mailOptions.attachments] - Danh sách file / ảnh CID đính kèm (tùy chọn)
 * @returns {Promise<object>} Thông tin kết quả gửi kèm `previewUrl` (nếu dùng Ethereal)
 */
async function sendMail({ to, subject, html, text, attachments }) {
  const { client, mode } = await getActiveTransporter();

  const info = await client.sendMail({
    from: DEFAULT_FROM,
    to,
    subject,
    html,
    ...(text ? { text } : {}),
    ...(Array.isArray(attachments) && attachments.length > 0 ? { attachments } : {}),
  });

  const previewUrl = mode === 'ethereal' ? nodemailer.getTestMessageUrl(info) || null : null;

  if (previewUrl) {
    console.log('\n╔══════════════════════════════════════════════════════════════════════════════╗');
    console.log('║ [EMAIL PREVIEW] XEM EMAIL TRỰC TIẾP TRÊN TRÌNH DUYỆT (ETHEREAL MAIL)         ║');
    console.log('╠══════════════════════════════════════════════════════════════════════════════╣');
    console.log(`║ Người nhận : ${String(to || '').padEnd(63, ' ')} ║`);
    console.log(`║ Tiêu đề    : ${String(subject || '').slice(0, 63).padEnd(63, ' ')} ║`);
    console.log(`║ Xem Email  : ${previewUrl}`);
    console.log('╚══════════════════════════════════════════════════════════════════════════════╝\n');
  }

  return {
    ...info,
    mode,
    previewUrl,
  };
}

/**
 * Sinh chuỗi ảnh mã QR định dạng Base64 Data URL (`data:image/png;base64,...`)
 * từ mã đặt chỗ hoặc mã vé điện tử bằng thư viện `qrcode`.
 *
 * @param {string} qrContent - Chuỗi nội dung cần mã hóa vào QR (VD: `BT2601` hoặc `TK-BT2601-A01`)
 * @param {object} [options] - Tùy chỉnh kích thước & viền QR
 * @returns {Promise<string>} Chuỗi Data URL PNG
 */
async function generateQrDataUrl(qrContent, options = {}) {
  const text = String(qrContent || '').trim() || 'BUSTICKET';
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    type: 'image/png',
    margin: 2,
    width: options.width || 220,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

/**
 * Tách phần dữ liệu nhị phân `Buffer` từ chuỗi `data:image/png;base64,...`
 * để đính kèm dạng `cid:` giúp Gmail, Outlook và Ethereal hiển thị ảnh QR 100%.
 *
 * @param {string} dataUrl
 * @returns {Buffer|null}
 */
function dataUrlToBuffer(dataUrl) {
  const str = String(dataUrl || '');
  const commaIdx = str.indexOf(',');
  if (!str.startsWith('data:image/') || commaIdx === -1) return null;
  return Buffer.from(str.slice(commaIdx + 1), 'base64');
}

/**
 * Chuẩn bị dữ liệu chi tiết vé điện tử (từ `bookingCode` hoặc object đơn đặt chỗ)
 * và sinh sẵn mã QR cho cả đơn lẫn từng vé ghế.
 *
 * @param {string|object} bookingOrCode - Chuỗi `bookingCode` hoặc object chi tiết từ `ReportModel`
 * @param {object} [options]
 * @param {string} [options.baseUrl] - Đường dẫn gốc website (VD: `http://localhost:3000`)
 * @param {boolean} [options.useCid=false] - Đặt `true` khi gửi qua Email để nhúng ảnh qua `cid:`
 * @returns {Promise<{ templateData: object, attachments: Array<object>, qrDataUrl: string, booking: object }>}
 */
async function buildElectronicTicketPayload(bookingOrCode, options = {}) {
  let booking = bookingOrCode;

  if (typeof bookingOrCode === 'string') {
    // Tải lười ReportModel để tránh vòng lặp phụ thuộc nếu có
    // eslint-disable-next-line global-require
    const ReportModel = require('../models/report.model');
    booking = await ReportModel.getElectronicTicketDetails(bookingOrCode);
  }

  if (!booking || !booking.booking_code) {
    throw new Error('Không tìm thấy thông tin đơn đặt chỗ để tạo vé điện tử.');
  }

  const bookingCode = String(booking.booking_code).trim().toUpperCase();
  const baseUrl = String(options.baseUrl || process.env.APP_URL || 'http://localhost:3000').replace(
    /\/+$/,
    ''
  );
  const lookupUrl = `${baseUrl}/tra-cuu-ve?bookingCode=${encodeURIComponent(bookingCode)}`;

  // Sinh ảnh QR chính cho mã đặt chỗ (booking_code)
  const mainQrDataUrl = await generateQrDataUrl(bookingCode, { width: 220 });
  const attachments = [];

  const mainQrCid = 'eticket-main-qr@busticket.vn';
  if (options.useCid) {
    const mainBuf = dataUrlToBuffer(mainQrDataUrl);
    if (mainBuf) {
      attachments.push({
        filename: `QR-${bookingCode}.png`,
        content: mainBuf,
        contentType: 'image/png',
        cid: mainQrCid,
      });
    }
  }

  // Sinh ảnh QR riêng cho từng vé ghế (ticket_code)
  const rawTickets = Array.isArray(booking.tickets) ? booking.tickets : [];
  const enrichedTickets = await Promise.all(
    rawTickets.map(async (tk, idx) => {
      const ticketCode = String(tk.ticket_code || `${bookingCode}-${tk.seat_code || idx + 1}`).trim();
      const seatQrDataUrl = await generateQrDataUrl(ticketCode, { width: 120 });
      const seatCid = `eticket-seat-${idx + 1}@busticket.vn`;

      if (options.useCid) {
        const seatBuf = dataUrlToBuffer(seatQrDataUrl);
        if (seatBuf) {
          attachments.push({
            filename: `QR-${ticketCode}.png`,
            content: seatBuf,
            contentType: 'image/png',
            cid: seatCid,
          });
        }
      }

      return {
        ...tk,
        ticket_code: ticketCode,
        qrDataUrl: seatQrDataUrl,
        qrSrc: options.useCid ? `cid:${seatCid}` : seatQrDataUrl,
      };
    })
  );

  const templateData = {
    booking,
    bookingCode,
    passengerName: booking.passenger_name || 'Quý hành khách',
    passengerPhone: booking.passenger_phone || '',
    passengerEmail: booking.passenger_email || '',
    routeName:
      booking.route_name ||
      `${booking.origin_province || ''} - ${booking.destination_province || ''}`,
    originProvince: booking.origin_province || '',
    destinationProvince: booking.destination_province || '',
    departureTime: booking.departure_time,
    arrivalTime: booking.arrival_time,
    busType: booking.bus_type || 'Xe giường nằm tiêu chuẩn',
    licensePlate: booking.license_plate || 'Đang điều phối',
    pickupStationName: booking.pickup_station_name || booking.origin_province || 'Tại bến xuất phát',
    pickupStationAddress: booking.pickup_station_address || '',
    pickupTime: booking.pickup_time || booking.departure_time,
    dropoffStationName:
      booking.dropoff_station_name || booking.destination_province || 'Bến cuối hành trình',
    dropoffStationAddress: booking.dropoff_station_address || '',
    dropoffTime: booking.dropoff_time || booking.arrival_time,
    seatCodes:
      booking.seat_codes ||
      enrichedTickets.map((t) => t.seat_code).filter(Boolean).join(', '),
    seatCount: booking.seat_count || enrichedTickets.length || 1,
    totalAmount: Number(booking.total_amount || 0),
    refundAmount: Number(booking.refund_amount || 0),
    bookingStatus: booking.booking_status || booking.status || 'paid',
    tickets: enrichedTickets,
    qrDataUrl: mainQrDataUrl,
    mainQrSrc: options.useCid ? `cid:${mainQrCid}` : mainQrDataUrl,
    lookupUrl,
    supportEmail: 'hotro@busticket.vn',
    supportHotline: '1900 6067',
    year: new Date().getFullYear(),
  };

  return {
    templateData,
    attachments,
    qrDataUrl: mainQrDataUrl,
    booking,
  };
}

/**
 * Kết xuất giao diện HTML Vé điện tử từ mẫu `src/views/emails/e-ticket.ejs`
 * (dùng để xem trước trực tiếp trên trình duyệt hoặc nhúng vào nội dung Email).
 *
 * @param {string|object} bookingOrCode - Mã đặt chỗ `bookingCode` hoặc object đơn đặt chỗ
 * @param {object} [options]
 * @returns {Promise<{ html: string, qrDataUrl: string, booking: object }>}
 */
async function renderElectronicTicketHtml(bookingOrCode, options = {}) {
  const { templateData, qrDataUrl, booking } = await buildElectronicTicketPayload(bookingOrCode, {
    ...options,
    useCid: false,
  });
  const templatePath = path.join(__dirname, '..', 'views', 'emails', 'e-ticket.ejs');
  const html = await ejs.renderFile(templatePath, templateData);
  return { html, qrDataUrl, booking };
}

/**
 * Sinh mã QR và gửi Email Vé điện tử hoàn chỉnh tới hành khách ngay sau khi đơn chuyển sang `paid`.
 * Hỗ trợ gọi linh hoạt từ `booking.controller.js` của TV4 chỉ với 1 dòng:
 * `await mailer.sendElectronicTicketEmail(bookingCode)`
 *
 * @param {string|object} bookingOrCode - Mã đặt chỗ (VD: `'BT2601'`) hoặc object chi tiết đơn
 * @param {object} [options]
 * @param {string} [options.to] - Ghi đè email người nhận (mặc định lấy `booking.passenger_email`)
 * @param {string} [options.baseUrl] - Đường dẫn gốc website để tạo nút Tra cứu vé
 * @returns {Promise<object>} Kết quả gửi mail kèm `previewUrl`, `bookingCode`, `qrDataUrl`
 */
async function sendElectronicTicketEmail(bookingOrCode, options = {}) {
  const { templateData, attachments, qrDataUrl, booking } = await buildElectronicTicketPayload(
    bookingOrCode,
    {
      ...options,
      useCid: true,
    }
  );

  const recipient = String(options.to || templateData.passengerEmail || '').trim();
  if (!recipient) {
    throw new Error(`Đơn ${templateData.bookingCode} không có địa chỉ email hành khách để gửi vé.`);
  }

  const templatePath = path.join(__dirname, '..', 'views', 'emails', 'e-ticket.ejs');
  const html = await ejs.renderFile(templatePath, templateData);

  const subject = `[BusTicket] Vé điện tử #${templateData.bookingCode} — Tuyến ${templateData.routeName}`;

  console.log('\n╔══════════════════════════════════════════════════════════════════════════════╗');
  console.log('║ [E-TICKET QR] ĐÃ PHÁT HÀNH VÉ ĐIỆN TỬ XE KHÁCH LIÊN TỈNH                     ║');
  console.log('╠══════════════════════════════════════════════════════════════════════════════╣');
  console.log(`║ Mã đặt chỗ  : ${String(templateData.bookingCode).padEnd(62, ' ')} ║`);
  console.log(`║ Hành khách  : ${String(templateData.passengerName).slice(0, 62).padEnd(62, ' ')} ║`);
  console.log(`║ Hành trình  : ${String(templateData.routeName).slice(0, 62).padEnd(62, ' ')} ║`);
  console.log(`║ Số ghế      : ${String(templateData.seatCodes).slice(0, 62).padEnd(62, ' ')} ║`);
  console.log(`║ Tra cứu vé  : ${templateData.lookupUrl}`);
  console.log('╚══════════════════════════════════════════════════════════════════════════════╝');

  const mailResult = await sendMail({
    to: recipient,
    subject,
    html,
    attachments,
  });

  return {
    success: true,
    bookingCode: templateData.bookingCode,
    to: recipient,
    subject,
    qrDataUrl,
    previewUrl: mailResult.previewUrl || null,
    mode: mailResult.mode,
    messageId: mailResult.messageId,
    booking,
  };
}

module.exports = {
  transporter,
  sendMail,
  generateQrDataUrl,
  renderElectronicTicketHtml,
  sendElectronicTicketEmail,
  // Bí danh tương thích để TV4 gọi tên nào cũng hoạt động trơn tru
  sendETicketEmail: sendElectronicTicketEmail,
  sendBookingTicketMail: sendElectronicTicketEmail,
};
