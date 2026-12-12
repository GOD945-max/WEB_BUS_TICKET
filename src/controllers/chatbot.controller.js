/**
 * @file src/controllers/chatbot.controller.js
 * @description [TV5 - Nhóm 5: Vé điện tử, vận hành, báo cáo và trợ lý ảo]
 * Bộ điều khiển API AJAX Trợ lý ảo (`POST /api/chatbot/ask`):
 * Phân tích ý định câu hỏi tiếng Việt (có dấu & không dấu) và truy vấn trực tiếp PostgreSQL
 * để giải đáp chính xác 3 nhóm nghiệp vụ bắt buộc:
 * 1. Tìm kiếm chuyến xe đang mở bán (`active`) theo điểm đi, điểm đến, ngày đi.
 * 2. Tra cứu trạng thái đơn đặt chỗ / vé điện tử theo `booking_code` hoặc `ticket_code`.
 * 3. Giải đáp Chính sách hoàn/hủy vé (>= 24h), Giữ ghế 10 phút, Vé QR & FAQ từ bảng `articles`.
 */

const ReportModel = require('../models/report.model');

/** Danh sách các địa danh / tỉnh thành phổ biến để nhận diện điểm đi - điểm đến trong câu chat */
const KNOWN_PLACES = [
  { patterns: ['tp.hcm', 'tphcm', 'tp hcm', 'ho chi minh', 'sai gon', 'saigon', 'mien dong', 'mien tay'], label: 'TP. Hồ Chí Minh' },
  { patterns: ['da lat', 'dalat', 'bao loc', 'lam dong'], label: 'Đà Lạt (Lâm Đồng)' },
  { patterns: ['nha trang', 'cam ranh', 'khanh hoa'], label: 'Nha Trang (Khánh Hòa)' },
  { patterns: ['can tho'], label: 'Cần Thơ' },
  { patterns: ['vung tau', 'ba ria'], label: 'Vũng Tàu' },
  { patterns: ['phan thiet', 'mui ne', 'binh thuan'], label: 'Phan Thiết (Bình Thuận)' },
  { patterns: ['da nang'], label: 'Đà Nẵng' },
  { patterns: ['ha noi', 'my dinh'], label: 'Hà Nội' },
  { patterns: ['sa pa', 'sapa', 'lao cai'], label: 'Sa Pa (Lào Cai)' },
  { patterns: ['hue', 'thua thien hue'], label: 'Huế' },
  { patterns: ['quy nhon', 'binh dinh'], label: 'Quy Nhơn (Bình Định)' },
  { patterns: ['ha long', 'bai chay', 'mong cai', 'quang ninh'], label: 'Quảng Ninh' },
  { patterns: ['hai phong', 'cat ba'], label: 'Hải Phòng' },
  { patterns: ['ninh binh'], label: 'Ninh Bình' },
  { patterns: ['quang binh', 'dong hoi', 'phong nha'], label: 'Quảng Bình' },
  { patterns: ['hoi an', 'quang nam'], label: 'Hội An (Quảng Nam)' },
  { patterns: ['nghe an', 'vinh'], label: 'Nghệ An' },
  { patterns: ['ha giang'], label: 'Hà Giang' },
  { patterns: ['kon tum'], label: 'Kon Tum' },
  { patterns: ['dien bien'], label: 'Điện Biên' },
];

const BOOKING_STATUS_VN = {
  pending: 'CHỜ THANH TOÁN (Đang giữ ghế 10 phút)',
  paid: 'ĐÃ THANH TOÁN (Hợp lệ lên xe)',
  checked_in: 'ĐÃ SOÁT VÉ LÊN XE (Checked-in)',
  cancelled: 'ĐÃ HỦY VÉ',
  expired: 'HẾT HẠN GIỮ GHẾ',
};

/**
 * Chuyển chuỗi tiếng Việt có dấu thành chữ thường không dấu để so khớp từ khóa ổn định.
 *
 * @param {string} str
 * @returns {string}
 */
