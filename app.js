(() => {
  'use strict';

  const STORAGE_KEY = 'kurashi_techo_v1';
  const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

  // --- Utilities ---
  function todayStr() {
    const d = new Date();
    return formatDateYMD(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function formatDateYMD(year, month, day) {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function parseYMD(ymd) {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function formatDisplayDate(ymd) {
    const dt = parseYMD(ymd);
    if (!dt) return '未設定';
    const w = WEEKDAYS_JA[dt.getDay()];
    return `${dt.getMonth() + 1}月${dt.getDate()}日 (${w})`;
  }

  function formatShortDate(ymd) {
    const dt = parseYMD(ymd);
    if (!dt) return '';
    return `${dt.getMonth() + 1}/${dt.getDate()}`;
  }

  function formatTimestamp(iso) {
    if (!iso) return '未実施';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '未実施';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}/${m}/${day} ${hh}:${mm}`;
  }

  function createId(prefix) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clampInt(val, min = 0, max = 99999) {
    const n = Number.parseInt(val, 10);
    if (Number.isNaN(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  // --- State ---
  function createEmptyData() {
    return {
      version: 1,
      lastBackupAt: null,
      tasks: [],
      supplies: [],
      books: []
    };
  }

  function normalizeData(raw) {
    const base = createEmptyData();
    if (!raw || typeof raw !== 'object') return base;

    base.lastBackupAt = typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null;

    if (Array.isArray(raw.tasks)) {
      base.tasks = raw.tasks
        .filter((t) => t && typeof t.title === 'string' && typeof t.date === 'string')
        .map((t) => ({
          id: typeof t.id === 'string' ? t.id : createId('tsk'),
          title: t.title.trim(),
          date: /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : todayStr(),
          memo: typeof t.memo === 'string' ? t.memo : '',
          source: ['general', 'supply', 'book'].includes(t.source) ? t.source : 'general',
          sourceId: typeof t.sourceId === 'string' ? t.sourceId : null,
          done: Boolean(t.done),
          createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
          updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : new Date().toISOString()
        }));
    }

    if (Array.isArray(raw.supplies)) {
      base.supplies = raw.supplies
        .filter((s) => s && typeof s.name === 'string')
        .map((s) => ({
          id: typeof s.id === 'string' ? s.id : createId('sup'),
          name: s.name.trim(),
          quantity: clampInt(s.quantity, 0, 999),
          unit: typeof s.unit === 'string' && s.unit.trim() ? s.unit.trim() : '個',
          lastPurchaseDate: typeof s.lastPurchaseDate === 'string' ? s.lastPurchaseDate : '',
          nextPurchaseDate: typeof s.nextPurchaseDate === 'string' ? s.nextPurchaseDate : '',
          createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
          updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString()
        }));
    }

    if (Array.isArray(raw.books)) {
      base.books = raw.books
        .filter((b) => b && typeof b.title === 'string')
        .map((b) => ({
          id: typeof b.id === 'string' ? b.id : createId('bok'),
          title: b.title.trim(),
          ownedVolume: clampInt(b.ownedVolume, 0, 9999),
          prevReleaseDate: typeof b.prevReleaseDate === 'string' ? b.prevReleaseDate : '',
          nextReleaseDate: typeof b.nextReleaseDate === 'string' ? b.nextReleaseDate : '',
          createdAt: typeof b.createdAt === 'string' ? b.createdAt : new Date().toISOString(),
          updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt : new Date().toISOString()
        }));
    }

    return base;
  }

  function loadData() {
    try {
      const text = localStorage.getItem(STORAGE_KEY);
      if (!text) return createEmptyData();
      return normalizeData(JSON.parse(text));
    } catch {
      return createEmptyData();
    }
  }

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
    } catch {
      showToast('端末の保存領域がいっぱいのため保存に失敗しました');
    }
  }

  let appData = loadData();
  const initialDate = parseYMD(todayStr());

  const uiState = {
    activeTab: 'tasks',
    selectedDate: todayStr(),
    calYear: initialDate.getFullYear(),
    calMonth: initialDate.getMonth() + 1,
    supplySearch: '',
    supplyFilter: 'all',
    selectedSupplyIds: new Set(),
    bookSearch: '',
    bookSort: 'nextRelease',
    transferContext: null
  };

  // --- DOM Helpers ---
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  // --- Toast ---
  function showToast(message, actionLabel = null, onAction = null) {
    const container = $('#toast-container');
    const toast = document.createElement('div');
    toast.className = 'toast';

    const span = document.createElement('span');
    span.textContent = message;
    toast.appendChild(span);

    if (actionLabel && typeof onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = actionLabel;
      btn.addEventListener('click', () => {
        onAction();
        toast.remove();
      });
      toast.appendChild(btn);
    }

    container.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 4200);
  }

  // --- Modal Helpers ---
  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.hidden = false;
    const firstInput = modal.querySelector('input:not([type="hidden"]), select, textarea');
    if (firstInput) {
      window.setTimeout(() => firstInput.focus(), 30);
    }
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.hidden = true;
  }

  // --- Tab Switching ---
  function switchTab(tabName) {
    uiState.activeTab = tabName;

    $$('.tab-btn, .bottom-nav-btn').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      if (btn.hasAttribute('aria-selected')) {
        btn.setAttribute('aria-selected', String(active));
      }
    });

    $$('.tab-panel').forEach((panel) => {
      const active = panel.id === `panel-${tabName}`;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });

    renderCurrentTab();
  }

  function navigateToTaskDate(ymd) {
    const dt = parseYMD(ymd);
    if (dt) {
      uiState.selectedDate = ymd;
      uiState.calYear = dt.getFullYear();
      uiState.calMonth = dt.getMonth() + 1;
    }
    switchTab('tasks');
  }

  // --- Rendering: Tasks & Calendar ---
  function renderTasksTab() {
    renderCalendar();
    renderSelectedDateTasks();
    renderUpcomingTasks();
  }

  function renderCalendar() {
    const year = uiState.calYear;
    const month = uiState.calMonth;
    $('#calendar-month-label').textContent = `${year}年 ${month}月`;

    const firstDayOfMonth = new Date(year, month - 1, 1);
    const startOffset = firstDayOfMonth.getDay(); // 0 = Sunday
    const daysInMonth = new Date(year, month, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    // Group tasks by date
    const tasksByDate = new Map();
    for (const task of appData.tasks) {
      if (!tasksByDate.has(task.date)) tasksByDate.set(task.date, []);
      tasksByDate.get(task.date).push(task);
    }

    const today = todayStr();
    const grid = $('#calendar-grid');
    grid.innerHTML = '';

    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(year, month - 1, 1 - startOffset + i);
      const cy = cellDate.getFullYear();
      const cm = cellDate.getMonth() + 1;
      const cd = cellDate.getDate();
      const ymd = formatDateYMD(cy, cm, cd);
      const dow = cellDate.getDay();

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cal-day';
      btn.dataset.date = ymd;
      btn.setAttribute('aria-label', `${cy}年${cm}月${cd}日`);

      if (cm !== month) btn.classList.add('is-outside');
      if (dow === 0) btn.classList.add('is-sun');
      if (dow === 6) btn.classList.add('is-sat');
      if (ymd === today) btn.classList.add('is-today');
      if (ymd === uiState.selectedDate) btn.classList.add('is-selected');

      const numSpan = document.createElement('span');
      numSpan.className = 'cal-day-num';
      numSpan.textContent = String(cd);
      btn.appendChild(numSpan);

      const dotsWrap = document.createElement('span');
      dotsWrap.className = 'cal-dots';
      const dayTasks = tasksByDate.get(ymd) || [];
      if (dayTasks.length > 0) {
        const activeTasks = dayTasks.filter((t) => !t.done);
        if (activeTasks.length === 0) {
          const dot = document.createElement('i');
          dot.className = 'dot dot-done';
          dotsWrap.appendChild(dot);
        } else {
          const sources = [...new Set(activeTasks.map((t) => t.source))].slice(0, 3);
          for (const src of sources) {
            const dot = document.createElement('i');
            dot.className = `dot dot-${src}`;
            dotsWrap.appendChild(dot);
          }
        }
      }
      btn.appendChild(dotsWrap);

      grid.appendChild(btn);
    }
  }

  function sourceBadgeHtml(source) {
    if (source === 'supply') return '<span class="badge badge-supply">日用品</span>';
    if (source === 'book') return '<span class="badge badge-book">書籍</span>';
    return '<span class="badge badge-general">一般</span>';
  }

  function renderSelectedDateTasks() {
    const ymd = uiState.selectedDate;
    $('#selected-date-label').textContent = formatDisplayDate(ymd);

    const dayTasks = appData.tasks
      .filter((t) => t.date === ymd)
      .sort((a, b) => Number(a.done) - Number(b.done) || a.createdAt.localeCompare(b.createdAt));

    const remaining = dayTasks.filter((t) => !t.done).length;
    $('#selected-date-sub').textContent =
      dayTasks.length === 0
        ? '登録されたタスクはありません'
        : `全${dayTasks.length}件（未完了 ${remaining}件）`;

    const listEl = $('#day-task-list');
    if (dayTasks.length === 0) {
      listEl.innerHTML = '<li class="empty-state">この日のタスクはありません。上の入力欄からすぐ追加できます。</li>';
      return;
    }

    listEl.innerHTML = dayTasks
      .map((t) => {
        const doneClass = t.done ? ' is-done' : '';
        const checkedAttr = t.done ? ' checked' : '';
        const memoHtml = t.memo ? `<p class="task-memo">${escapeHtml(t.memo)}</p>` : '';
        return `
          <li class="task-item${doneClass}" data-task-id="${escapeHtml(t.id)}">
            <input type="checkbox" class="task-check" aria-label="${escapeHtml(t.title)}を完了にする"${checkedAttr} />
            <div class="task-content">
              <div class="task-top-row">
                ${sourceBadgeHtml(t.source)}
                <span class="task-title">${escapeHtml(t.title)}</span>
              </div>
              ${memoHtml}
            </div>
            <div class="task-actions">
              <button type="button" class="icon-btn btn-edit-task" aria-label="タスクを編集">
                <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
              </button>
              <button type="button" class="icon-btn is-danger btn-delete-task" aria-label="タスクを削除">
                <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
            </div>
          </li>
        `;
      })
      .join('');
  }

  function renderUpcomingTasks() {
    const today = todayStr();
    const upcoming = appData.tasks
      .filter((t) => !t.done)
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

    $('#upcoming-count').textContent = String(upcoming.length);
    const listEl = $('#upcoming-task-list');

    if (upcoming.length === 0) {
      listEl.innerHTML = '<li class="empty-state">未完了のタスクはありません</li>';
      return;
    }

    listEl.innerHTML = upcoming
      .slice(0, 8)
      .map((t) => {
        const overdue = t.date < today ? ' (期限過ぎ)' : '';
        return `
          <li>
            <button type="button" class="upcoming-item" data-jump-date="${escapeHtml(t.date)}">
              <span class="upcoming-item-left">
                <span class="upcoming-date">${escapeHtml(formatShortDate(t.date))}${escapeHtml(overdue)}</span>
                ${sourceBadgeHtml(t.source)}
                <span class="upcoming-name">${escapeHtml(t.title)}</span>
              </span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </li>
        `;
      })
      .join('');
  }

  // --- Rendering: Supplies ---
  function renderSuppliesTab() {
    const q = uiState.supplySearch.trim().toLowerCase();
    const items = appData.supplies.filter((item) => {
      if (q && !item.name.toLowerCase().includes(q)) return false;
      if (uiState.supplyFilter === 'low' && item.quantity > 1) return false;
      return true;
    });

    // Clean up stale selections
    const validIds = new Set(appData.supplies.map((s) => s.id));
    for (const id of Array.from(uiState.selectedSupplyIds)) {
      if (!validIds.has(id)) uiState.selectedSupplyIds.delete(id);
    }

    const batchBar = $('#supply-batch-bar');
    if (uiState.selectedSupplyIds.size > 0) {
      batchBar.hidden = false;
      $('#supply-selected-count').textContent = `${uiState.selectedSupplyIds.size}件選択中`;
    } else {
      batchBar.hidden = true;
    }

    const container = $('#supply-list');
    if (items.length === 0) {
      container.innerHTML =
        appData.supplies.length === 0
          ? '<div class="empty-state">日用品がまだ登録されていません。「日用品を追加」から登録してください。</div>'
          : '<div class="empty-state">条件に一致する日用品がありません。</div>';
      return;
    }

    container.innerHTML = items
      .map((item) => {
        const isSelected = uiState.selectedSupplyIds.has(item.id);
        const isLow = item.quantity <= 1;
        const linkedTask = item.nextPurchaseDate
          ? appData.tasks.find(
              (t) => t.source === 'supply' && t.sourceId === item.id && t.date === item.nextPurchaseDate
            )
          : null;

        const statusHtml = linkedTask
          ? `<span class="transfer-status is-linked">✓ ${escapeHtml(formatShortDate(item.nextPurchaseDate))} タスク登録済</span>`
          : item.nextPurchaseDate
            ? `<span class="transfer-status">予定日: ${escapeHtml(formatShortDate(item.nextPurchaseDate))}</span>`
            : '<span class="transfer-status">次回予定日 未設定</span>';

        return `
          <article class="item-card${isSelected ? ' is-selected-card' : ''}${isLow ? ' is-low-stock' : ''}" data-supply-id="${escapeHtml(item.id)}">
            <div class="item-card-header">
              <div class="item-title-wrap">
                <input type="checkbox" class="select-item-cb supply-select-cb" aria-label="${escapeHtml(item.name)}を選択"${isSelected ? ' checked' : ''} />
                <h2 class="item-name">${escapeHtml(item.name)}</h2>
                ${isLow ? '<span class="badge badge-warn">在庫少</span>' : ''}
              </div>
              <div class="item-card-actions">
                <button type="button" class="icon-btn btn-edit-supply" aria-label="日用品を編集">
                  <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                </button>
                <button type="button" class="icon-btn is-danger btn-delete-supply" aria-label="日用品を削除">
                  <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              </div>
            </div>

            <div class="qty-row">
              <span class="qty-label">現在のストック</span>
              <div class="stepper">
                <button type="button" class="stepper-btn btn-supply-dec" aria-label="1個減らす"${item.quantity <= 0 ? ' disabled' : ''}>－</button>
                <span class="qty-value">${item.quantity}<small style="font-size:0.75rem;font-weight:600;margin-left:2px;">${escapeHtml(item.unit)}</small></span>
                <button type="button" class="stepper-btn btn-supply-inc" aria-label="1個増やす">＋</button>
              </div>
            </div>

            <div class="dates-grid">
              <div class="date-field">
                <label>最終購入日</label>
                <input type="date" class="input supply-last-date" value="${escapeHtml(item.lastPurchaseDate)}" aria-label="${escapeHtml(item.name)}の最終購入日" />
              </div>
              <div class="date-field">
                <label>次回購入予定日</label>
                <input type="date" class="input supply-next-date" value="${escapeHtml(item.nextPurchaseDate)}" aria-label="${escapeHtml(item.name)}の次回購入予定日" />
              </div>
            </div>

            <div class="item-card-footer">
              ${statusHtml}
              <button type="button" class="btn btn-soft-supply btn-sm btn-transfer-supply">
                <svg viewBox="0 0 24 24"><path d="M5 12h14"/><polyline points="12 5 19 12 12 19"/></svg>
                <span>タスクへ転送</span>
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // --- Rendering: Books ---
  function renderBooksTab() {
    const q = uiState.bookSearch.trim().toLowerCase();
    const items = appData.books
      .filter((b) => !q || b.title.toLowerCase().includes(q))
      .slice();

    if (uiState.bookSort === 'nextRelease') {
      items.sort((a, b) => {
        const ad = a.nextReleaseDate || '9999-12-31';
        const bd = b.nextReleaseDate || '9999-12-31';
        return ad.localeCompare(bd) || a.title.localeCompare(b.title, 'ja');
      });
    } else if (uiState.bookSort === 'updated') {
      items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } else {
      items.sort((a, b) => a.title.localeCompare(b.title, 'ja'));
    }

    const container = $('#book-list');
    if (items.length === 0) {
      container.innerHTML =
        appData.books.length === 0
          ? '<div class="empty-state">書籍がまだ登録されていません。「書籍を追加」から登録してください。</div>'
          : '<div class="empty-state">検索条件に一致する書籍がありません。</div>';
      return;
    }

    container.innerHTML = items
      .map((book) => {
        const linkedTask = book.nextReleaseDate
          ? appData.tasks.find(
              (t) => t.source === 'book' && t.sourceId === book.id && t.date === book.nextReleaseDate
            )
          : null;

        const statusHtml = linkedTask
          ? `<span class="transfer-status is-linked-book">✓ ${escapeHtml(formatShortDate(book.nextReleaseDate))} 発売タスク登録済</span>`
          : book.nextReleaseDate
            ? `<span class="transfer-status">次回販売日: ${escapeHtml(formatShortDate(book.nextReleaseDate))}</span>`
            : '<span class="transfer-status">次回販売日 未設定</span>';

        return `
          <article class="item-card" data-book-id="${escapeHtml(book.id)}">
            <div class="item-card-header">
              <div class="item-title-wrap">
                <h2 class="item-name">${escapeHtml(book.title)}</h2>
              </div>
              <div class="item-card-actions">
                <button type="button" class="icon-btn btn-edit-book" aria-label="書籍を編集">
                  <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                </button>
                <button type="button" class="icon-btn is-danger btn-delete-book" aria-label="書籍を削除">
                  <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              </div>
            </div>

            <div class="qty-row">
              <span class="qty-label">最新所持巻数</span>
              <div class="stepper">
                <button type="button" class="stepper-btn btn-book-dec" aria-label="1巻減らす"${book.ownedVolume <= 0 ? ' disabled' : ''}>－</button>
                <div class="vol-input-wrap">
                  <input type="number" class="input vol-input book-vol-direct" min="0" max="9999" inputmode="numeric" value="${book.ownedVolume}" aria-label="${escapeHtml(book.title)}の所持巻数" />
                  <span class="vol-unit">巻</span>
                </div>
                <button type="button" class="stepper-btn btn-book-inc" aria-label="1巻増やす">＋</button>
              </div>
            </div>

            <div class="dates-grid">
              <div class="date-field">
                <label>前回発売日</label>
                <input type="date" class="input book-prev-date" value="${escapeHtml(book.prevReleaseDate)}" aria-label="${escapeHtml(book.title)}の前回発売日" />
              </div>
              <div class="date-field">
                <label>次回販売日</label>
                <input type="date" class="input book-next-date" value="${escapeHtml(book.nextReleaseDate)}" aria-label="${escapeHtml(book.title)}の次回販売日" />
              </div>
            </div>

            <div class="item-card-footer">
              ${statusHtml}
              <button type="button" class="btn btn-soft-book btn-sm btn-transfer-book">
                <svg viewBox="0 0 24 24"><path d="M5 12h14"/><polyline points="12 5 19 12 12 19"/></svg>
                <span>次回販売日をタスクへ転送</span>
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderCurrentTab() {
    if (uiState.activeTab === 'tasks') renderTasksTab();
    else if (uiState.activeTab === 'supplies') renderSuppliesTab();
    else if (uiState.activeTab === 'books') renderBooksTab();
  }

  // --- Task Mutations ---
  function addOrUpdateTask({ id, title, date, memo, source, sourceId = null }) {
    const now = new Date().toISOString();
    if (id) {
      const existing = appData.tasks.find((t) => t.id === id);
      if (existing) {
        existing.title = title;
        existing.date = date;
        existing.memo = memo;
        existing.source = source;
        existing.updatedAt = now;
      }
    } else {
      appData.tasks.push({
        id: createId('tsk'),
        title,
        date,
        memo,
        source,
        sourceId,
        done: false,
        createdAt: now,
        updatedAt: now
      });
    }
    saveData();
  }

  function transferToTask({ title, date, source, sourceId, memo = '' }) {
    const existing = appData.tasks.find(
      (t) => t.source === source && t.sourceId === sourceId && t.date === date
    );
    if (existing) {
      existing.title = title;
      existing.memo = memo;
      existing.updatedAt = new Date().toISOString();
      saveData();
      return { created: false, date };
    }
    addOrUpdateTask({ title, date, memo, source, sourceId });
    return { created: true, date };
  }

  // --- Event Listeners: Navigation ---
  $$('.tab-btn, .bottom-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
  });

  // --- Event Listeners: Modal Close ---
  $$('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  $$('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      $$('.modal-backdrop').forEach((m) => {
        m.hidden = true;
      });
    }
  });

  // --- Event Listeners: Calendar & Tasks ---
  $('#btn-prev-month').addEventListener('click', () => {
    uiState.calMonth -= 1;
    if (uiState.calMonth < 1) {
      uiState.calMonth = 12;
      uiState.calYear -= 1;
    }
    renderCalendar();
  });

  $('#btn-next-month').addEventListener('click', () => {
    uiState.calMonth += 1;
    if (uiState.calMonth > 12) {
      uiState.calMonth = 1;
      uiState.calYear += 1;
    }
    renderCalendar();
  });

  $('#btn-today').addEventListener('click', () => {
    const t = todayStr();
    const dt = parseYMD(t);
    uiState.selectedDate = t;
    uiState.calYear = dt.getFullYear();
    uiState.calMonth = dt.getMonth() + 1;
    renderTasksTab();
  });

  $('#calendar-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('.cal-day');
    if (!btn) return;
    const ymd = btn.dataset.date;
    const dt = parseYMD(ymd);
    uiState.selectedDate = ymd;
    if (dt) {
      uiState.calYear = dt.getFullYear();
      uiState.calMonth = dt.getMonth() + 1;
    }
    renderTasksTab();
  });

  $('#quick-task-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#quick-task-input');
    const title = input.value.trim();
    if (!title) return;
    addOrUpdateTask({
      title,
      date: uiState.selectedDate,
      memo: '',
      source: 'general'
    });
    input.value = '';
    renderTasksTab();
    showToast('タスクを追加しました');
  });

  $('#btn-add-task-modal').addEventListener('click', () => {
    $('#modal-task-title').textContent = 'タスクを追加';
    $('#task-id').value = '';
    $('#task-title-input').value = '';
    $('#task-date-input').value = uiState.selectedDate;
    $('#task-source-input').value = 'general';
    $('#task-memo-input').value = '';
    openModal('modal-task');
  });

  $('#form-task').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = $('#task-id').value || null;
    const title = $('#task-title-input').value.trim();
    const date = $('#task-date-input').value;
    const source = $('#task-source-input').value;
    const memo = $('#task-memo-input').value.trim();
    if (!title || !date) return;

    addOrUpdateTask({ id, title, date, memo, source });
    uiState.selectedDate = date;
    const dt = parseYMD(date);
    if (dt) {
      uiState.calYear = dt.getFullYear();
      uiState.calMonth = dt.getMonth() + 1;
    }
    closeModal('modal-task');
    renderTasksTab();
    showToast(id ? 'タスクを更新しました' : 'タスクを追加しました');
  });

  $('#day-task-list').addEventListener('click', (e) => {
    const li = e.target.closest('.task-item');
    if (!li) return;
    const taskId = li.dataset.taskId;
    const task = appData.tasks.find((t) => t.id === taskId);
    if (!task) return;

    if (e.target.closest('.task-check')) {
      task.done = e.target.checked;
      task.updatedAt = new Date().toISOString();
      saveData();
      renderTasksTab();
      return;
    }

    if (e.target.closest('.btn-edit-task')) {
      $('#modal-task-title').textContent = 'タスクを編集';
      $('#task-id').value = task.id;
      $('#task-title-input').value = task.title;
      $('#task-date-input').value = task.date;
      $('#task-source-input').value = task.source;
      $('#task-memo-input').value = task.memo || '';
      openModal('modal-task');
      return;
    }

    if (e.target.closest('.btn-delete-task')) {
      if (!window.confirm(`タスク「${task.title}」を削除しますか？`)) return;
      appData.tasks = appData.tasks.filter((t) => t.id !== taskId);
      saveData();
      renderTasksTab();
      showToast('タスクを削除しました');
    }
  });

  $('#upcoming-task-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-jump-date]');
    if (!btn) return;
    navigateToTaskDate(btn.dataset.jumpDate);
  });

  // --- Event Listeners: Supplies ---
  $('#supply-search').addEventListener('input', (e) => {
    uiState.supplySearch = e.target.value;
    renderSuppliesTab();
  });

  $$('[data-supply-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.supplyFilter = btn.dataset.supplyFilter;
      $$('[data-supply-filter]').forEach((b) =>
        b.classList.toggle('is-active', b === btn)
      );
      renderSuppliesTab();
    });
  });

  $('#btn-add-supply').addEventListener('click', () => {
    $('#modal-supply-title').textContent = '日用品を追加';
    $('#supply-id').value = '';
    $('#supply-name-input').value = '';
    $('#supply-qty-input').value = '1';
    $('#supply-unit-input').value = '個';
    $('#supply-last-input').value = todayStr();
    $('#supply-next-input').value = '';
    openModal('modal-supply');
  });

  $('#form-supply').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = $('#supply-id').value || null;
    const name = $('#supply-name-input').value.trim();
    const quantity = clampInt($('#supply-qty-input').value, 0, 999);
    const unit = $('#supply-unit-input').value.trim() || '個';
    const lastPurchaseDate = $('#supply-last-input').value;
    const nextPurchaseDate = $('#supply-next-input').value;
    if (!name) return;

    const now = new Date().toISOString();
    if (id) {
      const existing = appData.supplies.find((s) => s.id === id);
      if (existing) {
        existing.name = name;
        existing.quantity = quantity;
        existing.unit = unit;
        existing.lastPurchaseDate = lastPurchaseDate;
        existing.nextPurchaseDate = nextPurchaseDate;
        existing.updatedAt = now;
      }
    } else {
      appData.supplies.unshift({
        id: createId('sup'),
        name,
        quantity,
        unit,
        lastPurchaseDate,
        nextPurchaseDate,
        createdAt: now,
        updatedAt: now
      });
    }
    saveData();
    closeModal('modal-supply');
    renderSuppliesTab();
    showToast(id ? '日用品を更新しました' : '日用品を追加しました');
  });

  $('#supply-list').addEventListener('click', (e) => {
    const card = e.target.closest('[data-supply-id]');
    if (!card) return;
    const id = card.dataset.supplyId;
    const item = appData.supplies.find((s) => s.id === id);
    if (!item) return;

    if (e.target.closest('.supply-select-cb')) {
      if (e.target.checked) uiState.selectedSupplyIds.add(id);
      else uiState.selectedSupplyIds.delete(id);
      renderSuppliesTab();
      return;
    }

    if (e.target.closest('.btn-supply-dec')) {
      item.quantity = Math.max(0, item.quantity - 1);
      item.updatedAt = new Date().toISOString();
      saveData();
      renderSuppliesTab();
      return;
    }

    if (e.target.closest('.btn-supply-inc')) {
      item.quantity = Math.min(999, item.quantity + 1);
      item.updatedAt = new Date().toISOString();
      saveData();
      renderSuppliesTab();
      return;
    }

    if (e.target.closest('.btn-edit-supply')) {
      $('#modal-supply-title').textContent = '日用品を編集';
      $('#supply-id').value = item.id;
      $('#supply-name-input').value = item.name;
      $('#supply-qty-input').value = String(item.quantity);
      $('#supply-unit-input').value = item.unit || '個';
      $('#supply-last-input').value = item.lastPurchaseDate || '';
      $('#supply-next-input').value = item.nextPurchaseDate || '';
      openModal('modal-supply');
      return;
    }

    if (e.target.closest('.btn-delete-supply')) {
      if (!window.confirm(`日用品「${item.name}」を削除しますか？`)) return;
      appData.supplies = appData.supplies.filter((s) => s.id !== id);
      uiState.selectedSupplyIds.delete(id);
      saveData();
      renderSuppliesTab();
      showToast('日用品を削除しました');
      return;
    }

    if (e.target.closest('.btn-transfer-supply')) {
      if (item.nextPurchaseDate) {
        const res = transferToTask({
          title: `【購入】${item.name}`,
          date: item.nextPurchaseDate,
          source: 'supply',
          sourceId: item.id,
          memo: `現在ストック: ${item.quantity}${item.unit}`
        });
        renderSuppliesTab();
        showToast(
          res.created
            ? `「${item.name}」を${formatShortDate(res.date)}のタスクへ転送しました`
            : `「${item.name}」のタスク情報を更新しました`,
          '確認する',
          () => navigateToTaskDate(res.date)
        );
      } else {
        uiState.transferContext = { type: 'supply-single', id: item.id };
        $('#modal-transfer-title').textContent = '次回購入予定日をタスクへ転送';
        $('#transfer-desc').textContent = `「${item.name}」の次回購入予定日が未設定のため、転送する日付を指定してください。`;
        $('#transfer-date-input').value = todayStr();
        $('#transfer-title-group').hidden = false;
        $('#transfer-title-input').required = true;
        $('#transfer-title-input').value = `【購入】${item.name}`;
        openModal('modal-transfer');
      }
    }
  });

  $('#supply-list').addEventListener('change', (e) => {
    const card = e.target.closest('[data-supply-id]');
    if (!card) return;
    const item = appData.supplies.find((s) => s.id === card.dataset.supplyId);
    if (!item) return;

    if (e.target.classList.contains('supply-last-date')) {
      item.lastPurchaseDate = e.target.value;
      item.updatedAt = new Date().toISOString();
      saveData();
      showToast('最終購入日を保存しました');
    } else if (e.target.classList.contains('supply-next-date')) {
      item.nextPurchaseDate = e.target.value;
      item.updatedAt = new Date().toISOString();
      saveData();
      renderSuppliesTab();
    }
  });

  $('#btn-clear-supply-selection').addEventListener('click', () => {
    uiState.selectedSupplyIds.clear();
    renderSuppliesTab();
  });

  $('#btn-batch-transfer-supplies').addEventListener('click', () => {
    const selected = appData.supplies.filter((s) => uiState.selectedSupplyIds.has(s.id));
    if (selected.length === 0) return;

    const missingDate = selected.filter((s) => !s.nextPurchaseDate);
    if (missingDate.length > 0) {
      uiState.transferContext = {
        type: 'supply-batch',
        ids: selected.map((s) => s.id)
      };
      $('#modal-transfer-title').textContent = '選択した日用品をまとめて転送';
      $('#transfer-desc').textContent = `選択中の${selected.length}件のうち、予定日が未設定の日用品（${missingDate.length}件）に適用する購入予定日を選択してください。`;
      $('#transfer-date-input').value = todayStr();
      $('#transfer-title-group').hidden = true;
      $('#transfer-title-input').required = false;
      openModal('modal-transfer');
      return;
    }

    let firstDate = selected[0].nextPurchaseDate;
    for (const item of selected) {
      transferToTask({
        title: `【購入】${item.name}`,
        date: item.nextPurchaseDate,
        source: 'supply',
        sourceId: item.id,
        memo: `現在ストック: ${item.quantity}${item.unit}`
      });
    }
    uiState.selectedSupplyIds.clear();
    renderSuppliesTab();
    showToast(
      `${selected.length}件の日用品をタスク管理タブへ転送しました`,
      '確認する',
      () => navigateToTaskDate(firstDate)
    );
  });

  // --- Event Listeners: Books ---
  $('#book-search').addEventListener('input', (e) => {
    uiState.bookSearch = e.target.value;
    renderBooksTab();
  });

  $('#book-sort').addEventListener('change', (e) => {
    uiState.bookSort = e.target.value;
    renderBooksTab();
  });

  $('#btn-add-book').addEventListener('click', () => {
    $('#modal-book-title').textContent = '書籍を追加';
    $('#book-id').value = '';
    $('#book-title-input').value = '';
    $('#book-vol-input').value = '1';
    $('#book-prev-input').value = '';
    $('#book-next-input').value = '';
    openModal('modal-book');
  });

  $('#form-book').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = $('#book-id').value || null;
    const title = $('#book-title-input').value.trim();
    const ownedVolume = clampInt($('#book-vol-input').value, 0, 9999);
    const prevReleaseDate = $('#book-prev-input').value;
    const nextReleaseDate = $('#book-next-input').value;
    if (!title) return;

    const now = new Date().toISOString();
    if (id) {
      const existing = appData.books.find((b) => b.id === id);
      if (existing) {
        existing.title = title;
        existing.ownedVolume = ownedVolume;
        existing.prevReleaseDate = prevReleaseDate;
        existing.nextReleaseDate = nextReleaseDate;
        existing.updatedAt = now;
      }
    } else {
      appData.books.unshift({
        id: createId('bok'),
        title,
        ownedVolume,
        prevReleaseDate,
        nextReleaseDate,
        createdAt: now,
        updatedAt: now
      });
    }
    saveData();
    closeModal('modal-book');
    renderBooksTab();
    showToast(id ? '書籍を更新しました' : '書籍を追加しました');
  });

  $('#book-list').addEventListener('click', (e) => {
    const card = e.target.closest('[data-book-id]');
    if (!card) return;
    const id = card.dataset.bookId;
    const book = appData.books.find((b) => b.id === id);
    if (!book) return;

    if (e.target.closest('.btn-book-dec')) {
      book.ownedVolume = Math.max(0, book.ownedVolume - 1);
      book.updatedAt = new Date().toISOString();
      saveData();
      renderBooksTab();
      return;
    }

    if (e.target.closest('.btn-book-inc')) {
      book.ownedVolume = Math.min(9999, book.ownedVolume + 1);
      book.updatedAt = new Date().toISOString();
      saveData();
      renderBooksTab();
      return;
    }

    if (e.target.closest('.btn-edit-book')) {
      $('#modal-book-title').textContent = '書籍を編集';
      $('#book-id').value = book.id;
      $('#book-title-input').value = book.title;
      $('#book-vol-input').value = String(book.ownedVolume);
      $('#book-prev-input').value = book.prevReleaseDate || '';
      $('#book-next-input').value = book.nextReleaseDate || '';
      openModal('modal-book');
      return;
    }

    if (e.target.closest('.btn-delete-book')) {
      if (!window.confirm(`書籍「${book.title}」を削除しますか？`)) return;
      appData.books = appData.books.filter((b) => b.id !== id);
      saveData();
      renderBooksTab();
      showToast('書籍を削除しました');
      return;
    }

    if (e.target.closest('.btn-transfer-book')) {
      const nextVol = book.ownedVolume + 1;
      const defaultTitle = `【書籍発売】${book.title} 第${nextVol}巻`;
      if (book.nextReleaseDate) {
        const res = transferToTask({
          title: defaultTitle,
          date: book.nextReleaseDate,
          source: 'book',
          sourceId: book.id,
          memo: `現在の所持巻数: ${book.ownedVolume}巻`
        });
        renderBooksTab();
        showToast(
          res.created
            ? `「${book.title}」の次回販売日をタスクへ転送しました`
            : `「${book.title}」の発売タスクを更新しました`,
          '確認する',
          () => navigateToTaskDate(res.date)
        );
      } else {
        uiState.transferContext = { type: 'book-single', id: book.id };
        $('#modal-transfer-title').textContent = '次回販売日をタスクへ転送';
        $('#transfer-desc').textContent = `「${book.title}」の次回販売日が未設定です。販売日を入力してタスク管理タブへ登録します。`;
        $('#transfer-date-input').value = todayStr();
        $('#transfer-title-group').hidden = false;
        $('#transfer-title-input').required = true;
        $('#transfer-title-input').value = defaultTitle;
        openModal('modal-transfer');
      }
    }
  });

  $('#book-list').addEventListener('change', (e) => {
    const card = e.target.closest('[data-book-id]');
    if (!card) return;
    const book = appData.books.find((b) => b.id === card.dataset.bookId);
    if (!book) return;

    if (e.target.classList.contains('book-vol-direct')) {
      book.ownedVolume = clampInt(e.target.value, 0, 9999);
      e.target.value = String(book.ownedVolume);
      book.updatedAt = new Date().toISOString();
      saveData();
    } else if (e.target.classList.contains('book-prev-date')) {
      book.prevReleaseDate = e.target.value;
      book.updatedAt = new Date().toISOString();
      saveData();
      showToast('前回発売日を保存しました');
    } else if (e.target.classList.contains('book-next-date')) {
      book.nextReleaseDate = e.target.value;
      book.updatedAt = new Date().toISOString();
      saveData();
      renderBooksTab();
    }
  });

  // --- Event Listeners: Transfer Modal Submit ---
  $('#form-transfer').addEventListener('submit', (e) => {
    e.preventDefault();
    const ctx = uiState.transferContext;
    if (!ctx) return;
    const date = $('#transfer-date-input').value;
    if (!date) return;

    const now = new Date().toISOString();

    if (ctx.type === 'supply-single') {
      const item = appData.supplies.find((s) => s.id === ctx.id);
      if (item) {
        item.nextPurchaseDate = date;
        item.updatedAt = now;
        const title = $('#transfer-title-input').value.trim() || `【購入】${item.name}`;
        transferToTask({
          title,
          date,
          source: 'supply',
          sourceId: item.id,
          memo: `現在ストック: ${item.quantity}${item.unit}`
        });
        saveData();
        closeModal('modal-transfer');
        renderSuppliesTab();
        showToast(
          `「${item.name}」を${formatShortDate(date)}のタスクへ転送しました`,
          '確認する',
          () => navigateToTaskDate(date)
        );
      }
    } else if (ctx.type === 'supply-batch') {
      const items = appData.supplies.filter((s) => ctx.ids.includes(s.id));
      let jumpDate = date;
      for (const item of items) {
        if (!item.nextPurchaseDate) {
          item.nextPurchaseDate = date;
          item.updatedAt = now;
        }
        const targetDate = item.nextPurchaseDate || date;
        jumpDate = targetDate;
        transferToTask({
          title: `【購入】${item.name}`,
          date: targetDate,
          source: 'supply',
          sourceId: item.id,
          memo: `現在ストック: ${item.quantity}${item.unit}`
        });
      }
      uiState.selectedSupplyIds.clear();
      saveData();
      closeModal('modal-transfer');
      renderSuppliesTab();
      showToast(
        `${items.length}件の日用品をタスク管理タブへ転送しました`,
        '確認する',
        () => navigateToTaskDate(jumpDate)
      );
    } else if (ctx.type === 'book-single') {
      const book = appData.books.find((b) => b.id === ctx.id);
      if (book) {
        book.nextReleaseDate = date;
        book.updatedAt = now;
        const title =
          $('#transfer-title-input').value.trim() ||
          `【書籍発売】${book.title} 第${book.ownedVolume + 1}巻`;
        transferToTask({
          title,
          date,
          source: 'book',
          sourceId: book.id,
          memo: `現在の所持巻数: ${book.ownedVolume}巻`
        });
        saveData();
        closeModal('modal-transfer');
        renderBooksTab();
        showToast(
          `「${book.title}」の次回販売日をタスクへ転送しました`,
          '確認する',
          () => navigateToTaskDate(date)
        );
      }
    }

    uiState.transferContext = null;
  });

  // --- Event Listeners: Backup & Restore ---
  function refreshBackupSummary() {
    $('#stat-tasks').textContent = String(appData.tasks.length);
    $('#stat-supplies').textContent = String(appData.supplies.length);
    $('#stat-books').textContent = String(appData.books.length);
    $('#last-backup-label').textContent = formatTimestamp(appData.lastBackupAt);
  }

  $('#btn-open-backup').addEventListener('click', () => {
    refreshBackupSummary();
    openModal('modal-backup');
  });

  $('#btn-export-json').addEventListener('click', () => {
    appData.lastBackupAt = new Date().toISOString();
    saveData();
    refreshBackupSummary();

    const payload = JSON.stringify(appData, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kurashi-techo-backup-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('バックアップJSONをダウンロードしました');
  });

  $('#input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.supplies) || !Array.isArray(parsed.books)) {
        throw new Error('Invalid backup structure');
      }

      const incoming = normalizeData(parsed);
      const mode = document.querySelector('input[name="import-mode"]:checked')?.value || 'replace';

      if (mode === 'replace') {
        if (!window.confirm('現在のデータをバックアップ内容で上書き復元しますか？')) {
          e.target.value = '';
          return;
        }
        appData = incoming;
      } else {
        const mergeById = (existingArr, incomingArr) => {
          const map = new Map(existingArr.map((item) => [item.id, item]));
          for (const item of incomingArr) {
            map.set(item.id, item);
          }
          return Array.from(map.values());
        };
        appData.tasks = mergeById(appData.tasks, incoming.tasks);
        appData.supplies = mergeById(appData.supplies, incoming.supplies);
        appData.books = mergeById(appData.books, incoming.books);
      }

      saveData();
      refreshBackupSummary();
      renderCurrentTab();
      showToast('バックアップからデータを復元しました');
    } catch {
      window.alert('ファイルの読み込みに失敗しました。正しいバックアップJSONファイルを選択してください。');
    } finally {
      e.target.value = '';
    }
  });

  $('#btn-load-sample').addEventListener('click', () => {
    const today = todayStr();
    const dt = parseYMD(today);
    const addDays = (offset) => {
      const copy = new Date(dt.getTime());
      copy.setDate(copy.getDate() + offset);
      return formatDateYMD(copy.getFullYear(), copy.getMonth() + 1, copy.getDate());
    };
    const now = new Date().toISOString();

    const sampleSupplyId = createId('sup');
    const sampleBookId = createId('bok');

    appData.supplies.push(
      {
        id: sampleSupplyId,
        name: '洗濯洗剤（詰め替え）',
        quantity: 1,
        unit: '袋',
        lastPurchaseDate: addDays(-20),
        nextPurchaseDate: addDays(3),
        createdAt: now,
        updatedAt: now
      },
      {
        id: createId('sup'),
        name: 'トイレットペーパー',
        quantity: 6,
        unit: 'ロール',
        lastPurchaseDate: addDays(-10),
        nextPurchaseDate: '',
        createdAt: now,
        updatedAt: now
      }
    );

    appData.books.push({
      id: sampleBookId,
      title: 'サンプルコミック',
      ownedVolume: 12,
      prevReleaseDate: addDays(-90),
      nextReleaseDate: addDays(7),
      createdAt: now,
      updatedAt: now
    });

    appData.tasks.push(
      {
        id: createId('tsk'),
        title: '燃えるゴミ出し',
        date: today,
        memo: '朝8時までに',
        source: 'general',
        sourceId: null,
        done: false,
        createdAt: now,
        updatedAt: now
      },
      {
        id: createId('tsk'),
        title: '【購入】洗濯洗剤（詰め替え）',
        date: addDays(3),
        memo: '現在ストック: 1袋',
        source: 'supply',
        sourceId: sampleSupplyId,
        done: false,
        createdAt: now,
        updatedAt: now
      },
      {
        id: createId('tsk'),
        title: '【書籍発売】サンプルコミック 第13巻',
        date: addDays(7),
        memo: '現在の所持巻数: 12巻',
        source: 'book',
        sourceId: sampleBookId,
        done: false,
        createdAt: now,
        updatedAt: now
      }
    );

    saveData();
    refreshBackupSummary();
    renderCurrentTab();
    showToast('サンプルデータを追加しました');
  });

  $('#btn-reset-all').addEventListener('click', () => {
    if (!window.confirm('タスク・日用品・書籍のすべてのデータを削除しますか？この操作は元に戻せません。')) {
      return;
    }
    appData = createEmptyData();
    uiState.selectedSupplyIds.clear();
    saveData();
    refreshBackupSummary();
    renderCurrentTab();
    showToast('全データを初期化しました');
  });

  // --- Register Service Worker (when served over HTTP/HTTPS) ---
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Initial render
  renderCurrentTab();
})();
