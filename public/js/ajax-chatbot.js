/**
 * @file public/js/ajax-chatbot.js
 * @description [TV5 - Nhóm 5: Vé điện tử, vận hành, báo cáo và trợ lý ảo]
 * Khung chat Trợ lý ảo nổi cố định góc dưới bên phải màn hình khách hàng:
 * - Tự động khởi tạo giao diện bong bóng chat & hộp thoại Responsive (không phụ thuộc framework CSS ngoài).
 * - Tích hợp sẵn các nút gợi ý nhanh ("Tìm chuyến TP.HCM - Đà Lạt", "Kiểm tra mã đặt chỗ", "Chính sách hủy vé").
 * - Giao tiếp bất đồng bộ bằng `fetch('/api/chatbot/ask')` (AJAX 100% không tải lại trang).
 * - Lưu lịch sử hội thoại tạm thời trong `sessionStorage` để giữ mạch chat khi khách chuyển trang xem chuyến.
 */

(function initBusTicketChatbotWidget() {
  'use strict';

  /**
   * Thoát các ký tự HTML nguy hiểm chống XSS trước khi hiển thị tin nhắn.
   *
   * @param {string} raw
   * @returns {string}
   */
  function escapeHtml(raw) {
    return String(raw || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Định dạng văn bản trả về của Bot: hỗ trợ in đậm `**text**`, nghiêng `*text*` và xuống dòng `\n`,
   * đồng thời bảo toàn các chuỗi dấu sao che PII (`***`, `****`, `*****`) không xung đột với markdown.
   *
   * @param {string} rawText
   * @returns {string}
   */
  function formatBotText(rawText) {
    const maskTokens = [];
    const stashMask = function (stars) {
      const token = '\u0000BTMASK' + maskTokens.length + '\u0000';
      maskTokens.push(stars);
      return token;
    };

    let text = escapeHtml(String(rawText || '').replace(/\u0000/g, ''))
      .replace(/(^|[^*])\*{7}(?=\s|$|[.,;!?:)])/g, function (_, prefix) {
        return prefix + '**' + stashMask('***') + '**';
      })
      .replace(/\*\*([^\n*]+?)\*{5}(?=\s|$|[.,;!?:)])/g, function (_, inner) {
        return '**' + inner + stashMask('***') + '**';
      })
      .replace(/\*{3,}/g, function (stars) {
        return stashMask(stars);
      });

    text = text
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\n/g, '<br />');

    return text.replace(/\u0000BTMASK(\d+)\u0000/g, function (_, idx) {
      return maskTokens[Number(idx)] || '';
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { escapeHtml, formatBotText };
  }

  // Tránh khởi tạo trùng lặp nếu script được nhúng nhiều lần hoặc chạy trong môi trường Node (test)
  if (typeof document === 'undefined' || document.getElementById('bt-chatbot-root')) return;

  const STORAGE_KEY = 'busticket_chatbot_history_v1';
  const DEFAULT_SUGGESTIONS = [
    'Tìm chuyến TP.HCM - Đà Lạt',
    'Kiểm tra mã đặt chỗ',
    'Chính sách hủy vé',
  ];

  const WELCOME_MESSAGE = {
    role: 'bot',
    text:
      'Xin chào! Mình là **Trợ lý ảo BusTicket**.\n' +
      'Bạn cần **tìm chuyến xe**, **kiểm tra mã đặt chỗ** hay hỏi **chính sách hoàn/hủy vé**? Hãy bấm gợi ý bên dưới hoặc nhập câu hỏi nhé!',
    actions: [],
  };

  function loadHistory() {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (!saved) return [WELCOME_MESSAGE];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : [WELCOME_MESSAGE];
    } catch (_) {
      return [WELCOME_MESSAGE];
    }
  }

  function saveHistory(messages) {
    try {
      const trimmed = messages.slice(-24);
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch (_) {
      // Bỏ qua nếu trình duyệt chặn sessionStorage
    }
  }

  // Nhúng CSS cô lập riêng cho Widget Chatbot (#bt-chatbot-root)
  const styleEl = document.createElement('style');
  styleEl.textContent = `
    #bt-chatbot-root {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 9999;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
    }
    #bt-chatbot-toggle {
      display: flex;
      align-items: center;
      gap: 8px;
      background: linear-gradient(135deg, #EA580C 0%, #C2410C 100%);
      color: #FFFFFF;
      border: none;
      border-radius: 999px;
      padding: 12px 18px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 10px 25px rgba(234, 88, 12, 0.38);
      transition: transform 0.18s ease, box-shadow 0.18s ease;
    }
    #bt-chatbot-toggle:hover {
      transform: translateY(-2px);
      box-shadow: 0 14px 28px rgba(234, 88, 12, 0.48);
    }
    #bt-chatbot-panel {
      display: none;
      flex-direction: column;
      width: min(380px, calc(100vw - 28px));
      height: min(540px, calc(100vh - 100px));
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 16px;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.22);
      overflow: hidden;
      margin-bottom: 12px;
    }
    #bt-chatbot-panel.bt-open {
      display: flex;
    }
    .bt-chat-header {
      background: linear-gradient(135deg, #0F172A 0%, #1E293B 100%);
      color: #FFFFFF;
      padding: 13px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .bt-chat-header-title {
      font-size: 14px;
      font-weight: 700;
      margin: 0;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .bt-online-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #22C55E;
      display: inline-block;
    }
    .bt-chat-header-sub {
      font-size: 11px;
      color: #CBD5E1;
      margin-top: 2px;
    }
    .bt-header-btn {
      background: rgba(255, 255, 255, 0.12);
      color: #FFFFFF;
      border: none;
      border-radius: 6px;
      padding: 4px 8px;
      font-size: 12px;
      cursor: pointer;
    }
    .bt-header-btn:hover {
      background: rgba(255, 255, 255, 0.22);
    }
    .bt-chat-messages {
      flex: 1;
      padding: 14px;
      overflow-y: auto;
      background: #F8FAFC;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .bt-msg {
      max-width: 88%;
      padding: 10px 13px;
      border-radius: 12px;
      font-size: 13px;
      line-height: 1.55;
      word-wrap: break-word;
    }
    .bt-msg-bot {
      align-self: flex-start;
      background: #FFFFFF;
      color: #0F172A;
      border: 1px solid #E2E8F0;
      border-bottom-left-radius: 4px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .bt-msg-user {
      align-self: flex-end;
      background: #EA580C;
      color: #FFFFFF;
      border-bottom-right-radius: 4px;
    }
    .bt-msg-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .bt-action-link {
      display: inline-block;
      background: #FFF7ED;
      color: #C2410C;
      border: 1px solid #FDBA74;
      border-radius: 7px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 600;
      text-decoration: none;
    }
    .bt-action-link:hover {
      background: #EA580C;
      color: #FFFFFF;
      border-color: #EA580C;
    }
    .bt-suggestions {
      padding: 8px 12px;
      background: #FFFFFF;
      border-top: 1px solid #F1F5F9;
      display: flex;
      gap: 6px;
      overflow-x: auto;
      white-space: nowrap;
    }
    .bt-chip {
      background: #F1F5F9;
      color: #334155;
      border: 1px solid #CBD5E1;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      flex-shrink: 0;
    }
    .bt-chip:hover {
      background: #FFF7ED;
      color: #EA580C;
      border-color: #FDBA74;
    }
    .bt-chat-form {
      display: flex;
      gap: 8px;
      padding: 10px 12px;
      background: #FFFFFF;
      border-top: 1px solid #E2E8F0;
    }
    .bt-chat-input {
      flex: 1;
      border: 1px solid #CBD5E1;
      border-radius: 8px;
      padding: 8px 11px;
      font-size: 13px;
      outline: none;
    }
    .bt-chat-input:focus {
      border-color: #EA580C;
      box-shadow: 0 0 0 2px rgba(234, 88, 12, 0.15);
    }
    .bt-chat-send {
      background: #EA580C;
      color: #FFFFFF;
      border: none;
      border-radius: 8px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .bt-chat-send:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .bt-typing {
      font-size: 12px;
      color: #64748B;
      font-style: italic;
    }
    @media print {
      #bt-chatbot-root { display: none !important; }
    }
  `;
  document.head.appendChild(styleEl);

  // Khởi tạo cấu trúc DOM của Widget
  const root = document.createElement('div');
  root.id = 'bt-chatbot-root';
  root.innerHTML = `
    <div id="bt-chatbot-panel" role="dialog" aria-label="Trợ lý ảo BusTicket">
      <div class="bt-chat-header">
        <div>
          <div class="bt-chat-header-title">
            <span class="bt-online-dot"></span>
            Trợ lý ảo BusTicket
          </div>
          <div class="bt-chat-header-sub">Tìm chuyến • Tra cứu vé • Chính sách 24/7</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" id="bt-chat-reset" class="bt-header-btn" title="Xóa lịch sử trò chuyện">Làm mới</button>
          <button type="button" id="bt-chat-close" class="bt-header-btn" title="Thu gọn">✕</button>
        </div>
      </div>

      <div id="bt-chat-messages" class="bt-chat-messages" aria-live="polite"></div>

      <div id="bt-chat-suggestions" class="bt-suggestions"></div>

      <form id="bt-chat-form" class="bt-chat-form">
        <input
          id="bt-chat-input"
          type="text"
          class="bt-chat-input"
          maxlength="400"
          autocomplete="off"
          placeholder="Nhập mã vé (VD: BTXXXXXX) hoặc câu hỏi..."
        />
        <button type="submit" id="bt-chat-send" class="bt-chat-send">Gửi</button>
      </form>
    </div>

    <button type="button" id="bt-chatbot-toggle" aria-expanded="false">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
      </svg>
      <span>Trợ lý ảo</span>
    </button>
  `;
  document.body.appendChild(root);

  const panelEl = document.getElementById('bt-chatbot-panel');
  const toggleBtn = document.getElementById('bt-chatbot-toggle');
  const closeBtn = document.getElementById('bt-chat-close');
  const resetBtn = document.getElementById('bt-chat-reset');
  const messagesEl = document.getElementById('bt-chat-messages');
  const suggestionsEl = document.getElementById('bt-chat-suggestions');
  const formEl = document.getElementById('bt-chat-form');
  const inputEl = document.getElementById('bt-chat-input');
  const sendBtn = document.getElementById('bt-chat-send');

  let history = loadHistory();
  let isSending = false;

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function renderMessageBubble(msg) {
    const bubble = document.createElement('div');
    bubble.className = 'bt-msg ' + (msg.role === 'user' ? 'bt-msg-user' : 'bt-msg-bot');

    if (msg.role === 'user') {
      bubble.textContent = msg.text;
    } else {
      bubble.innerHTML = '<div>' + formatBotText(msg.text) + '</div>';
      if (Array.isArray(msg.actions) && msg.actions.length > 0) {
        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'bt-msg-actions';
        msg.actions.forEach(function (act) {
          if (!act || !act.url || !act.label) return;
          const a = document.createElement('a');
          a.className = 'bt-action-link';
          a.href = act.url;
          a.textContent = act.label + ' →';
          actionsWrap.appendChild(a);
        });
        bubble.appendChild(actionsWrap);
      }
    }

    messagesEl.appendChild(bubble);
    scrollToBottom();
  }

  function renderAllHistory() {
    messagesEl.innerHTML = '';
    history.forEach(renderMessageBubble);
  }

  function renderSuggestions(chips) {
    const list = Array.isArray(chips) && chips.length > 0 ? chips : DEFAULT_SUGGESTIONS;
    suggestionsEl.innerHTML = '';
    list.forEach(function (label) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bt-chip';
      btn.textContent = label;
      btn.addEventListener('click', function () {
        sendQuestion(label);
      });
      suggestionsEl.appendChild(btn);
    });
  }

  async function sendQuestion(rawText) {
    const question = String(rawText || '').trim();
    if (!question || isSending) return;

    isSending = true;
    inputEl.value = '';
    sendBtn.disabled = true;

    const userMsg = { role: 'user', text: question };
    history.push(userMsg);
    saveHistory(history);
    renderMessageBubble(userMsg);

    // Hiển thị bong bóng chờ phản hồi AJAX
    const typingEl = document.createElement('div');
    typingEl.className = 'bt-msg bt-msg-bot bt-typing';
    typingEl.textContent = 'Trợ lý ảo đang tra cứu dữ liệu...';
    messagesEl.appendChild(typingEl);
    scrollToBottom();

    try {
      const response = await fetch('/api/chatbot/ask', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ message: question }),
      });

      const data = await response.json();
      if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);

      const botMsg = {
        role: 'bot',
        text:
          data && data.reply
            ? data.reply
            : 'Xin lỗi, hiện chưa thể phản hồi câu hỏi này. Bạn vui lòng thử lại nhé!',
        actions: data && Array.isArray(data.actions) ? data.actions : [],
      };
      history.push(botMsg);
      saveHistory(history);
      renderMessageBubble(botMsg);

      if (data && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        renderSuggestions(data.suggestions);
      }
    } catch (err) {
      if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
      const errMsg = {
        role: 'bot',
        text: 'Không thể kết nối máy chủ lúc này. Bạn vui lòng kiểm tra mạng và thử lại nhé!',
        actions: [],
      };
      history.push(errMsg);
      renderMessageBubble(errMsg);
    } finally {
      isSending = false;
      sendBtn.disabled = false;
      inputEl.focus();
    }
  }

  function setPanelOpen(open) {
    if (open) {
      panelEl.classList.add('bt-open');
      toggleBtn.setAttribute('aria-expanded', 'true');
      scrollToBottom();
      setTimeout(function () {
        inputEl.focus();
      }, 60);
    } else {
      panelEl.classList.remove('bt-open');
      toggleBtn.setAttribute('aria-expanded', 'false');
    }
  }

  toggleBtn.addEventListener('click', function () {
    const isOpen = panelEl.classList.contains('bt-open');
    setPanelOpen(!isOpen);
  });

  closeBtn.addEventListener('click', function () {
    setPanelOpen(false);
  });

  resetBtn.addEventListener('click', function () {
    history = [WELCOME_MESSAGE];
    saveHistory(history);
    renderAllHistory();
    renderSuggestions(DEFAULT_SUGGESTIONS);
  });

  formEl.addEventListener('submit', function (e) {
    e.preventDefault();
    sendQuestion(inputEl.value);
  });

  renderAllHistory();
  renderSuggestions(DEFAULT_SUGGESTIONS);
})();
