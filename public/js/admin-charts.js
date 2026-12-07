/**
 * @file public/js/admin-charts.js
 * @description [TV5 - Nhóm 5: Vé điện tử, vận hành, báo cáo và trợ lý ảo]
 * Khởi tạo 2 biểu đồ thống kê trực quan bằng Chart.js trên trang `/admin/dashboard`:
 * 1. Biểu đồ kết hợp (Bar + Line) Doanh thu & Số vé bán theo Thời gian (ngày/tháng).
 * 2. Biểu đồ kết hợp (Bar + Line) Doanh thu & Tỉ lệ lấp đầy (%) theo từng Tuyến xe.
 * Đồng thời hỗ trợ các nút chọn nhanh khoảng thời gian (7 ngày, 30 ngày, Tháng này).
 */

(function initAdminDashboardCharts() {
  'use strict';

  /**
   * Định dạng số tiền sang chuỗi VNĐ gọn (VD: `1.250.000 đ`).
   *
   * @param {number|string} value
   * @returns {string}
   */
  function formatCurrencyVND(value) {
    const num = Number(value || 0);
    return new Intl.NumberFormat('vi-VN').format(num) + ' đ';
  }

  /**
   * Rút gọn nhãn tiền tệ trên trục tung Y (VD: `1,2 tr`, `350k`).
   *
   * @param {number|string} value
   * @returns {string}
   */
  function formatCompactVND(value) {
    const num = Number(value || 0);
    if (num >= 1000000) {
      return (num / 1000000).toFixed(1).replace(/\.0$/, '') + ' tr';
    }
    if (num >= 1000) {
      return Math.round(num / 1000) + 'k';
    }
    return String(num);
  }

  /**
   * Đổi chuỗi `YYYY-MM-DD` sang `DD/MM` (hoặc `YYYY-MM` sang `Thg MM/YYYY`) cho gọn trục hoành.
   *
   * @param {string} label
   * @returns {string}
   */
  function formatPeriodLabel(label) {
    const str = String(label || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const parts = str.split('-');
      return parts[2] + '/' + parts[1];
    }
    if (/^\d{4}-\d{2}$/.test(str)) {
      const parts = str.split('-');
      return 'T' + parts[1] + '/' + parts[0];
    }
    return str;
  }

  /**
   * Rút gọn tên tuyến dài trên trục X của biểu đồ tuyến.
   *
   * @param {string} name
   * @returns {string}
   */
  function shortenRouteName(name) {
    const str = String(name || '')
      .replace(/TP\.\s*Hồ Chí Minh/gi, 'TP.HCM')
      .replace(/Bà Rịa\s*-\s*Vũng Tàu/gi, 'Vũng Tàu')
      .replace(/Thừa Thiên Huế/gi, 'Huế');
    return str.length > 24 ? str.slice(0, 22) + '…' : str;
  }

  /**
   * Hiển thị thông báo trạng thái trống ngay tại vị trí `<canvas>` khi không có dữ liệu.
   *
   * @param {HTMLCanvasElement|null} canvas
   * @param {string} message
   */
  function renderEmptyChartState(canvas, message) {
    if (!canvas || !canvas.parentElement) return;
    canvas.style.display = 'none';
    const emptyDiv = document.createElement('div');
    emptyDiv.className =
      'd-flex flex-column align-items-center justify-content-center h-100 text-secondary small text-center p-4';
    emptyDiv.innerHTML =
      '<i class="bi bi-bar-chart fs-2 mb-2 opacity-50"></i><div>' + message + '</div>';
    canvas.parentElement.appendChild(emptyDiv);
  }

  /**
   * Gắn sự kiện cho các nút lọc nhanh khoảng ngày (7 ngày qua, 30 ngày qua, Tháng này).
   */
  function bindQuickDateRangeButtons() {
    const buttons = document.querySelectorAll('.quick-range-btn');
    const startInput = document.getElementById('startDateInput');
    const endInput = document.getElementById('endDateInput');
    const form = document.getElementById('dashboardFilterForm');

    if (!buttons.length || !startInput || !endInput || !form) return;

    function toIsoDate(d) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return yyyy + '-' + mm + '-' + dd;
    }

    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const mode = btn.getAttribute('data-days');
        const now = new Date();
        // Mở rộng +3 ngày tương lai để bao gồm cả các chuyến sắp chạy trong dữ liệu mẫu
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3);
        let start;

        if (mode === 'month') {
          start = new Date(now.getFullYear(), now.getMonth(), 1);
        } else {
          const days = parseInt(mode, 10) || 7;
          start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
        }

        startInput.value = toIsoDate(start);
        endInput.value = toIsoDate(end);
        form.submit();
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindQuickDateRangeButtons();

    const dataScript = document.getElementById('dashboard-chart-data');
    if (!dataScript || typeof window.Chart === 'undefined') return;

    let payload = { revenueByTime: [], revenueByRoute: [] };
    try {
      payload = JSON.parse(dataScript.textContent || '{}');
    } catch (err) {
      console.error('[admin-charts] Lỗi đọc JSON dữ liệu biểu đồ:', err);
      return;
    }

    const timeRows = Array.isArray(payload.revenueByTime) ? payload.revenueByTime : [];
    const routeRows = Array.isArray(payload.revenueByRoute) ? payload.revenueByRoute : [];

    // ========================================================================
    // BIỂU ĐỒ 1: DOANH THU & SỐ VÉ BÁN THEO THỜI GIAN
    // ========================================================================
    const timeCanvas = document.getElementById('timeRevenueChart');
    if (timeCanvas) {
      if (timeRows.length === 0) {
        renderEmptyChartState(
          timeCanvas,
          'Không có dữ liệu chuyến xe trong khoảng thời gian đã chọn.'
        );
      } else {
        const labels = timeRows.map(function (r) {
          return formatPeriodLabel(r.period_label);
        });
        const revenues = timeRows.map(function (r) {
          return Number(r.revenue || 0);
        });
        const tickets = timeRows.map(function (r) {
          return Number(r.tickets_sold || 0);
        });

        new window.Chart(timeCanvas, {
          type: 'bar',
          data: {
            labels: labels,
            datasets: [
              {
                type: 'bar',
                label: 'Doanh thu (VNĐ)',
                data: revenues,
                backgroundColor: 'rgba(234, 88, 12, 0.82)',
                borderColor: '#EA580C',
                borderWidth: 1,
                borderRadius: 6,
                yAxisID: 'yRevenue',
                order: 2,
              },
              {
                type: 'line',
                label: 'Số vé đã bán (vé)',
                data: tickets,
                borderColor: '#2563EB',
                backgroundColor: '#2563EB',
                borderWidth: 2.5,
                pointRadius: 4,
                pointHoverRadius: 6,
                tension: 0.3,
                yAxisID: 'yTickets',
                order: 1,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
              legend: { position: 'top' },
              tooltip: {
                callbacks: {
                  afterBody: function (items) {
                    const idx = items && items[0] ? items[0].dataIndex : -1;
                    const row = timeRows[idx];
                    if (!row) return '';
                    return (
                      'Tỉ lệ lấp đầy: ' +
                      row.occupancy_rate +
                      '% (' +
                      row.tickets_sold +
                      '/' +
                      row.total_capacity +
                      ' ghế • ' +
                      row.trip_count +
                      ' chuyến)'
                    );
                  },
                  label: function (ctx) {
                    if (ctx.dataset.yAxisID === 'yRevenue') {
                      return ' Doanh thu: ' + formatCurrencyVND(ctx.parsed.y);
                    }
                    return ' Số vé bán: ' + ctx.parsed.y + ' vé';
                  },
                },
              },
            },
            scales: {
              yRevenue: {
                type: 'linear',
                position: 'left',
                beginAtZero: true,
                ticks: {
                  callback: function (val) {
                    return formatCompactVND(val);
                  },
                },
                grid: { color: 'rgba(148, 163, 184, 0.2)' },
              },
              yTickets: {
                type: 'linear',
                position: 'right',
                beginAtZero: true,
                ticks: { precision: 0 },
                grid: { drawOnChartArea: false },
              },
            },
          },
        });
      }
    }

    // ========================================================================
    // BIỂU ĐỒ 2: DOANH THU & TỈ LỆ LẤP ĐẦY (%) THEO TỪNG TUYẾN XE
    // ========================================================================
    const routeCanvas = document.getElementById('routeOccupancyChart');
    if (routeCanvas) {
      // Lấy tối đa 10 tuyến có phát sinh chuyến hoặc doanh thu cao nhất để biểu đồ thoáng đẹp
      const topRoutes = routeRows.slice(0, 10);

      if (topRoutes.length === 0) {
        renderEmptyChartState(
          routeCanvas,
          'Chưa có dữ liệu thống kê theo tuyến trong khoảng ngày đã chọn.'
        );
      } else {
        const routeLabels = topRoutes.map(function (r) {
          return shortenRouteName(r.route_name);
        });
        const routeRevenues = topRoutes.map(function (r) {
          return Number(r.revenue || 0);
        });
        const routeOccupancies = topRoutes.map(function (r) {
          return Number(r.occupancy_rate || 0);
        });

        new window.Chart(routeCanvas, {
          type: 'bar',
          data: {
            labels: routeLabels,
            datasets: [
              {
                type: 'bar',
                label: 'Doanh thu tuyến (VNĐ)',
                data: routeRevenues,
                backgroundColor: 'rgba(15, 23, 42, 0.82)',
                borderColor: '#0F172A',
                borderWidth: 1,
                borderRadius: 6,
                yAxisID: 'yRouteRevenue',
                order: 2,
              },
              {
                type: 'line',
                label: 'Tỉ lệ lấp đầy (%)',
                data: routeOccupancies,
                borderColor: '#16A34A',
                backgroundColor: '#16A34A',
                borderWidth: 2.5,
                pointRadius: 4,
                pointHoverRadius: 6,
                tension: 0.25,
                yAxisID: 'yOccupancy',
                order: 1,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
              legend: { position: 'top' },
              tooltip: {
                callbacks: {
                  title: function (items) {
                    const idx = items && items[0] ? items[0].dataIndex : -1;
                    return topRoutes[idx] ? topRoutes[idx].route_name : '';
                  },
                  label: function (ctx) {
                    if (ctx.dataset.yAxisID === 'yRouteRevenue') {
                      return ' Doanh thu: ' + formatCurrencyVND(ctx.parsed.y);
                    }
                    return ' Tỉ lệ lấp đầy: ' + ctx.parsed.y + '%';
                  },
                  afterBody: function (items) {
                    const idx = items && items[0] ? items[0].dataIndex : -1;
                    const row = topRoutes[idx];
                    if (!row) return '';
                    return (
                      'Đã bán: ' +
                      row.tickets_sold +
                      '/' +
                      row.total_capacity +
                      ' ghế (' +
                      row.trip_count +
                      ' chuyến)'
                    );
                  },
                },
              },
            },
            scales: {
              yRouteRevenue: {
                type: 'linear',
                position: 'left',
                beginAtZero: true,
                ticks: {
                  callback: function (val) {
                    return formatCompactVND(val);
                  },
                },
                grid: { color: 'rgba(148, 163, 184, 0.2)' },
              },
              yOccupancy: {
                type: 'linear',
                position: 'right',
                min: 0,
                max: 100,
                ticks: {
                  callback: function (val) {
                    return val + '%';
                  },
                },
                grid: { drawOnChartArea: false },
              },
            },
          },
        });
      }
    }
  });
})();
