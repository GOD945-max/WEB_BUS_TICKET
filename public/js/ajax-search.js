// public/js/ajax-search.js  (TV3 - Nhóm 3)
// 1) Autocomplete điểm đi / điểm đến   2) Lọc & sắp xếp chuyến bằng fetch, không tải lại trang

(function () {
  function debounce(fn, ms) {
    var timer;
    return function () {
      var args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, ms);
    };
  }

  /* ---------- 1. Autocomplete ---------- */
  document.querySelectorAll('[data-suggest]').forEach(function (input) {
    var box = document.querySelector(input.dataset.suggest);
    if (!box) return;
    var requestId = 0; // bỏ qua phản hồi cũ đến muộn

    function clearBox() { box.innerHTML = ''; }

    var lookup = debounce(async function () {
      var keyword = input.value.trim();
      if (!keyword) { clearBox(); return; }
      var current = ++requestId;
      try {
        var res = await fetch('/api/provinces/suggest?keyword=' + encodeURIComponent(keyword));
        var json = await res.json();
        if (current !== requestId) return;
        clearBox();
        (json.data || []).forEach(function (label) {
          var item = document.createElement('button');
          item.type = 'button';
          item.className = 'list-group-item list-group-item-action';
          item.textContent = label; // textContent: không chèn HTML, tránh XSS
          item.addEventListener('mousedown', function (e) { // mousedown chạy trước blur
            e.preventDefault();
            input.value = label;
            clearBox();
          });
          box.appendChild(item);
        });
      } catch (e) {
        clearBox();
      }
    }, 250);

    input.addEventListener('input', lookup);
    input.addEventListener('blur', function () { setTimeout(clearBox, 150); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Escape') clearBox(); });
  });

  /* ---------- 2. Lọc / sắp xếp chuyến ---------- */
  var filterForm = document.getElementById('filter-form');
  var list = document.getElementById('trip-list');
  if (!filterForm || !list) return;

  var money = new Intl.NumberFormat('vi-VN');
  // API trả giờ VN dạng 'YYYY-MM-DDTHH:MM:SS' (không có múi giờ) -> trình duyệt hiểu là giờ địa phương, hiển thị đúng nguyên giờ đó
  var timeFmt = { hour: '2-digit', minute: '2-digit' };
  var dateFmt = { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function buildCard(t) {
    var dep = new Date(t.departure_time);
    var arr = new Date(t.arrival_time);

    var card = el('div', 'card shadow-sm');
    var body = el('div', 'card-body d-flex flex-wrap justify-content-between align-items-center gap-3');

    var left = el('div');
    left.appendChild(el('div', 'fw-bold', t.route_name));
    left.appendChild(el('div', 'fs-5',
      dep.toLocaleTimeString('vi-VN', timeFmt) + ' → ' + arr.toLocaleTimeString('vi-VN', timeFmt)));
    left.appendChild(el('div', 'small text-secondary',
      dep.toLocaleDateString('vi-VN', dateFmt) + ' · ' + t.bus_type + ' · Còn ' + t.available_seats + '/' + t.total_seats + ' ghế'));

    var right = el('div', 'text-end');
    right.appendChild(el('div', 'text-brand fw-bold fs-5', money.format(t.ticket_price) + 'đ'));
    var detail = el('a', 'btn btn-outline-secondary btn-sm mt-1 me-1', 'Chi tiết lộ trình');
    detail.href = '/chuyen-xe/' + encodeURIComponent(t.id);
    var book = el('a', 'btn btn-brand btn-sm mt-1', 'Chọn ghế / Đặt vé');
    book.href = '/dat-ve/' + encodeURIComponent(t.id);
    right.appendChild(detail);
    right.appendChild(book);

    body.appendChild(left);
    body.appendChild(right);
    card.appendChild(body);
    return card;
  }

  function renderTrips(trips) {
    list.innerHTML = '';
    var counter = document.getElementById('result-count');
    if (counter) counter.textContent = trips.length + ' chuyến phù hợp';
    if (trips.length === 0) {
      list.appendChild(el('div', 'alert alert-light border mb-0',
        'Không có chuyến phù hợp. Hãy thử đổi ngày hoặc bỏ bớt bộ lọc.'));
      return;
    }
    trips.forEach(function (t) { list.appendChild(buildCard(t)); });
  }

  var latest = 0;
  async function runFilter() {
    var params = new URLSearchParams(new FormData(filterForm));
    // bỏ tham số rỗng cho URL gọn
    Array.from(params.keys()).forEach(function (k) { if (params.get(k) === '') params.delete(k); });
    var qs = params.toString();
    var current = ++latest;

    list.classList.add('opacity-50');
    try {
      var res = await fetch('/api/trips/filter?' + qs);
      var json = await res.json();
      if (current !== latest) return;
      if (!json.success) throw new Error(json.message || 'Lỗi');
      renderTrips(json.trips || []);
      history.replaceState(null, '', '/tim-chuyen' + (qs ? '?' + qs : '')); // giữ URL chia sẻ được
    } catch (e) {
      list.innerHTML = '';
      list.appendChild(el('div', 'alert alert-danger mb-0', 'Không tải được danh sách chuyến. Vui lòng thử lại.'));
    } finally {
      if (current === latest) list.classList.remove('opacity-50');
    }
  }

  filterForm.addEventListener('change', runFilter);
  filterForm.addEventListener('input', debounce(function (e) {
    if (e.target && e.target.type === 'number') runFilter(); // ô giá: lọc sau khi ngừng gõ
  }, 400));
  filterForm.addEventListener('submit', function (e) { e.preventDefault(); runFilter(); });
})();
