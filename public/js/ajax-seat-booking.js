/**
 * @file public/js/ajax-seat-booking.js
 * @description [TV4 - Nhóm 4: Đặt vé, chọn ghế và thanh toán]
 * Script phía trình duyệt xử lý:
 *  1. Chọn ghế trực quan 1/2 tầng, tính tổng tiền VNĐ theo thời gian thực (tối đa 5 ghế).
 *  2. AJAX Polling `/api/trips/:id/seats` định kỳ 4 giây/lần cập nhật ghế trống / đang giữ / đã bán
 *     liên tục không cần F5; tự động bỏ chọn và cảnh báo nếu ghế đang chọn bị khách khác đặt trước.
 *  3. Gửi AJAX `POST /api/bookings/hold` giữ ghế 10 phút trong Transaction và chuyển sang `/thanh-toan/:code`.
 *  4. Đồng hồ đếm ngược 10 phút trên trang `/thanh-toan/:code` (tự khóa nút thanh toán khi về 00:00).
 *  5. Hỗ trợ xác nhận hủy vé và tự động in hoa mã đặt chỗ trên trang `/tra-cuu-ve`.
 */

(function () {
  'use strict';

  const POLL_INTERVAL_MS = 4000;

  function formatVnd(amount) {
    const num = Number(amount || 0);
    return `${num.toLocaleString('vi-VN')} đ`;
  }

  function formatMmSs(totalSeconds) {
    const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  /* ==========================================================================
   * 1. TRANG CHỌN GHẾ & ĐẶT VÉ (/dat-ve/:id)
   * ========================================================================== */
  function initSeatBookingPage() {
    const initScript = document.getElementById('booking-init-data');
    const seatMapContainer = document.getElementById('seatMapContainer');
    const bookingForm = document.getElementById('seatBookingForm');
    if (!initScript || !seatMapContainer || !bookingForm) return;

    let config;
    try {
      config = JSON.parse(initScript.textContent || '{}');
    } catch (_) {
      return;
    }

    const tripId = Number(config.tripId || 0);
    const ticketPrice = Number(config.ticketPrice || 0);
    const maxSeats = Number(config.maxSeats || 5);
    let isBookable = Boolean(config.isBookable);
    const selectedSeats = new Set();

    const selectedSeatsList = document.getElementById('selectedSeatsList');
    const selectedCountDisplay = document.getElementById('selectedCountDisplay');
    const totalPriceDisplay = document.getElementById('totalPriceDisplay');
    const btnClearSeats = document.getElementById('btnClearSeats');
    const btnRefreshSeats = document.getElementById('btnRefreshSeats');
    const btnSubmitHold = document.getElementById('btnSubmitHold');
    const availableSeatsBadge = document.getElementById('availableSeatsBadge');
    const syncNotice = document.getElementById('seatSyncNotice');
    const syncNoticeText = document.getElementById('seatSyncNoticeText');
    const formError = document.getElementById('bookingFormError');

    function showFormError(msg) {
      if (!formError) return;
      if (!msg) {
        formError.classList.add('d-none');
        formError.textContent = '';
        return;
      }
      formError.textContent = msg;
      formError.classList.remove('d-none');
    }

    function showSyncNotice(msg) {
      if (!syncNotice || !syncNoticeText) return;
      syncNoticeText.textContent = msg;
      syncNotice.classList.remove('d-none');
      syncNotice.classList.add('d-flex');
    }

    function hideSyncNotice() {
      if (!syncNotice) return;
      syncNotice.classList.add('d-none');
      syncNotice.classList.remove('d-flex');
    }

    function renderSelectedSummary() {
      const sorted = Array.from(selectedSeats).sort();
      if (selectedCountDisplay) {
        selectedCountDisplay.textContent = String(sorted.length);
      }
      if (totalPriceDisplay) {
        totalPriceDisplay.textContent = formatVnd(sorted.length * ticketPrice);
      }
      if (btnClearSeats) {
        btnClearSeats.classList.toggle('d-none', sorted.length === 0);
      }
      if (!selectedSeatsList) return;

      selectedSeatsList.innerHTML = '';
      if (sorted.length === 0) {
        const emptySpan = document.createElement('span');
        emptySpan.className = 'small text-secondary fst-italic';
        emptySpan.textContent = 'Chưa chọn ghế nào — nhấn vào ô màu trắng trên sơ đồ.';
        selectedSeatsList.appendChild(emptySpan);
        return;
      }

      sorted.forEach(function (code) {
        const chip = document.createElement('span');
        chip.className = 'seat-chip';
        chip.appendChild(document.createTextNode(code));

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.setAttribute('aria-label', `Bỏ chọn ghế ${code}`);
        removeBtn.innerHTML = '&times;';
        removeBtn.addEventListener('click', function () {
          deselectSeat(code);
        });

        chip.appendChild(removeBtn);
        selectedSeatsList.appendChild(chip);
      });
    }

    function applyButtonVisual(btn, state) {
      const code = btn.getAttribute('data-seat-code') || '';
      const icon = btn.querySelector('i');
      btn.classList.remove('seat-selected', 'seat-held', 'seat-sold');

      if (state === 'held') {
        btn.classList.add('seat-held');
        btn.setAttribute('data-seat-state', 'held');
        btn.disabled = true;
        btn.title = `Ghế ${code} – Đang có hành khách giữ chỗ (10 phút)`;
        if (icon) icon.className = 'bi bi-hourglass-split';
        return;
      }

      if (state === 'sold') {
        btn.classList.add('seat-sold');
        btn.setAttribute('data-seat-state', 'sold');
        btn.disabled = true;
        btn.title = `Ghế ${code} – Đã bán`;
        if (icon) icon.className = 'bi bi-lock-fill';
        return;
      }

      if (selectedSeats.has(code)) {
        btn.classList.add('seat-selected');
        btn.setAttribute('data-seat-state', 'selected');
        btn.disabled = !isBookable;
        btn.title = `Ghế ${code} – Đang chọn (nhấn để bỏ chọn)`;
        if (icon) icon.className = 'bi bi-check-circle-fill';
        return;
      }

      btn.setAttribute('data-seat-state', 'available');
      btn.disabled = !isBookable;
      btn.title = `Ghế ${code} – Trống (${formatVnd(ticketPrice)})`;
      if (icon) icon.className = 'bi bi-grid';
    }

    function deselectSeat(code) {
      selectedSeats.delete(code);
      const btn = seatMapContainer.querySelector(`[data-seat-code="${CSS.escape(code)}"]`);
      if (btn && btn.getAttribute('data-seat-state') === 'selected') {
        applyButtonVisual(btn, 'available');
      }
      renderSelectedSummary();
    }

    // Sự kiện click chọn / bỏ chọn ghế
    seatMapContainer.addEventListener('click', function (evt) {
      const btn = evt.target.closest('.seat-btn');
      if (!btn || btn.disabled || !isBookable) return;

      const code = btn.getAttribute('data-seat-code');
      const state = btn.getAttribute('data-seat-state');
      if (!code || state === 'held' || state === 'sold') return;

      showFormError('');
      hideSyncNotice();

      if (selectedSeats.has(code)) {
        selectedSeats.delete(code);
        applyButtonVisual(btn, 'available');
      } else {
        if (selectedSeats.size >= maxSeats) {
          showFormError(`Mỗi đơn đặt chỗ chỉ được chọn tối đa ${maxSeats} ghế.`);
          return;
        }
        selectedSeats.add(code);
        applyButtonVisual(btn, 'selected');
      }
      renderSelectedSummary();
    });

    if (btnClearSeats) {
      btnClearSeats.addEventListener('click', function () {
        Array.from(selectedSeats).forEach(deselectSeat);
        showFormError('');
      });
    }

    // Đồng bộ trạng thái ghế qua AJAX Polling liên tục (không cần F5)
    let isPolling = false;
    async function pollSeatStatus() {
      if (!tripId || isPolling || document.hidden) return;
      isPolling = true;
      try {
        const res = await fetch(`/api/trips/${encodeURIComponent(tripId)}/seats`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!data || !data.success) return;

        isBookable = Boolean(data.isBookable);
        if (availableSeatsBadge && typeof data.availableSeats !== 'undefined') {
          availableSeatsBadge.textContent = String(data.availableSeats);
        }
        if (btnSubmitHold && !isBookable) {
          btnSubmitHold.disabled = true;
        }

        const occupied = data.occupiedSeats || {};
        const stolenSeats = [];

        const seatButtons = seatMapContainer.querySelectorAll('.seat-btn[data-seat-code]');
        seatButtons.forEach(function (btn) {
          const code = btn.getAttribute('data-seat-code');
          const occ = occupied[code];
          if (occ) {
            const occState = occ.status === 'held' ? 'held' : 'sold';
            if (selectedSeats.has(code)) {
              selectedSeats.delete(code);
              stolenSeats.push(code);
            }
            applyButtonVisual(btn, occState);
          } else {
            applyButtonVisual(btn, selectedSeats.has(code) ? 'selected' : 'available');
          }
        });

        if (stolenSeats.length > 0) {
          renderSelectedSummary();
          showSyncNotice(
            `Ghế ${stolenSeats.join(', ')} vừa được hành khách khác giữ/mua trước và đã tự động bỏ chọn. Vui lòng chọn ghế trống khác.`
          );
        }
      } catch (_) {
        // Bỏ qua lỗi mạng thoáng qua, lần poll kế tiếp sẽ tự đồng bộ lại
      } finally {
        isPolling = false;
      }
    }

    if (btnRefreshSeats) {
      btnRefreshSeats.addEventListener('click', function () {
        btnRefreshSeats.classList.add('disabled');
        pollSeatStatus().finally(function () {
          setTimeout(function () {
            btnRefreshSeats.classList.remove('disabled');
          }, 300);
        });
      });
    }

    if (tripId > 0) {
      const pollTimer = setInterval(pollSeatStatus, POLL_INTERVAL_MS);
      window.addEventListener('beforeunload', function () {
        clearInterval(pollTimer);
      });
    }

    // Xử lý submit form Giữ ghế 10 phút qua AJAX POST /api/bookings/hold
    bookingForm.addEventListener('submit', async function (evt) {
      evt.preventDefault();
      showFormError('');

      if (!isBookable) {
        showFormError('Chuyến xe hiện không nhận đặt vé trực tuyến.');
        return;
      }

      const seats = Array.from(selectedSeats).sort();
      if (seats.length === 0) {
        showFormError('Vui lòng chọn ít nhất 1 ghế trống trên sơ đồ trước khi tiếp tục.');
        return;
      }

      const passengerName = (document.getElementById('passengerName')?.value || '').trim();
      const passengerPhone = (document.getElementById('passengerPhone')?.value || '').trim();
      const passengerEmail = (document.getElementById('passengerEmail')?.value || '').trim();
      const pickupStopId = document.getElementById('pickupStopId')?.value || null;
      const dropoffStopId = document.getElementById('dropoffStopId')?.value || null;

      if (passengerName.length < 2) {
        showFormError('Vui lòng nhập họ và tên hành khách (tối thiểu 2 ký tự).');
        return;
      }
      if (!/^0[0-9]{9}$/.test(passengerPhone)) {
        showFormError('Số điện thoại phải gồm đúng 10 chữ số và bắt đầu bằng số 0.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(passengerEmail)) {
        showFormError('Vui lòng nhập đúng định dạng Email để nhận Vé điện tử QR.');
        return;
      }

      const originalBtnHtml = btnSubmitHold ? btnSubmitHold.innerHTML : '';
      if (btnSubmitHold) {
        btnSubmitHold.disabled = true;
        btnSubmitHold.innerHTML =
          '<span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>Đang khóa ghế & tạo đơn...';
      }

      try {
        const res = await fetch('/api/bookings/hold', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            tripId,
            seats,
            passengerName,
            passengerPhone,
            passengerEmail,
            pickupStopId: pickupStopId ? Number(pickupStopId) : null,
            dropoffStopId: dropoffStopId ? Number(dropoffStopId) : null,
          }),
        });

        const data = await res.json().catch(function () {
          return { success: false, message: 'Phản hồi từ máy chủ không hợp lệ.' };
        });

        if (!res.ok || !data.success) {
          showFormError(data.message || 'Không thể giữ ghế. Vui lòng thử lại.');
          if (res.status === 409) {
            await pollSeatStatus();
          }
          if (btnSubmitHold) {
            btnSubmitHold.disabled = false;
            btnSubmitHold.innerHTML = originalBtnHtml;
          }
          return;
        }

        window.location.href = data.redirectUrl || `/thanh-toan/${encodeURIComponent(data.bookingCode)}`;
      } catch (_) {
        showFormError('Mất kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.');
        if (btnSubmitHold) {
          btnSubmitHold.disabled = false;
          btnSubmitHold.innerHTML = originalBtnHtml;
        }
      }
    });

    renderSelectedSummary();
  }

  /* ==========================================================================
   * 2. TRANG CỔNG THANH TOÁN GIẢ LẬP (/thanh-toan/:bookingCode)
   * ========================================================================== */
  function initPaymentPage() {
    // Highlight radio card phương thức thanh toán
    const methodRadios = document.querySelectorAll('#mockPaymentForm input[name="paymentMethod"]');
    methodRadios.forEach(function (radio) {
      radio.addEventListener('change', function () {
        document.querySelectorAll('.pay-method-card').forEach(function (card) {
          card.classList.remove('selected');
        });
        const parentCard = radio.closest('.pay-method-card');
        if (parentCard) parentCard.classList.add('selected');
      });
    });

    const cancelHoldForm = document.getElementById('cancelHoldForm');
    if (cancelHoldForm) {
      cancelHoldForm.addEventListener('submit', function (evt) {
        if (!window.confirm('Bạn có chắc muốn hủy giữ chỗ và nhả toàn bộ ghế đang giữ?')) {
          evt.preventDefault();
        }
      });
    }

    // Đồng hồ đếm ngược 10 phút chính xác theo mốc thời gian thực
    const countdownCard = document.getElementById('paymentCountdownCard');
    const countdownClock = document.getElementById('paymentCountdownClock');
    const countdownBar = document.getElementById('paymentCountdownBar');
    const expiredBanner = document.getElementById('paymentExpiredBanner');
    const btnConfirmPayment = document.getElementById('btnConfirmPayment');

    if (!countdownCard || !countdownClock) return;

    const initialRemaining = Math.max(
      0,
      parseInt(countdownCard.getAttribute('data-remaining-seconds') || '0', 10)
    );
    const totalSeconds = Math.max(
      1,
      parseInt(countdownCard.getAttribute('data-total-seconds') || '600', 10)
    );
    const deadlineMs = Date.now() + initialRemaining * 1000;

    function tick() {
      const remaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      countdownClock.textContent = formatMmSs(remaining);

      if (countdownBar) {
        const pct = Math.max(0, Math.min(100, Math.round((remaining / totalSeconds) * 100)));
        countdownBar.style.width = `${pct}%`;
        if (remaining <= 60) {
          countdownBar.style.backgroundColor = '#DC2626';
        }
      }

      if (remaining <= 60) {
        countdownCard.classList.add('countdown-urgent');
      }

      if (remaining <= 0) {
        clearInterval(timerId);
        if (expiredBanner) expiredBanner.classList.remove('d-none');
        if (btnConfirmPayment) {
          btnConfirmPayment.disabled = true;
          btnConfirmPayment.innerHTML = '<i class="bi bi-clock-history me-1"></i>Đã hết hạn giữ chỗ 10 phút';
        }
      }
    }

    const timerId = setInterval(tick, 1000);
    tick();
  }

  /* ==========================================================================
   * 3. TRANG TRA CỨU & HỦY VÉ (/tra-cuu-ve)
   * ========================================================================== */
  function initLookupPage() {
    const codeInput = document.getElementById('lookupBookingCode');
    if (codeInput) {
      codeInput.addEventListener('input', function () {
        this.value = this.value.toUpperCase().replace(/\s+/g, '');
      });
    }

    const cancelForm = document.getElementById('cancelLookupTicketForm');
    if (cancelForm) {
      cancelForm.addEventListener('submit', function (evt) {
        const code = cancelForm.getAttribute('data-booking-code') || '';
        const confirmed = window.confirm(
          `Xác nhận hủy đơn đặt chỗ ${code}? Ghế sẽ được nhả về sơ đồ ngay lập tức.`
        );
        if (!confirmed) evt.preventDefault();
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    initSeatBookingPage();
    initPaymentPage();
    initLookupPage();
  });
})();