function foldVietnamese(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtMoneyVN(val) {
  return `${new Intl.NumberFormat('vi-VN').format(Number(val || 0))} đ`;
}

function fmtDateTimeVN(val) {
  if (!val) return 'Đang cập nhật';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function toIsoDateLocal(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Trích xuất Mã đặt chỗ (VD: `BTXXXXXX`, `FUTA839201`) hoặc Mã vé lẻ (`TK-BTXXXXXX-A01`) từ câu chat.
 *
 * @param {string} rawMessage
 * @returns {string|null}
 */
function extractBookingOrTicketCode(rawMessage) {
  const text = String(rawMessage || '').trim();
  if (!text) return null;

  // 1. Ưu tiên mã vé lẻ định dạng TK-...
  const ticketMatch = text.match(/\b(TK-[A-Z0-9-]{4,20})\b/i);
  if (ticketMatch) {
    return ticketMatch[1].toUpperCase();
  }

  // 2. Mã đặt chỗ định dạng BT + chữ/số hỗn hợp (TV4: BT8K4M2P) hoặc tiền tố chữ + số (VD: FUTA839201)
  const btCodeMatch = text.match(/\b(BT[A-Z0-9]{4,12})\b/i);
  if (btCodeMatch) {
    return btCodeMatch[1].toUpperCase();
  }

  const codeMatch = text.match(/\b([A-Z]{2,6}\d{4,10})\b/i);
  if (codeMatch) {
    return codeMatch[1].toUpperCase();
  }

  return null;
}

function maskPhone(phone) {
  const clean = String(phone || '').trim();
  if (!clean || clean.length < 6) return '***';
  const maskLen = Math.max(clean.length - 6, 1);
  return `${clean.slice(0, 3)}${'*'.repeat(maskLen)}${clean.slice(-3)}`;
}

function maskName(name) {
  const clean = String(name || '').trim();
  if (!clean) return '***';
  const parts = clean.split(/\s+/);
  if (parts.length <= 1) {
    return parts[0].length > 1 ? `${parts[0][0]}***` : '***';
  }
  return `${parts[0]} *** ${parts[parts.length - 1]}`;
}

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

/**
 * Trích xuất ngày đi (`YYYY-MM-DD`) nếu khách nhắn "hôm nay", "ngày mai", "ngày mốt" hoặc `DD/MM/YYYY`.
 *
 * @param {string} foldedMessage
 * @param {string} rawMessage
 * @returns {string}
 */
function extractDateFromMessage(foldedMessage, rawMessage) {
  const now = new Date();
  if (foldedMessage.includes('hom nay') || foldedMessage.includes('ngay hom nay')) {
    return toIsoDateLocal(now);
  }
  if (foldedMessage.includes('ngay mai') || /\bmai\b/.test(foldedMessage)) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return toIsoDateLocal(tomorrow);
  }
  if (foldedMessage.includes('ngay mot') || foldedMessage.includes('ngay kia')) {
    const dayAfter = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
    return toIsoDateLocal(dayAfter);
  }

  const isoMatch = String(rawMessage || '').match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    return isValidCalendarDate(year, month, day) ? `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}` : '';
  }

  const vnDateMatch = String(rawMessage || '').match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?\b/);
  if (vnDateMatch) {
    const day = Number(vnDateMatch[1]);
    const month = Number(vnDateMatch[2]);
    const year = Number(vnDateMatch[3] || now.getFullYear());
    if (!isValidCalendarDate(year, month, day)) return '';
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  return '';
}

/**
 * Nhận diện cặp Điểm đi -> Điểm đến dựa theo thứ tự xuất hiện của các địa danh trong câu hỏi.
 *
 * @param {string} foldedMessage
 * @returns {{ originKeyword: string, destinationKeyword: string, matchedLabels: string[] }}
 */
function extractPlacesFromMessage(foldedMessage) {
  const hits = [];

  for (const place of KNOWN_PLACES) {
    let earliestIdx = Infinity;
    let matchedPattern = '';
    for (const pat of place.patterns) {
      const idx = foldedMessage.indexOf(pat);
      if (idx !== -1 && idx < earliestIdx) {
        earliestIdx = idx;
        matchedPattern = pat;
      }
    }
    if (earliestIdx !== Infinity) {
      hits.push({ index: earliestIdx, pattern: matchedPattern, label: place.label });
    }
  }

  hits.sort((a, b) => a.index - b.index);

  if (hits.length >= 2) {
    return {
      originKeyword: hits[0].pattern,
      destinationKeyword: hits[1].pattern,
      matchedLabels: [hits[0].label, hits[1].label],
    };
  }

  if (hits.length === 1) {
    // Kiểm tra xem người dùng nói "từ <A>" hay "đi/đến/tới <A>"
    const beforeText = foldedMessage.slice(0, hits[0].index).trim();
    if (/\btu$/.test(beforeText)) {
      return {
        originKeyword: hits[0].pattern,
        destinationKeyword: '',
        matchedLabels: [hits[0].label],
      };
    }
    return {
      originKeyword: '',
      destinationKeyword: hits[0].pattern,
      matchedLabels: [hits[0].label],
    };
  }

  return { originKeyword: '', destinationKeyword: '', matchedLabels: [] };
}

const ChatbotController = {
  /**
   * Xử lý câu hỏi AJAX từ khung chat khách hàng (`POST /api/chatbot/ask`).
   */
  async ask(req, res) {
    try {
      const rawMessage = String((req.body && req.body.message) || '').trim();

      if (!rawMessage) {
        return res.status(400).json({
          success: false,
          reply: 'Bạn vui lòng nhập nội dung câu hỏi để Trợ lý ảo hỗ trợ nhé!',
        });
      }

      if (rawMessage.length > 500) {
        return res.status(400).json({
          success: false,
          reply: 'Câu hỏi hơi dài, bạn vui lòng nhập ngắn gọn dưới 500 ký tự nhé.',
        });
      }

      const folded = foldVietnamese(rawMessage);

      // ======================================================================
      // NHÁNH 1: TRA CỨU VÉ / MÃ ĐẶT CHỖ (CÓ MÃ CỤ THỂ TRONG CÂU CHAT)
      // ======================================================================
      const detectedCode = extractBookingOrTicketCode(rawMessage);
      if (detectedCode) {
        const booking = await ReportModel.lookupBookingForChatbot(detectedCode);

        if (!booking) {
          return res.json({
            success: true,
            intent: 'booking_not_found',
            reply:
              `Không tìm thấy đơn đặt chỗ hoặc mã vé **${detectedCode}** trong hệ thống.\n` +
              `Bạn vui lòng kiểm tra lại chính xác mã (VD: **BTXXXXXX** hoặc **TK-BTXXXXXX-A01**) hoặc mở trang Tra cứu vé nhé!`,
            actions: [{ label: 'Mở trang Tra cứu vé', url: '/tra-cuu-ve' }],
            suggestions: ['Kiểm tra mã đặt chỗ', 'Tìm chuyến TP.HCM - Đà Lạt', 'Chính sách hủy vé'],
          });
        }

        const statusLabel = BOOKING_STATUS_VN[booking.booking_status] || booking.booking_status;
        const replyLines = [
          `Kết quả tra cứu đơn đặt chỗ **#${booking.booking_code}**:`,
          `• Trạng thái: **${statusLabel}**`,
          `• Hành khách: **${maskName(booking.passenger_name)}** (${maskPhone(booking.passenger_phone)})`,
          `• Tuyến xe: **${booking.route_name}**`,
          `• Giờ khởi hành: **${fmtDateTimeVN(booking.departure_time)}**`,
          `• Xe phục vụ: ${booking.bus_type || 'Tiêu chuẩn'} (${booking.license_plate || 'Đang điều phối'})`,
          `• Ghế đã đặt: **${booking.seat_codes || booking.seat_count + ' ghế'}**`,
          `• Tổng tiền: **${fmtMoneyVN(booking.total_amount)}**`,
        ];

        if (Number(booking.refund_amount) > 0) {
          replyLines.push(`• Tiền hoàn vé: **${fmtMoneyVN(booking.refund_amount)}**`);
        }

        return res.json({
          success: true,
          intent: 'booking_lookup',
          reply: replyLines.join('\n'),
          actions: [
            {
              label: `Quản lý / Hủy vé #${booking.booking_code}`,
              url: `/tra-cuu-ve?bookingCode=${encodeURIComponent(booking.booking_code)}`,
            },
          ],
          suggestions: ['Chính sách hủy vé', 'Tìm chuyến TP.HCM - Đà Lạt'],
        });
      }

      // Người dùng bấm nút "Kiểm tra mã đặt chỗ" nhưng chưa gõ mã kèm theo
      if (
        (folded.includes('tra cuu') || folded.includes('kiem tra ma') || folded.includes('kiem tra ve')) &&
        !folded.includes('chinh sach')
      ) {
        return res.json({
          success: true,
          intent: 'booking_prompt',
          reply:
            'Để tra cứu trạng thái vé nhanh ngay tại đây, bạn hãy nhắn **Mã đặt chỗ** (ví dụ: **BTXXXXXX**) hoặc **Mã vé điện tử** (ví dụ: **TK-BTXXXXXX-A01**) vào khung chat nhé!',
          actions: [{ label: 'Đến trang Tra cứu vé', url: '/tra-cuu-ve' }],
          suggestions: ['Tìm chuyến TP.HCM - Đà Lạt', 'Chính sách hủy vé', 'Giữ ghế được bao lâu?'],
        });
      }

      // ======================================================================
      // NHÁNH 2: HỎI CHÍNH SÁCH HOÀN/HỦY VÉ, GIỮ GHẾ 10 PHÚT, QR, FAQ
      // ======================================================================
      const isPolicyOrFaq =
        folded.includes('chinh sach') ||
        folded.includes('huy ve') ||
        folded.includes('hoan ve') ||
        folded.includes('hoan tien') ||
        folded.includes('doi ve') ||
        folded.includes('giu ghe') ||
        folded.includes('giu cho') ||
        folded.includes('10 phut') ||
        folded.includes('bao lau') ||
        folded.includes('ve dien tu') ||
        folded.includes('ma qr') ||
        folded.includes('thanh toan') ||
        folded.includes('khong can tai khoan') ||
        folded.includes('faq') ||
        folded.includes('quy dinh') ||
        folded.includes('hotline') ||
        folded.includes('lien he') ||
        folded.includes('tong dai');

      if (isPolicyOrFaq) {
        const articles = await ReportModel.getPolicyAndFaqArticles();
        const policyArticle = articles.find((a) => a.category === 'policy');
        const faqArticle = articles.find((a) => a.category === 'faq');

        // Trả lời chi tiết sát câu hỏi kết hợp trích dẫn bảng articles trong CSDL
        if (folded.includes('giu ghe') || folded.includes('giu cho') || folded.includes('10 phut') || folded.includes('bao lau')) {
          return res.json({
            success: true,
            intent: 'faq_hold_seat',
            reply:
              `**Quy định giữ ghế tạm thời & nhận Vé điện tử QR:**\n` +
              `• Khi bạn chọn ghế và bấm Tiếp tục, hệ thống khóa giữ ghế riêng cho bạn trong vòng **10 phút** (trạng thái *pending*).\n` +
              `• Nếu quá **10 phút** chưa xác nhận thanh toán, đơn tự động chuyển sang *hết hạn (expired)* và mở lại ghế cho hành khách khác.\n` +
              `• Ngay khi thanh toán thành công, hệ thống phát hành **Vé điện tử kèm mã QR** gửi thẳng qua Email để soát vé lên xe.` +
              (faqArticle ? `\n• Tham khảo thêm: *${faqArticle.title}*` : ''),
            actions: [
              { label: 'Xem Câu hỏi thường gặp (FAQ)', url: '/faq' },
              { label: 'Tìm chuyến đặt vé ngay', url: '/tim-chuyen' },
            ],
            suggestions: ['Chính sách hủy vé', 'Tìm chuyến TP.HCM - Đà Lạt', 'Kiểm tra mã đặt chỗ'],
          });
        }

        return res.json({
          success: true,
          intent: 'policy_cancel_refund',
          reply:
            `**Chính sách Hoàn / Hủy vé & Bảo vệ quyền lợi hành khách:**\n` +
            `• **Khách chủ động hủy vé:** Được phép hủy trực tuyến trước giờ xe khởi hành tối thiểu **24 giờ** (nhận hoàn tiền 100% giá trị đơn).\n` +
            `• **Còn dưới 24 giờ trước giờ chạy:** Không thể hủy trực tuyến, vui lòng liên hệ tổng đài **1900 6067** để được hỗ trợ tại quầy.\n` +
            `• **Nhà xe hủy chuyến:** Tự động **hoàn tiền 100%** cho mọi đơn đặt vé của chuyến đó.\n` +
            `• **Đặt vé nhanh (Guest Checkout):** Bạn có thể đặt vé và tra cứu/hủy vé bằng Mã đặt chỗ mà không bắt buộc tạo tài khoản.` +
            (policyArticle ? `\n• Nguồn quy định: *${policyArticle.title}*` : ''),
          actions: [
            { label: 'Xem chi tiết Chính sách', url: '/chinh-sach' },
            { label: 'Tra cứu / Hủy vé trực tuyến', url: '/tra-cuu-ve' },
          ],
          suggestions: ['Giữ ghế được bao lâu?', 'Tìm chuyến TP.HCM - Nha Trang', 'Kiểm tra mã đặt chỗ'],
        });
      }

      // ======================================================================
      // NHÁNH 3: TÌM KIẾM CHUYẾN XE TỪ CSDL POSTGRESQL
      // ======================================================================
      const { originKeyword, destinationKeyword, matchedLabels } = extractPlacesFromMessage(folded);
      const dateFilter = extractDateFromMessage(folded, rawMessage);
      const hasTripIntentKeyword =
        folded.includes('tim chuyen') ||
        folded.includes('chuyen xe') ||
        folded.includes('lich chay') ||
        folded.includes('gia ve') ||
        folded.includes('dat ve') ||
        folded.includes('con ghe') ||
        folded.includes('con cho') ||
        matchedLabels.length > 0;

      if (hasTripIntentKeyword) {
        const trips = await ReportModel.searchTripsForChatbot({
          originKeyword,
          destinationKeyword,
          date: dateFilter,
          limit: 4,
        });

        if (trips.length === 0) {
          const routeDesc =
            matchedLabels.length > 0 ? ` cho hành trình **${matchedLabels.join(' → ')}**` : '';
          const dateDesc = dateFilter ? ` vào ngày **${dateFilter}**` : '';
          return res.json({
            success: true,
            intent: 'trip_empty',
            reply:
              `Hiện chưa tìm thấy chuyến xe đang mở bán${routeDesc}${dateDesc}.\n` +
              `Bạn có thể thử tìm ngày khác hoặc bấm mở trang **Tìm chuyến** để xem toàn bộ lịch chạy liên tỉnh nhé!`,
            actions: [{ label: 'Mở trang Tìm kiếm chuyến xe', url: '/tim-chuyen' }],
            suggestions: [
              'Tìm chuyến TP.HCM - Đà Lạt',
              'Tìm chuyến TP.HCM - Nha Trang',
              'Tìm chuyến TP.HCM - Cần Thơ',
            ],
          });
        }

        const headerTitle =
          matchedLabels.length > 0
            ? `Tìm thấy **${trips.length} chuyến xe** phù hợp (${matchedLabels.join(' → ')}):`
            : `Dưới đây là **${trips.length} chuyến xe** sắp khởi hành đang mở bán:`;

        const lines = [headerTitle];
        const actions = [];

        trips.forEach((tr, idx) => {
          lines.push(
            `${idx + 1}. **${tr.route_name}** — Khởi hành: **${fmtDateTimeVN(tr.departure_time)}**\n` +
              `   • Loại xe: ${tr.bus_type || 'Giường nằm'} • Giá vé: **${fmtMoneyVN(tr.ticket_price)}** • Còn trống: **${tr.available_seats} ghế**`
          );
          actions.push({
            label: `Đặt ghế chuyến #${tr.id} (${fmtMoneyVN(tr.ticket_price)})`,
            url: `/dat-ve/${tr.id}`,
          });
        });

        return res.json({
          success: true,
          intent: 'trip_search',
          reply: lines.join('\n'),
          actions: actions.slice(0, 3),
          suggestions: ['Giữ ghế được bao lâu?', 'Chính sách hủy vé', 'Kiểm tra mã đặt chỗ'],
        });
      }

      // ======================================================================
      // NHÁNH 4: CHÀO HỎI & HƯỚNG DẪN MẶC ĐỊNH
      // ======================================================================
      return res.json({
        success: true,
        intent: 'greeting_help',
        reply:
          `Xin chào! Tôi là **Trợ lý ảo BusTicket** hỗ trợ trực tuyến 24/7.\n` +
          `Tôi có thể tra cứu trực tiếp dữ liệu hệ thống giúp bạn về 3 nội dung:\n` +
          `1. **Tìm chuyến & giá vé:** VD *"Tìm chuyến TP.HCM đi Đà Lạt"*.\n` +
          `2. **Tra cứu mã đặt chỗ / vé QR:** VD *"Tra cứu vé BTXXXXXX"*.\n` +
          `3. **Chính sách & FAQ:** Quy định giữ ghế 10 phút và hoàn/hủy vé trước 24 giờ.`,
        actions: [
          { label: 'Tìm chuyến xe', url: '/tim-chuyen' },
          { label: 'Tra cứu vé', url: '/tra-cuu-ve' },
        ],
        suggestions: [
          'Tìm chuyến TP.HCM - Đà Lạt',
          'Kiểm tra mã đặt chỗ',
          'Chính sách hủy vé',
          'Giữ ghế được bao lâu?',
        ],
      });
    } catch (err) {
      console.error('[ChatbotController.ask] Lỗi xử lý câu hỏi Trợ lý ảo:', err.message);
      return res.status(500).json({
        success: false,
        reply:
          'Hệ thống Trợ lý ảo đang bận kết nối cơ sở dữ liệu trong giây lát. Bạn vui lòng thử lại sau ít giây nhé!',
      });
    }
  },
  maskPhone,
  maskName,
  extractDateFromMessage,
  extractBookingOrTicketCode,
};

module.exports = ChatbotController;
