(() => {
  'use strict';

  const TOKEN_KEY = 'noteflow_jwt_v1';
  const RECENT_KEY = 'noteflow_recent_v1';
  const PRESET_CATEGORIES = ['personal', 'working', 'travel', 'meeting', 'journal', 'books'];

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || null,
    user: null,
    nav: 'home', // home | notes | category | favorites | trash | checklist | calendar
    category: 'all',
    tag: '',
    search: '',
    startDate: '',
    endDate: '',
    sort: 'updated',
    notes: [],
    stats: null,
    checklists: [],
    events: [],
    modalTags: [],
    clModalItems: [],
    activeDetailNote: null,
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    selectedCalDate: '',
    firedReminders: new Set(),
    reminderTimer: null,
    searchTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  function toast(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    $('toastStack').appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
    );
  }

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function sanitizeRichHtml(rawHtml) {
    const allowed = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'MARK', 'UL', 'OL', 'LI', 'BR', 'P', 'DIV', 'SPAN']);
    const tpl = document.createElement('template');
    tpl.innerHTML = String(rawHtml || '');
    const clean = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent);
      if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();
      if (!allowed.has(node.tagName)) {
        const frag = document.createDocumentFragment();
        node.childNodes.forEach((c) => frag.appendChild(clean(c)));
        return frag;
      }
      const el = document.createElement(node.tagName.toLowerCase());
      node.childNodes.forEach((c) => el.appendChild(clean(c)));
      return el;
    };
    const out = document.createElement('div');
    tpl.content.childNodes.forEach((c) => out.appendChild(clean(c)));
    return out.innerHTML;
  }

  function stripHtml(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    return (tpl.content.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function authHeaders() {
    return {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
    };
  }

  // --- Auth & Boot ---
  let activeResetToken = '';

  function showAuth(mode = 'login') {
    $('authView').classList.remove('hidden');
    $('appView').classList.add('hidden');
    $('loginForm').classList.toggle('hidden', mode !== 'login');
    $('signupForm').classList.toggle('hidden', mode !== 'signup');
    $('forgotForm').classList.toggle('hidden', mode !== 'forgot');
    $('resetForm').classList.toggle('hidden', mode !== 'reset');
    $('loginError').classList.add('hidden');
    $('signupError').classList.add('hidden');
    $('forgotError').classList.add('hidden');
    $('resetError').classList.add('hidden');
  }

  function renderAvatar() {
    if (!state.user) return;
    const initials = state.user.fullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');
    const av = state.user.avatar || '';
    $('userAvatarInitials').textContent = initials;
    $('pmAvatarInitials').textContent = initials;
    $('userAvatarImg').classList.toggle('hidden', !av);
    $('userAvatarInitials').classList.toggle('hidden', Boolean(av));
    $('pmAvatarImg').classList.toggle('hidden', !av);
    $('pmAvatarInitials').classList.toggle('hidden', Boolean(av));
    $('removePhotoBtn').classList.toggle('hidden', !av);
    if (av) {
      $('userAvatarImg').src = av;
      $('pmAvatarImg').src = av;
    }
  }

  function showApp() {
    $('authView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    if (state.user) {
      const first = state.user.fullName.split(/\s+/)[0] || state.user.fullName;
      $('userName').textContent = state.user.fullName;
      $('pmName').textContent = state.user.fullName;
      $('welcomeTitle').textContent = `Hi, ${first}! 👋`;
      renderAvatar();
    }
    refreshAll();
  }

  function logout(msg = 'Signed out.') {
    state.token = null;
    state.user = null;
    localStorage.removeItem(TOKEN_KEY);
    if (msg) toast(msg);
    showAuth('login');
  }

  async function boot() {
    const params = new URLSearchParams(window.location.search);
    const resetToken = params.get('resetToken');

    if (resetToken) {
      activeResetToken = resetToken;
      window.history.replaceState({}, '', window.location.pathname);
      showAuth('reset');
      return;
    }

    if (!state.token) return showAuth('login');
    try {
      const r = await fetch('/api/auth/me', { headers: authHeaders() });
      if (!r.ok) return logout('');
      const d = await r.json();
      state.user = d.user;
      showApp();
    } catch {
      showAuth('login');
    }
  }

  async function refreshAll() {
    await Promise.all([fetchNotes(), fetchChecklists(), fetchEvents()]);
  }

  // --- Navigation ---
  function setNav(nav, category = 'all') {
    state.nav = nav;
    state.category = nav === 'category' ? category : 'all';
    // Clear stale filters when switching to Trash so trashed notes are always visible!
    if (nav === 'trash') {
      state.search = '';
      state.tag = '';
      state.startDate = '';
      state.endDate = '';
      $('searchInput').value = '';
      $('filterStartDate').value = '';
      $('filterEndDate').value = '';
      $('clearSearchBtn').classList.add('hidden');
    }
    $('sidebar').classList.remove('open');
    $('sidebarBackdrop').classList.add('hidden');

    document.querySelectorAll('.sb-link[data-nav]').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === nav);
    });
    document.querySelectorAll('.sb-sub-item').forEach((b) => {
      b.classList.toggle('active', nav === 'category' && b.dataset.cat === category);
    });

    const showNotes = ['home', 'notes', 'category', 'trash'].includes(nav);
    $('welcomeSection').classList.toggle('hidden', nav !== 'home');
    $('homeExtras').classList.toggle('hidden', nav !== 'home');
    $('panelNotes').classList.toggle('active', showNotes);
    $('panelFavorites').classList.toggle('active', nav === 'favorites');
    $('panelRecent').classList.toggle('active', nav === 'recent');
    $('panelChecklist').classList.toggle('active', nav === 'checklist');
    $('panelCalendar').classList.toggle('active', nav === 'calendar');

    const headings = {
      home: 'Your Notes',
      notes: 'All Notes',
      trash: 'Trash',
      category: category.charAt(0).toUpperCase() + category.slice(1),
    };
    if (headings[nav]) $('sectionHeading').textContent = headings[nav];

    if (showNotes) fetchNotes();
    if (nav === 'favorites') renderFavorites();
    if (nav === 'recent') renderRecent();
    if (nav === 'checklist') renderChecklists();
    if (nav === 'calendar') renderCalendar();
  }

  function renderCategoryTree() {
    const cats = new Set(PRESET_CATEGORIES);
    const addClean = (c) => {
      const clean = String(c || '').trim().toLowerCase();
      if (clean && !/^\d+$/.test(clean) && clean !== 'other') cats.add(clean);
    };
    if (state.stats && state.stats.categories) {
      Object.keys(state.stats.categories).forEach(addClean);
    }
    state.checklists.forEach((c) => addClean(c.category));
    state.events.forEach((e) => addClean(e.category));
    const list = $('catSubList');
    list.innerHTML = '';
    Array.from(cats).forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sb-sub-item ${state.nav === 'category' && state.category === c ? 'active' : ''}`;
      btn.dataset.cat = c;
      btn.textContent = c;
      btn.addEventListener('click', () => setNav('category', c));
      list.appendChild(btn);
    });
  }

  // --- Recently Viewed Tracker ---
  function getRecentItems() {
    try {
      const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function recordRecent(type, id, title, subtitle = '') {
    const items = getRecentItems().filter((x) => !(x.type === type && x.id === id));
    items.unshift({ type, id, title, subtitle, viewedAt: new Date().toISOString() });
    const trimmed = items.slice(0, 20);
    localStorage.setItem(RECENT_KEY, JSON.stringify(trimmed));
    $('sbCountRecent').textContent = trimmed.length;
  }

  function renderRecent() {
    const items = getRecentItems();
    $('sbCountRecent').textContent = items.length;
    const list = $('recentList');
    list.innerHTML = '';
    $('recentEmpty').classList.toggle('hidden', items.length > 0);
    items.forEach((it) => {
      const card = document.createElement('div');
      card.className = 'uni-card';
      card.innerHTML = `
        <div class="uni-top">
          <span class="uni-type-pill ${it.type}">${escapeHtml(it.type)}</span>
          <span class="uni-sub">${fmtDate(it.viewedAt)}</span>
        </div>
        <h4 class="uni-title">${escapeHtml(it.title)}</h4>
        <div class="uni-sub">${escapeHtml(it.subtitle || 'Click to reopen')}</div>
      `;
      card.addEventListener('click', async () => {
        if (it.type === 'note') {
          const r = await fetch(`/api/notes/${it.id}`, { headers: authHeaders() });
          if (r.ok) openDetailModal(await r.json());
          else toast('This note is no longer available.', 'error');
        } else if (it.type === 'checklist') {
          const cl = state.checklists.find((x) => x.id === it.id);
          if (cl) openChecklistDetailModal(cl);
          else toast('This checklist is no longer available.', 'error');
        } else if (it.type === 'event') {
          const ev = state.events.find((x) => x.id === it.id);
          if (ev) openEventDetailModal(ev);
          else toast('This event is no longer available.', 'error');
        }
      });
      list.appendChild(card);
    });
  }

  // --- Unified Favorites (Pinned Notes + Checklists + Events) ---
  function updateFavBadge() {
    const pNotes = state.stats ? state.stats.pinned : 0;
    const pLists = state.checklists.filter((c) => c.isPinned).length;
    const pEvents = state.events.filter((e) => e.isPinned).length;
    $('sbCountFav').textContent = pNotes + pLists + pEvents;
  }

  async function renderFavorites() {
    const list = $('favoritesList');
    list.innerHTML = '';

    const r = await fetch('/api/notes?pinned=true', { headers: authHeaders() });
    const pinnedNotes = r.ok ? (await r.json()).notes || [] : [];
    const pinnedLists = state.checklists.filter((c) => c.isPinned);
    const pinnedEvents = state.events.filter((e) => e.isPinned);

    const total = pinnedNotes.length + pinnedLists.length + pinnedEvents.length;
    $('sbCountFav').textContent = total;
    $('favoritesEmpty').classList.toggle('hidden', total > 0);

    pinnedNotes.forEach((n) => {
      const card = document.createElement('div');
      card.className = 'uni-card';
      card.innerHTML = `
        <div class="uni-top">
          <span class="uni-type-pill">Note</span>
          <button type="button" class="pin-btn active" title="Unpin">★</button>
        </div>
        <h4 class="uni-title">${escapeHtml(n.title)}</h4>
        <div class="uni-sub">${fmtDate(n.noteDate || n.updatedAt)} · ${escapeHtml(n.category)}</div>
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        openDetailModal(n);
      });
      card.querySelector('.pin-btn').addEventListener('click', async () => {
        await togglePin(n);
        renderFavorites();
      });
      list.appendChild(card);
    });

    pinnedLists.forEach((c) => {
      const done = c.items.filter((i) => i.done).length;
      const card = document.createElement('div');
      card.className = 'uni-card';
      card.innerHTML = `
        <div class="uni-top">
          <span class="uni-type-pill checklist">Checklist</span>
          <button type="button" class="pin-btn active" title="Unpin">★</button>
        </div>
        <h4 class="uni-title">${escapeHtml(c.title)}</h4>
        <div class="uni-sub">${done}/${c.items.length} done · ${escapeHtml(c.category)}</div>
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        openChecklistDetailModal(c);
      });
      card.querySelector('.pin-btn').addEventListener('click', async () => {
        await fetch(`/api/checklists/${c.id}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ isPinned: false }),
        });
        await fetchChecklists();
        renderFavorites();
      });
      list.appendChild(card);
    });

    pinnedEvents.forEach((ev) => {
      const card = document.createElement('div');
      card.className = 'uni-card';
      card.innerHTML = `
        <div class="uni-top">
          <span class="uni-type-pill event">Event</span>
          <button type="button" class="pin-btn active" title="Unpin">★</button>
        </div>
        <h4 class="uni-title">${escapeHtml(ev.title)}</h4>
        <div class="uni-sub">${fmtDate(ev.date)}${ev.time ? ' · ' + escapeHtml(ev.time) : ''}</div>
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        openEventDetailModal(ev);
      });
      card.querySelector('.pin-btn').addEventListener('click', async () => {
        await fetch(`/api/events/${ev.id}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ isPinned: false }),
        });
        await fetchEvents();
        renderFavorites();
      });
      list.appendChild(card);
    });
  }

  // --- Alarm Sound (Web Audio Chime) ---
  function playReminderChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.62);
    } catch {
      // Autoplay policies may block audio until user interacts
    }
  }

  // --- Notes ---
  async function fetchNotes() {
    const params = new URLSearchParams();
    if (state.nav === 'category' && state.category !== 'all') params.set('category', state.category);
    if (state.nav === 'favorites') params.set('pinned', 'true');
    if (state.nav === 'trash') params.set('trashed', 'true');
    if (state.tag) params.set('tag', state.tag);
    if (state.search) params.set('search', state.search);
    if (state.startDate) params.set('startDate', state.startDate);
    if (state.endDate) params.set('endDate', state.endDate);
    params.set('sort', state.sort);

    const res = await fetch(`/api/notes?${params.toString()}`, { headers: authHeaders() });
    if (res.status === 401) return logout('Session expired.');
    const data = await res.json();
    state.notes = data.notes || [];
    state.stats = data.stats || null;

    if (state.stats) {
      $('sbCountNotes').textContent = state.stats.total;
      $('sbCountTrash').textContent = state.stats.trashed || 0;
      $('sbCountRecent').textContent = getRecentItems().length;
      updateFavBadge();
      renderCategoryTree();
    }

    const activeTag = $('activeFilterTag');
    activeTag.classList.toggle('hidden', !state.tag);
    activeTag.textContent = state.tag ? `#${state.tag} ×` : '';

    $('clearFiltersBtn').classList.toggle(
      'hidden',
      !state.startDate && !state.endDate && !state.tag && !state.search
    );

    renderNotes();
  }

  let activeDetailChecklist = null;
  let activeDetailEvent = null;

  function openChecklistDetailModal(list) {
    activeDetailChecklist = list;
    recordRecent('checklist', list.id, list.title, `${list.items.filter((i) => i.done).length}/${list.items.length} done`);
    const updateHeaderProgress = (items) => {
      const doneCount = items.filter((i) => i.done).length;
      $('clDetailProgress').textContent = `✓ ${doneCount}/${items.length} done`;
    };

    $('clDetailTitle').textContent = list.title;
    $('clDetailCat').textContent = list.category || 'working';
    updateHeaderProgress(list.items);
    $('clDetailPinBtn').classList.toggle('active', Boolean(list.isPinned));

    const wrap = $('clDetailItems');
    wrap.innerHTML = '';
    if (!list.items.length) {
      wrap.innerHTML = '<p class="muted-empty">No checklist items yet.</p>';
    } else {
      list.items.forEach((it) => {
        const lbl = document.createElement('label');
        lbl.className = `ro-item ${it.done ? 'done' : ''}`;
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(it.done);
        const textSpan = document.createElement('span');
        textSpan.textContent = it.text;

        cb.addEventListener('change', async () => {
          const updatedItems = activeDetailChecklist.items.map((x) =>
            x.id === it.id ? { ...x, done: cb.checked } : x
          );
          const r = await fetch(`/api/checklists/${activeDetailChecklist.id}`, {
            method: 'PUT',
            headers: authHeaders(),
            body: JSON.stringify({ items: updatedItems }),
          });
          if (!r.ok) {
            cb.checked = !cb.checked;
            toast('Could not update checklist item.', 'error');
            return;
          }
          const saved = await r.json();
          activeDetailChecklist = saved;
          lbl.classList.toggle('done', cb.checked);
          updateHeaderProgress(saved.items);
          // Synchronize across Checklists, Home preview, Category view, and Favorites!
          await fetchChecklists();
          if (state.nav === 'favorites') renderFavorites();
          if (state.nav === 'category') renderCategoryExtras();
        });

        lbl.append(cb, textSpan);
        wrap.appendChild(lbl);
      });
    }
    $('clDetailModal').classList.remove('hidden');
  }

  function openEventDetailModal(ev) {
    activeDetailEvent = ev;
    recordRecent('event', ev.id, ev.title, `${fmtDate(ev.date)}${ev.time ? ' · ' + ev.time : ''}`);
    $('evDetailTitle').textContent = ev.title;
    $('evDetailCat').textContent = ev.category || 'personal';
    $('evDetailDate').textContent = fmtDate(ev.date);
    $('evDetailPinBtn').classList.toggle('active', Boolean(ev.isPinned));

    const offsetMap = { 10: '10 minutes before', 30: '30 minutes before', 60: '1 hour before', 1440: '1 day before' };
    const reminderLine = ev.reminderEnabled
      ? ev.reminderOffsetMinutes === 0 && ev.reminderDate
        ? `Custom: ${fmtDate(ev.reminderDate)}${ev.reminderTime ? ' at ' + ev.reminderTime : ''}`
        : offsetMap[ev.reminderOffsetMinutes] || 'Enabled'
      : 'Off';

    $('evDetailBody').innerHTML = `
      <p class="ev-detail-line"><strong>Title:</strong> ${escapeHtml(ev.title)}</p>
      <p class="ev-detail-line"><strong>Category:</strong> ${escapeHtml(ev.category || 'personal')}</p>
      <p class="ev-detail-line"><strong>Date:</strong> ${fmtDate(ev.date)}</p>
      <p class="ev-detail-line"><strong>Time:</strong> ${ev.time ? escapeHtml(ev.time) : 'All day'}</p>
      <p class="ev-detail-line"><strong>Reminder:</strong> ${escapeHtml(reminderLine)}</p>
      ${ev.reminderEnabled ? `<p class="ev-detail-line"><strong>Alarm Sound:</strong> ${ev.reminderSound !== false ? 'On' : 'Off'}</p>` : ''}
      <div class="ev-detail-desc"><strong>Description:</strong><br/>${ev.notes ? escapeHtml(ev.notes) : '<em>No description added.</em>'}</div>
    `;
    $('evDetailModal').classList.remove('hidden');
  }

  function renderCategoryExtras() {
    const isCat = state.nav === 'category' && state.category && state.category !== 'all';
    const wrap = $('categoryExtras');
    wrap.classList.toggle('hidden', !isCat);
    if (!isCat) return;

    const matchingLists = state.checklists.filter((c) => (c.category || '').toLowerCase() === state.category);
    const matchingEvents = state.events.filter((e) => (e.category || 'personal').toLowerCase() === state.category);

    $('catChecklistsWrap').classList.toggle('hidden', !matchingLists.length);
    const clGrid = $('catChecklistsGrid');
    clGrid.innerHTML = '';
    matchingLists.forEach((l) => clGrid.appendChild(buildChecklistCard(l)));

    $('catEventsWrap').classList.toggle('hidden', !matchingEvents.length);
    const evList = $('catEventsList');
    evList.innerHTML = '';
    matchingEvents.forEach((ev) => evList.appendChild(buildEventRow(ev, true)));
  }

  function renderNotes() {
    const grid = $('notesGrid');
    grid.innerHTML = '';
    const isTrash = state.nav === 'trash';
    renderCategoryExtras();

    if (!state.notes.length) {
      const hasCatExtras =
        state.nav === 'category' &&
        (state.checklists.some((c) => (c.category || '').toLowerCase() === state.category) ||
          state.events.some((e) => (e.category || 'personal').toLowerCase() === state.category));
      $('notesEmpty').classList.toggle('hidden', hasCatExtras);
      if (isTrash) {
        $('notesEmptyTitle').textContent = 'Trash is empty';
        $('notesEmptySub').textContent = 'Deleted notes will appear here so you can restore or delete them permanently.';
      } else if (!state.search && !state.tag && !state.startDate && !state.endDate && state.nav === 'home') {
        $('notesEmptyTitle').textContent = 'Welcome to NoteFlow!';
        $('notesEmptySub').textContent = 'Your workspace is clean and ready. Click "+ New Note" whenever you are ready to write.';
      } else {
        $('notesEmptyTitle').textContent = 'No notes match this view';
        $('notesEmptySub').textContent = 'Create a note or clear your filters to see everything.';
      }
      $('emptyAddNoteBtn').classList.toggle('hidden', isTrash);
      return;
    }

    $('notesEmpty').classList.add('hidden');
    state.notes.forEach((n) => {
      const card = document.createElement('article');
      card.className = `note-card ${n.isPinned ? 'pinned' : ''}`;
      const tagsHtml = (n.tags || [])
        .map((t) => `<span class="tag-chip" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</span>`)
        .join('');

      card.innerHTML = `
        <div class="card-head">
          <div>
            <h3 class="card-title">${escapeHtml(n.title)}</h3>
            <span class="card-date">${fmtDate(n.noteDate || n.updatedAt)} · ${escapeHtml(n.category)}</span>
          </div>
          ${isTrash ? '' : `<button type="button" class="pin-btn ${n.isPinned ? 'active' : ''}" title="Favorite">★</button>`}
        </div>
        <div class="card-body">${sanitizeRichHtml(n.content || 'No additional text.')}</div>
        <div class="card-foot">
          <div class="card-tags">${tagsHtml}</div>
          <div class="card-actions">
            ${
              isTrash
                ? `<button type="button" class="act-btn restore-btn">Restore</button><button type="button" class="act-btn del del-perm-btn">Delete Forever</button>`
                : `<button type="button" class="act-btn edit-btn">Edit</button><button type="button" class="act-btn del del-btn">Trash</button>`
            }
          </div>
        </div>
      `;

      if (!isTrash) {
        card.addEventListener('click', (e) => {
          if (e.target.closest('button') || e.target.closest('.tag-chip')) return;
          openDetailModal(n);
        });
        card.querySelector('.pin-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          togglePin(n);
        });
        card.querySelector('.edit-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          openNoteModal(n);
        });
        card.querySelector('.del-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          deleteNote(n.id, false);
        });
        card.querySelectorAll('.tag-chip').forEach((chip) => {
          chip.addEventListener('click', (e) => {
            e.stopPropagation();
            state.tag = state.tag === chip.dataset.tag ? '' : chip.dataset.tag;
            fetchNotes();
          });
        });
      } else {
        card.querySelector('.restore-btn').addEventListener('click', () => restoreNote(n.id));
        card.querySelector('.del-perm-btn').addEventListener('click', () => deleteNote(n.id, true));
      }

      grid.appendChild(card);
    });
  }

  async function togglePin(note) {
    const res = await fetch(`/api/notes/${note.id}`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ isPinned: !note.isPinned }),
    });
    if (res.ok) {
      toast(note.isPinned ? 'Removed from Favorites.' : 'Added to Favorites!', 'success');
      fetchNotes();
    }
  }

  async function restoreNote(id) {
    const res = await fetch(`/api/notes/${id}/restore`, { method: 'POST', headers: authHeaders() });
    if (res.ok) {
      toast('Note restored!', 'success');
      fetchNotes();
    }
  }

  async function deleteNote(id, permanent = false) {
    const res = await fetch(`/api/notes/${id}${permanent ? '?permanent=true' : ''}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok) {
      toast(permanent ? 'Deleted permanently.' : 'Moved to Trash.', 'success');
      closeNoteModal();
      closeDetailModal();
      fetchNotes();
    }
  }

  // --- Note Modal & Rich Editor ---
  function renderModalTags() {
    const wrap = $('modalTagList');
    wrap.innerHTML = '';
    state.modalTags.forEach((tag) => {
      const span = document.createElement('span');
      span.className = 'modal-tag';
      span.innerHTML = `#${escapeHtml(tag)} <button type="button">×</button>`;
      span.querySelector('button').addEventListener('click', () => {
        state.modalTags = state.modalTags.filter((t) => t !== tag);
        renderModalTags();
      });
      wrap.appendChild(span);
    });
  }

  function addTagFromInput() {
    const raw = $('tagInput').value.trim().toLowerCase().replace(/^#/, '');
    if (raw && !state.modalTags.includes(raw) && state.modalTags.length < 8) {
      state.modalTags.push(raw);
      renderModalTags();
    }
    $('tagInput').value = '';
  }

  function syncCustomCategoryInput() {
    const isOther = $('noteCategory').value === 'other';
    $('customCategoryInput').classList.toggle('hidden', !isOther);
    if (isOther) $('customCategoryInput').focus();
  }

  function openNoteModal(note = null) {
    const isEdit = Boolean(note);
    $('modalTitle').textContent = isEdit ? 'Edit Note' : 'Add Note';
    $('noteId').value = isEdit ? note.id : '';
    $('noteTitle').value = isEdit ? note.title : '';
    $('noteDate').value = isEdit && note.noteDate ? note.noteDate : todayIso();
    $('noteEditor').innerHTML = isEdit ? sanitizeRichHtml(note.content || '') : '';
    if (isEdit && note.category && !PRESET_CATEGORIES.includes(note.category)) {
      $('noteCategory').value = 'other';
      $('customCategoryInput').value = note.category;
    } else {
      $('noteCategory').value = isEdit ? note.category : 'personal';
      $('customCategoryInput').value = '';
    }
    syncCustomCategoryInput();
    $('notePinned').checked = isEdit ? Boolean(note.isPinned) : false;
    state.modalTags = isEdit ? [...(note.tags || [])] : [];
    renderModalTags();
    $('deleteModalBtn').classList.toggle('hidden', !isEdit);
    $('noteError').classList.add('hidden');
    $('noteModal').classList.remove('hidden');
    $('noteTitle').focus();
  }

  function closeNoteModal() {
    $('noteModal').classList.add('hidden');
  }

  function openDetailModal(note) {
    state.activeDetailNote = note;
    recordRecent('note', note.id, note.title, `${fmtDate(note.noteDate || note.updatedAt)} · ${note.category}`);
    $('detailTitle').textContent = note.title;
    $('detailCat').textContent = note.category;
    $('detailDate').textContent = fmtDate(note.noteDate || note.updatedAt);
    $('detailPinBtn').classList.toggle('active', Boolean(note.isPinned));
    $('detailBody').innerHTML = sanitizeRichHtml(note.content || '<em>No content added.</em>');
    $('detailTags').innerHTML = (note.tags || [])
      .map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`)
      .join('');
    $('detailModal').classList.remove('hidden');
  }

  function closeDetailModal() {
    $('detailModal').classList.add('hidden');
    state.activeDetailNote = null;
  }

  function applyFormat(cmd) {
    $('noteEditor').focus();
    if (cmd === 'highlight') {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      const existing = sel.anchorNode?.parentElement?.closest('mark');
      if (existing) {
        existing.replaceWith(...existing.childNodes);
      } else {
        const mark = document.createElement('mark');
        try {
          range.surroundContents(mark);
        } catch {
          mark.appendChild(range.extractContents());
          range.insertNode(mark);
        }
      }
      return;
    }
    document.execCommand(cmd, false, null);
  }

  // --- Checklists ---
  async function fetchChecklists() {
    const r = await fetch('/api/checklists', { headers: authHeaders() });
    if (!r.ok) return;
    const d = await r.json();
    state.checklists = d.checklists || [];
    $('sbCountChecklist').textContent = state.checklists.length;
    updateFavBadge();
    renderChecklists();
  }

  function buildChecklistCard(list) {
    const done = list.items.filter((i) => i.done).length;
    const total = list.items.length;
    const card = document.createElement('div');
    card.className = 'cl-card';
    card.innerHTML = `
      <div class="cl-head">
        <h4>${escapeHtml(list.title)}</h4>
        <div class="card-actions">
          <button type="button" class="act-btn cl-edit">Edit</button>
          <button type="button" class="pin-btn ${list.isPinned ? 'active' : ''}" title="Pin">★</button>
        </div>
      </div>
      <div class="cl-items"></div>
      <div class="cl-foot">
        <span class="cl-cat-badge">${escapeHtml(list.category || 'working')}</span>
        <span class="cl-progress-badge">✓ ${done}/${total}</span>
      </div>
    `;

    const itemsWrap = card.querySelector('.cl-items');
    list.items.forEach((it) => {
      const lbl = document.createElement('label');
      lbl.className = `cl-item-row ${it.done ? 'done' : ''}`;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(it.done);
      cb.addEventListener('change', async () => {
        const updatedItems = list.items.map((x) =>
          x.id === it.id ? { ...x, done: cb.checked } : x
        );
        const r = await fetch(`/api/checklists/${list.id}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ items: updatedItems }),
        });
        if (r.ok) {
          await fetchChecklists();
          if (state.nav === 'favorites') renderFavorites();
          if (state.nav === 'category') renderCategoryExtras();
        }
      });
      const sp = document.createElement('span');
      sp.textContent = it.text;
      lbl.append(cb, sp);
      lbl.addEventListener('click', (e) => e.stopPropagation());
      itemsWrap.appendChild(lbl);
    });

    // Clicking the checklist card opens its full content view (not the edit form)
    card.addEventListener('click', (e) => {
      if (e.target.closest('button') || e.target.closest('label')) return;
      openChecklistDetailModal(list);
    });

    card.querySelector('.cl-edit').addEventListener('click', (e) => {
      e.stopPropagation();
      openChecklistModal(list);
    });
    card.querySelector('.pin-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      const r = await fetch(`/api/checklists/${list.id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ isPinned: !list.isPinned }),
      });
      if (r.ok) {
        await fetchChecklists();
        if (state.nav === 'favorites') renderFavorites();
      }
    });
    return card;
  }

  function renderChecklists() {
    const grid = $('checklistGrid');
    const mini = $('homeChecklistPreview');
    grid.innerHTML = '';
    mini.innerHTML = '';

    if (!state.checklists.length) {
      $('checklistEmpty').classList.remove('hidden');
      mini.innerHTML = '<p class="muted-empty">No checklists yet. Click "Manage all" to add one.</p>';
      return;
    }
    $('checklistEmpty').classList.add('hidden');
    state.checklists.forEach((l) => grid.appendChild(buildChecklistCard(l)));
    state.checklists.slice(0, 2).forEach((l) => mini.appendChild(buildChecklistCard(l)));
  }

  function renderClModalItems() {
    const wrap = $('clModalItems');
    wrap.innerHTML = '';
    state.clModalItems.forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = 'cl-modal-item';
      row.innerHTML = `<span>${escapeHtml(it.text)}</span><button type="button" class="act-btn del">×</button>`;
      row.querySelector('button').addEventListener('click', () => {
        state.clModalItems.splice(idx, 1);
        renderClModalItems();
      });
      wrap.appendChild(row);
    });
  }

  function addClItem() {
    const text = $('clItemInput').value.trim();
    if (!text) return;
    state.clModalItems.push({ id: String(Date.now() + Math.random()), text, done: false });
    $('clItemInput').value = '';
    renderClModalItems();
  }

  function syncClCustomCategory() {
    const isOther = $('clCategory').value === 'other';
    $('clCustomCategoryInput').classList.toggle('hidden', !isOther);
    if (isOther) $('clCustomCategoryInput').focus();
  }

  function openChecklistModal(list = null) {
    const isEdit = Boolean(list);
    if (isEdit) {
      recordRecent('checklist', list.id, list.title, `${list.items.filter((i) => i.done).length}/${list.items.length} done`);
    }
    $('clModalTitle').textContent = isEdit ? 'Edit Checklist' : 'New Checklist';
    $('clId').value = isEdit ? list.id : '';
    $('clTitle').value = isEdit ? list.title : '';
    const cat = isEdit ? (list.category || 'working').toLowerCase() : 'working';
    if (PRESET_CATEGORIES.includes(cat)) {
      $('clCategory').value = cat;
      $('clCustomCategoryInput').value = '';
    } else {
      $('clCategory').value = 'other';
      $('clCustomCategoryInput').value = cat;
    }
    syncClCustomCategory();
    $('clPinned').checked = isEdit ? Boolean(list.isPinned) : false;
    state.clModalItems = isEdit ? list.items.map((x) => ({ ...x })) : [];
    renderClModalItems();
    $('deleteClModalBtn').classList.toggle('hidden', !isEdit);
    $('checklistModal').classList.remove('hidden');
    $('clTitle').focus();
  }

  // --- Calendar & Reminders ---
  async function fetchEvents() {
    const r = await fetch('/api/events', { headers: authHeaders() });
    if (!r.ok) return;
    const d = await r.json();
    state.events = d.events || [];
    updateUpcomingAlerts();
    renderCalendar();
    renderHomeUpcoming();
    if (!state.reminderTimer) {
      state.reminderTimer = setInterval(checkDueReminders, 30000);
    }
    checkDueReminders();
  }

  function getReminderTriggerMs(ev) {
    if (!ev || !ev.reminderEnabled) return null;
    if (ev.reminderDate) {
      const d = new Date(`${ev.reminderDate}T${ev.reminderTime || '09:00'}:00`);
      return Number.isNaN(d.getTime()) ? null : d.getTime();
    }
    if (ev.date) {
      const ms = new Date(`${ev.date}T${ev.time || '09:00'}:00`).getTime();
      if (Number.isNaN(ms)) return null;
      return ms - (Number(ev.reminderOffsetMinutes) || 0) * 60 * 1000;
    }
    return null;
  }

  function checkDueReminders() {
    const now = Date.now();
    state.events.forEach((ev) => {
      if (!ev.reminderEnabled) return;
      const triggerMs = getReminderTriggerMs(ev);
      if (triggerMs === null || triggerMs > now) return;
      const key = `${ev.id}_${triggerMs}`;
      if (state.firedReminders.has(key)) return;
      state.firedReminders.add(key);

      if (ev.reminderSound !== false) playReminderChime();
      toast(`⏰ Reminder: ${ev.title} (${fmtDate(ev.date)}${ev.time ? ' ' + ev.time : ''})`, 'info');
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(`Reminder: ${ev.title}`, {
          body: `${fmtDate(ev.date)}${ev.time ? ' at ' + ev.time : ''}`,
        });
      }
    });
  }

  function getUpcomingEvents(days = 7) {
    const now = todayIso();
    const limit = new Date();
    limit.setDate(limit.getDate() + days);
    const maxIso = `${limit.getFullYear()}-${String(limit.getMonth() + 1).padStart(2, '0')}-${String(limit.getDate()).padStart(2, '0')}`;
    return state.events.filter((e) => e.date >= now && e.date <= maxIso);
  }

  function updateUpcomingAlerts() {
    const soon = getUpcomingEvents(3);
    const badge = $('sbCountUpcoming');
    const bar = $('reminderAlertBar');
    if (soon.length) {
      badge.textContent = soon.length;
      badge.classList.remove('hidden');
      const first = soon[0];
      $('reminderAlertText').textContent = `Upcoming event: ${first.title} on ${fmtDate(first.date)}${soon.length > 1 ? ` (+${soon.length - 1} more)` : ''}`;
      bar.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
      bar.classList.add('hidden');
    }
  }

  function renderHomeUpcoming() {
    const wrap = $('homeUpcomingList');
    const upcoming = getUpcomingEvents(30).slice(0, 4);
    wrap.innerHTML = '';
    if (!upcoming.length) {
      wrap.innerHTML = '<p class="muted-empty">No upcoming events yet.</p>';
      return;
    }
    upcoming.forEach((ev) => wrap.appendChild(buildEventRow(ev, false)));
  }

  function buildEventRow(ev, showActions = true) {
    const row = document.createElement('div');
    row.className = 'ev-row';
    const hasReminder = Boolean(ev.reminderEnabled);
    const offsetMap = { 10: '10m before', 30: '30m before', 60: '1h before', 1440: '1d before' };
    const reminderText = hasReminder
      ? ev.reminderOffsetMinutes === 0 && ev.reminderDate
        ? ` · Alert ${fmtDate(ev.reminderDate)} ${ev.reminderTime || ''}`
        : ` · Alert ${offsetMap[ev.reminderOffsetMinutes] || 'on'}`
      : '';
    row.innerHTML = `
      <i class="ev-dot ${hasReminder ? 'reminder' : 'event'}"></i>
      <div class="ev-row-info">
        <strong>${escapeHtml(ev.title)}</strong>
        <small>${fmtDate(ev.date)}${escapeHtml(reminderText)}${ev.notes ? ' · ' + escapeHtml(ev.notes) : ''}</small>
      </div>
      ${ev.time ? `<span class="ev-time">${escapeHtml(ev.time)}</span>` : ''}
      ${showActions ? `<button type="button" class="pin-btn ev-pin ${ev.isPinned ? 'active' : ''}" title="Pin to Favorites">★</button><button type="button" class="act-btn ev-edit">Edit</button><button type="button" class="act-btn del ev-del">Delete</button>` : ''}
    `;
    // Clicking the event row opens its full detail view
    row.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      openEventDetailModal(ev);
    });
    if (showActions) {
      row.querySelector('.ev-pin').addEventListener('click', async (e) => {
        e.stopPropagation();
        const r = await fetch(`/api/events/${ev.id}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ isPinned: !ev.isPinned }),
        });
        if (r.ok) {
          toast(ev.isPinned ? 'Event unpinned.' : 'Event pinned to Favorites!', 'success');
          await fetchEvents();
          updateFavBadge();
          if (state.nav === 'favorites') renderFavorites();
        }
      });
      row.querySelector('.ev-edit').addEventListener('click', (e) => {
        e.stopPropagation();
        openEventModal(ev);
      });
      row.querySelector('.ev-del').addEventListener('click', async (e) => {
        e.stopPropagation();
        const r = await fetch(`/api/events/${ev.id}`, { method: 'DELETE', headers: authHeaders() });
        if (r.ok) {
          toast('Event deleted.', 'success');
          await fetchEvents();
          updateFavBadge();
          if (state.nav === 'favorites') renderFavorites();
        }
      });
    }
    return row;
  }

  function renderCalendar() {
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    $('calMonthLabel').textContent = `${monthNames[state.calMonth]} ${state.calYear}`;

    const grid = $('calGrid');
    grid.innerHTML = '';
    const firstDay = new Date(state.calYear, state.calMonth, 1).getDay();
    const daysInMonth = new Date(state.calYear, state.calMonth + 1, 0).getDate();
    const today = todayIso();

    for (let i = 0; i < firstDay; i += 1) {
      const blank = document.createElement('div');
      blank.className = 'cal-cell blank';
      grid.appendChild(blank);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateStr = `${state.calYear}-${String(state.calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayEvents = state.events.filter((e) => e.date === dateStr);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `cal-cell ${dateStr === today ? 'today' : ''} ${dateStr === state.selectedCalDate ? 'selected' : ''}`;
      cell.innerHTML = `
        <span class="cal-num">${day}</span>
        <div class="cal-dots">${dayEvents.slice(0, 3).map((e) => `<i class="ev-dot ${e.reminderDate ? 'reminder' : 'event'}"></i>`).join('')}</div>
      `;
      cell.addEventListener('click', () => {
        state.selectedCalDate = dateStr;
        renderCalendar();
      });
      grid.appendChild(cell);
    }

    const list = $('calEventsList');
    list.innerHTML = '';
    const filtered = state.selectedCalDate
      ? state.events.filter((e) => e.date === state.selectedCalDate)
      : state.events;
    $('calSelectedTitle').textContent = state.selectedCalDate
      ? fmtDate(state.selectedCalDate)
      : 'All Events';
    if (!filtered.length) {
      list.innerHTML = state.selectedCalDate
        ? `<p class="muted-empty">No events on ${fmtDate(state.selectedCalDate)}. Click "+ Add Event" to schedule one.</p>`
        : '<p class="muted-empty">No events saved yet.</p>';
      return;
    }
    filtered.forEach((ev) => list.appendChild(buildEventRow(ev, true)));
  }

  function syncReminderControls() {
    const on = $('evReminderEnabled').checked;
    $('evReminderOptions').classList.toggle('hidden', !on);
    const custom = $('evReminderOffset').value === '0';
    $('evCustomReminderRow').classList.toggle('hidden', !on || !custom);
  }

  function syncEvCustomCategory() {
    const isOther = $('evCategory').value === 'other';
    $('evCustomCategoryInput').classList.toggle('hidden', !isOther);
    if (isOther) $('evCustomCategoryInput').focus();
  }

  function openEventModal(ev = null) {
    const isEdit = Boolean(ev);
    $('evModalTitle').textContent = isEdit ? 'Edit Event' : 'Add Event';
    $('evId').value = isEdit ? ev.id : '';
    $('evTitle').value = isEdit ? ev.title : '';
    const cat = isEdit ? (ev.category || 'personal').toLowerCase() : 'personal';
    if (PRESET_CATEGORIES.includes(cat)) {
      $('evCategory').value = cat;
      $('evCustomCategoryInput').value = '';
    } else {
      $('evCategory').value = 'other';
      $('evCustomCategoryInput').value = cat;
    }
    syncEvCustomCategory();
    $('evDate').value = isEdit ? ev.date : state.selectedCalDate || todayIso();
    $('evTime').value = isEdit ? ev.time || '' : '';
    $('evReminderEnabled').checked = isEdit ? Boolean(ev.reminderEnabled) : false;
    $('evReminderOffset').value = isEdit ? String(ev.reminderOffsetMinutes ?? 30) : '30';
    $('evReminderDate').value = isEdit ? ev.reminderDate || '' : '';
    $('evReminderTime').value = isEdit ? ev.reminderTime || '' : '';
    $('evReminderSound').checked = isEdit ? ev.reminderSound !== false : true;
    $('evPinned').checked = isEdit ? Boolean(ev.isPinned) : false;
    $('evNotes').value = isEdit ? ev.notes || '' : '';
    syncReminderControls();
    $('deleteEvModalBtn').classList.toggle('hidden', !isEdit);
    $('eventModal').classList.remove('hidden');
    $('evTitle').focus();
  }

  // --- Profile Avatar ---
  async function saveAvatar(dataUrl) {
    const r = await fetch('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ avatar: dataUrl }),
    });
    const d = await r.json();
    if (!r.ok) return toast(d.message || 'Could not update photo.', 'error');
    state.user = d.user;
    renderAvatar();
    toast(d.message, 'success');
  }

  // --- Events Binding ---
  function bind() {
    $('toSignupBtn').addEventListener('click', () => showAuth('signup'));
    $('toLoginBtn').addEventListener('click', () => showAuth('login'));
    $('toForgotBtn').addEventListener('click', () => {
      $('forgotEmail').value = $('loginEmail').value.trim();
      $('forgotSuccess').classList.add('hidden');
      showAuth('forgot');
    });
    $('backLoginFromForgotBtn').addEventListener('click', () => showAuth('login'));
    $('backLoginFromResetBtn').addEventListener('click', () => showAuth('login'));
    $('logoutBtn').addEventListener('click', () => logout());
    const toggleMobileSidebar = (open) => {
      $('sidebar').classList.toggle('open', open);
      $('sidebarBackdrop').classList.toggle('hidden', !open);
    };
    $('mobileMenuBtn').addEventListener('click', () => {
      toggleMobileSidebar(!$('sidebar').classList.contains('open'));
    });
    $('sbCloseBtn').addEventListener('click', () => toggleMobileSidebar(false));
    $('sidebarBackdrop').addEventListener('click', () => toggleMobileSidebar(false));

    document.querySelectorAll('.pw-toggle').forEach((b) => {
      b.addEventListener('click', () => {
        const inp = $(b.dataset.target);
        inp.type = inp.type === 'password' ? 'text' : 'password';
        b.textContent = inp.type === 'password' ? 'Show' : 'Hide';
      });
    });

    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('loginError').classList.add('hidden');
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: $('loginEmail').value.trim(), password: $('loginPassword').value }),
      });
      const d = await r.json();
      if (!r.ok) {
        $('loginError').textContent = d.message || 'Login failed.';
        $('loginError').classList.remove('hidden');
        return;
      }
      state.token = d.token;
      state.user = d.user;
      localStorage.setItem(TOKEN_KEY, d.token);
      toast(`Hi, ${d.user.fullName.split(' ')[0]}! Welcome back!`, 'success');
      showApp();
    });

    $('signupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('signupError').classList.add('hidden');
      const r = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: $('signupName').value.trim(),
          email: $('signupEmail').value.trim(),
          password: $('signupPassword').value,
        }),
      });
      const d = await r.json();
      if (!r.ok) {
        $('signupError').textContent = d.message || 'Signup failed.';
        $('signupError').classList.remove('hidden');
        return;
      }
      state.token = d.token;
      state.user = d.user;
      localStorage.setItem(TOKEN_KEY, d.token);
      toast(`Hi, ${d.user.fullName.split(' ')[0]}! Welcome to NoteFlow!`, 'success');
      showApp();
    });

    $('forgotForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('forgotError').classList.add('hidden');
      $('forgotSuccess').classList.add('hidden');
      const email = $('forgotEmail').value.trim();
      const newPassword = $('forgotNewPassword').value;
      const confirmPassword = $('forgotConfirmPassword').value;
      if (!email) {
        $('forgotError').textContent = 'Please enter your email address.';
        $('forgotError').classList.remove('hidden');
        return;
      }
      if (newPassword.length < 6) {
        $('forgotError').textContent = 'New password must be at least 6 characters.';
        $('forgotError').classList.remove('hidden');
        return;
      }
      if (newPassword !== confirmPassword) {
        $('forgotError').textContent = 'Passwords do not match.';
        $('forgotError').classList.remove('hidden');
        return;
      }
      const r = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, newPassword }),
      });
      const d = await r.json();
      if (!r.ok) {
        $('forgotError').textContent = d.message || 'Could not reset password.';
        $('forgotError').classList.remove('hidden');
        return;
      }
      $('forgotNewPassword').value = '';
      $('forgotConfirmPassword').value = '';
      $('loginEmail').value = email;
      toast(d.message, 'success');
      showAuth('login');
    });

    // Delete Account confirmation modal
    const closeDeleteAcctModal = () => {
      $('deleteAccountModal').classList.add('hidden');
      $('deleteConfirmInput').value = '';
      $('confirmDeleteAcctBtn').disabled = true;
      $('deleteAcctError').classList.add('hidden');
    };
    $('openDeleteAccountBtn').addEventListener('click', () => {
      $('profileMenu').classList.add('hidden');
      $('deleteConfirmInput').value = '';
      $('confirmDeleteAcctBtn').disabled = true;
      $('deleteAcctError').classList.add('hidden');
      $('deleteAccountModal').classList.remove('hidden');
      $('deleteConfirmInput').focus();
    });
    $('closeDeleteAcctBtn').addEventListener('click', closeDeleteAcctModal);
    $('cancelDeleteAcctBtn').addEventListener('click', closeDeleteAcctModal);
    $('deleteConfirmInput').addEventListener('input', (e) => {
      $('confirmDeleteAcctBtn').disabled = e.target.value.trim() !== 'DELETE';
    });
    $('deleteAccountForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const confirm = $('deleteConfirmInput').value.trim();
      if (confirm !== 'DELETE') return;
      const r = await fetch('/api/auth/account', {
        method: 'DELETE',
        headers: authHeaders(),
        body: JSON.stringify({ confirm }),
      });
      const d = await r.json();
      if (!r.ok) {
        $('deleteAcctError').textContent = d.message || 'Could not delete account.';
        $('deleteAcctError').classList.remove('hidden');
        return;
      }
      closeDeleteAcctModal();
      localStorage.removeItem(RECENT_KEY);
      logout('Your account and all data have been permanently deleted.');
    });

    $('resetForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('resetError').classList.add('hidden');
      const newPassword = $('resetNewPassword').value;
      if (newPassword !== $('resetConfirmPassword').value) {
        $('resetError').textContent = 'Passwords do not match.';
        $('resetError').classList.remove('hidden');
        return;
      }
      const r = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: activeResetToken, newPassword }),
      });
      const d = await r.json();
      if (!r.ok) {
        $('resetError').textContent = d.message || 'Reset failed.';
        $('resetError').classList.remove('hidden');
        return;
      }
      activeResetToken = '';
      $('resetNewPassword').value = '';
      $('resetConfirmPassword').value = '';
      toast(d.message, 'success');
      showAuth('login');
    });

    // Sidebar nav
    document.querySelectorAll('.sb-link[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => setNav(btn.dataset.nav));
    });
    $('catAccordionBtn').addEventListener('click', () => {
      const list = $('catSubList');
      const closed = list.classList.toggle('hidden');
      $('catChevron').classList.toggle('closed', closed);
    });

    // Quick buttons
    $('sbNewNoteBtn').addEventListener('click', () => openNoteModal());
    $('heroNewNoteBtn').addEventListener('click', () => openNoteModal());
    $('emptyAddNoteBtn').addEventListener('click', () => openNoteModal());
    $('pmNewNoteBtn').addEventListener('click', () => {
      $('profileMenu').classList.add('hidden');
      openNoteModal();
    });
    $('heroNewChecklistBtn').addEventListener('click', () => openChecklistModal());
    $('newChecklistBtn').addEventListener('click', () => openChecklistModal());
    $('emptyAddChecklistBtn').addEventListener('click', () => openChecklistModal());
    $('homeOpenChecklistBtn').addEventListener('click', () => setNav('checklist'));
    $('heroNewEventBtn').addEventListener('click', () => openEventModal());
    $('newEventBtn').addEventListener('click', () => openEventModal());
    $('homeOpenCalBtn').addEventListener('click', () => setNav('calendar'));
    $('openCalendarFromAlert').addEventListener('click', () => setNav('calendar'));

    // Profile menu & interactive circular avatar cropper
    const cropState = {
      img: null,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
      dragging: false,
      startX: 0,
      startY: 0,
    };

    const drawCropCanvas = () => {
      const canvas = $('cropCanvas');
      const ctx = canvas.getContext('2d');
      const size = canvas.width;
      ctx.clearRect(0, 0, size, size);
      if (!cropState.img) return;

      const { naturalWidth: iw, naturalHeight: ih } = cropState.img;
      // Cover scale keeps original proportions intact with zero stretching
      const baseScale = Math.max(size / iw, size / ih);
      const scale = baseScale * cropState.zoom;
      const drawW = iw * scale;
      const drawH = ih * scale;

      // Clamp offset so image always covers the circular frame
      const maxX = Math.max(0, (drawW - size) / 2);
      const maxY = Math.max(0, (drawH - size) / 2);
      cropState.offsetX = Math.max(-maxX, Math.min(maxX, cropState.offsetX));
      cropState.offsetY = Math.max(-maxY, Math.min(maxY, cropState.offsetY));

      const dx = (size - drawW) / 2 + cropState.offsetX;
      const dy = (size - drawH) / 2 + cropState.offsetY;

      ctx.save();
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(cropState.img, dx, dy, drawW, drawH);
      ctx.restore();
    };

    const openCropModal = (dataUrl) => {
      const img = new Image();
      img.onload = () => {
        cropState.img = img;
        cropState.zoom = 1;
        cropState.offsetX = 0;
        cropState.offsetY = 0;
        $('cropZoomSlider').value = '1';
        $('profileMenu').classList.add('hidden');
        $('avatarCropModal').classList.remove('hidden');
        drawCropCanvas();
      };
      img.onerror = () => toast('Could not load that image.', 'error');
      img.src = dataUrl;
    };

    const closeCropModal = () => {
      $('avatarCropModal').classList.add('hidden');
      cropState.img = null;
      cropState.dragging = false;
    };

    const cropCanvas = $('cropCanvas');
    cropCanvas.addEventListener('pointerdown', (e) => {
      if (!cropState.img) return;
      cropState.dragging = true;
      cropState.startX = e.clientX - cropState.offsetX;
      cropState.startY = e.clientY - cropState.offsetY;
      cropCanvas.setPointerCapture(e.pointerId);
    });
    cropCanvas.addEventListener('pointermove', (e) => {
      if (!cropState.dragging) return;
      cropState.offsetX = e.clientX - cropState.startX;
      cropState.offsetY = e.clientY - cropState.startY;
      drawCropCanvas();
    });
    const endDrag = () => {
      cropState.dragging = false;
    };
    cropCanvas.addEventListener('pointerup', endDrag);
    cropCanvas.addEventListener('pointercancel', endDrag);
    cropCanvas.addEventListener('wheel', (e) => {
      if (!cropState.img) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      cropState.zoom = Math.max(1, Math.min(3, Number((cropState.zoom + delta).toFixed(2))));
      $('cropZoomSlider').value = String(cropState.zoom);
      drawCropCanvas();
    }, { passive: false });

    $('cropZoomSlider').addEventListener('input', (e) => {
      cropState.zoom = Number(e.target.value);
      drawCropCanvas();
    });
    $('cropZoomOutBtn').addEventListener('click', () => {
      cropState.zoom = Math.max(1, Number((cropState.zoom - 0.15).toFixed(2)));
      $('cropZoomSlider').value = String(cropState.zoom);
      drawCropCanvas();
    });
    $('cropZoomInBtn').addEventListener('click', () => {
      cropState.zoom = Math.min(3, Number((cropState.zoom + 0.15).toFixed(2)));
      $('cropZoomSlider').value = String(cropState.zoom);
      drawCropCanvas();
    });
    $('cropResetBtn').addEventListener('click', () => {
      cropState.zoom = 1;
      cropState.offsetX = 0;
      cropState.offsetY = 0;
      $('cropZoomSlider').value = '1';
      drawCropCanvas();
    });
    $('cropCancelBtn').addEventListener('click', closeCropModal);
    $('closeCropModalBtn').addEventListener('click', closeCropModal);
    $('cropChangeBtn').addEventListener('click', () => $('avatarFileInput').click());
    $('cropSaveBtn').addEventListener('click', async () => {
      if (!cropState.img) return;
      const out = document.createElement('canvas');
      out.width = 256;
      out.height = 256;
      const octx = out.getContext('2d');
      const scale = Math.max(256 / cropState.img.naturalWidth, 256 / cropState.img.naturalHeight) * cropState.zoom;
      const drawW = cropState.img.naturalWidth * scale;
      const drawH = cropState.img.naturalHeight * scale;
      const ratio = 256 / cropCanvas.width;
      const dx = (256 - drawW) / 2 + cropState.offsetX * ratio;
      const dy = (256 - drawH) / 2 + cropState.offsetY * ratio;
      octx.fillStyle = '#faf9f6';
      octx.fillRect(0, 0, 256, 256);
      octx.drawImage(cropState.img, dx, dy, drawW, drawH);
      const croppedUrl = out.toDataURL('image/jpeg', 0.9);
      closeCropModal();
      await saveAvatar(croppedUrl);
    });

    $('profileTrigger').addEventListener('click', (e) => {
      e.stopPropagation();
      $('profileMenu').classList.toggle('hidden');
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.profile-wrap')) $('profileMenu').classList.add('hidden');
    });
    const pickAvatar = () => $('avatarFileInput').click();
    $('avatarUploadBtn').addEventListener('click', pickAvatar);
    $('uploadPhotoTextBtn').addEventListener('click', pickAvatar);
    $('removePhotoBtn').addEventListener('click', () => saveAvatar(''));
    $('avatarFileInput').addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f || !f.type.startsWith('image/')) {
        return toast('Please select a valid image file.', 'error');
      }
      if (f.size > 5 * 1024 * 1024) return toast('Image must be under 5 MB.', 'error');
      const reader = new FileReader();
      reader.onload = () => openCropModal(reader.result);
      reader.readAsDataURL(f);
      e.target.value = '';
    });

    // Search & Filters
    $('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value.trim();
      $('clearSearchBtn').classList.toggle('hidden', !state.search);
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(fetchNotes, 180);
    });
    $('clearSearchBtn').addEventListener('click', () => {
      state.search = '';
      $('searchInput').value = '';
      $('clearSearchBtn').classList.add('hidden');
      fetchNotes();
    });
    $('filterStartDate').addEventListener('change', (e) => {
      state.startDate = e.target.value;
      fetchNotes();
    });
    $('filterEndDate').addEventListener('change', (e) => {
      state.endDate = e.target.value;
      fetchNotes();
    });
    $('filterTodayBtn').addEventListener('click', () => {
      const t = todayIso();
      state.startDate = t;
      state.endDate = t;
      $('filterStartDate').value = t;
      $('filterEndDate').value = t;
      fetchNotes();
    });
    $('clearFiltersBtn').addEventListener('click', () => {
      state.startDate = '';
      state.endDate = '';
      state.tag = '';
      state.search = '';
      $('filterStartDate').value = '';
      $('filterEndDate').value = '';
      $('searchInput').value = '';
      $('clearSearchBtn').classList.add('hidden');
      fetchNotes();
    });
    $('activeFilterTag').addEventListener('click', () => {
      state.tag = '';
      fetchNotes();
    });
    $('sortSelect').addEventListener('change', (e) => {
      state.sort = e.target.value;
      fetchNotes();
    });

    // Note Modal
    $('closeModalBtn').addEventListener('click', closeNoteModal);
    $('cancelModalBtn').addEventListener('click', closeNoteModal);
    $('noteCategory').addEventListener('change', syncCustomCategoryInput);
    $('addTagBtn').addEventListener('click', addTagFromInput);
    $('tagInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTagFromInput();
      }
    });
    document.querySelectorAll('.fmt-btn').forEach((b) => {
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => applyFormat(b.dataset.cmd));
    });
    $('deleteModalBtn').addEventListener('click', () => deleteNote($('noteId').value, false));
    $('noteForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      addTagFromInput();
      const id = $('noteId').value;
      const title = $('noteTitle').value.trim();
      let category = $('noteCategory').value;
      if (category === 'other') category = $('customCategoryInput').value.trim().toLowerCase();
      if (!title || !category) return;
      const cleanHtml = sanitizeRichHtml($('noteEditor').innerHTML).trim();
      const r = await fetch(id ? `/api/notes/${id}` : '/api/notes', {
        method: id ? 'PUT' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          title,
          content: stripHtml(cleanHtml) ? cleanHtml : '',
          noteDate: $('noteDate').value || todayIso(),
          category,
          tags: state.modalTags,
          isPinned: $('notePinned').checked,
        }),
      });
      if (r.ok) {
        toast(id ? 'Note updated!' : 'Note saved!', 'success');
        closeNoteModal();
        fetchNotes();
      }
    });

    // Detail Modal
    $('closeDetailBtn').addEventListener('click', closeDetailModal);
    $('detailCloseBtn').addEventListener('click', closeDetailModal);
    $('detailEditBtn').addEventListener('click', () => {
      const n = state.activeDetailNote;
      closeDetailModal();
      if (n) openNoteModal(n);
    });
    $('detailDeleteBtn').addEventListener('click', () => {
      if (state.activeDetailNote) deleteNote(state.activeDetailNote.id, false);
    });
    $('detailPinBtn').addEventListener('click', async () => {
      const n = state.activeDetailNote;
      if (!n) return;
      await togglePin(n);
      n.isPinned = !n.isPinned;
      $('detailPinBtn').classList.toggle('active', n.isPinned);
    });

    // Checklist Modal
    $('closeClModalBtn').addEventListener('click', () => $('checklistModal').classList.add('hidden'));
    $('cancelClModalBtn').addEventListener('click', () => $('checklistModal').classList.add('hidden'));
    $('addClItemBtn').addEventListener('click', addClItem);
    $('clItemInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addClItem();
      }
    });
    $('deleteClModalBtn').addEventListener('click', async () => {
      const id = $('clId').value;
      if (!id) return;
      const r = await fetch(`/api/checklists/${id}`, { method: 'DELETE', headers: authHeaders() });
      if (r.ok) {
        $('checklistModal').classList.add('hidden');
        toast('Checklist deleted.', 'success');
        fetchChecklists();
      }
    });
    $('clCategory').addEventListener('change', syncClCustomCategory);
    $('checklistForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      addClItem();
      const id = $('clId').value;
      let category = $('clCategory').value;
      if (category === 'other') {
        category = $('clCustomCategoryInput').value.trim().toLowerCase() || 'personal';
      }
      const r = await fetch(id ? `/api/checklists/${id}` : '/api/checklists', {
        method: id ? 'PUT' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          title: $('clTitle').value.trim(),
          category,
          isPinned: $('clPinned').checked,
          items: state.clModalItems,
        }),
      });
      if (r.ok) {
        $('checklistModal').classList.add('hidden');
        toast(id ? 'Checklist updated!' : 'Checklist created!', 'success');
        fetchChecklists();
      }
    });

    // Calendar & Event Modal
    $('calPrevBtn').addEventListener('click', () => {
      state.calMonth -= 1;
      if (state.calMonth < 0) {
        state.calMonth = 11;
        state.calYear -= 1;
      }
      renderCalendar();
    });
    $('calNextBtn').addEventListener('click', () => {
      state.calMonth += 1;
      if (state.calMonth > 11) {
        state.calMonth = 0;
        state.calYear += 1;
      }
      renderCalendar();
    });
    $('calTodayBtn').addEventListener('click', () => {
      const d = new Date();
      state.calYear = d.getFullYear();
      state.calMonth = d.getMonth();
      state.selectedCalDate = todayIso();
      renderCalendar();
    });
    $('calShowAllBtn').addEventListener('click', () => {
      state.selectedCalDate = '';
      renderCalendar();
    });
    $('closeEvModalBtn').addEventListener('click', () => $('eventModal').classList.add('hidden'));
    $('cancelEvModalBtn').addEventListener('click', () => $('eventModal').classList.add('hidden'));
    $('deleteEvModalBtn').addEventListener('click', async () => {
      const id = $('evId').value;
      if (!id) return;
      const r = await fetch(`/api/events/${id}`, { method: 'DELETE', headers: authHeaders() });
      if (r.ok) {
        $('eventModal').classList.add('hidden');
        toast('Event deleted.', 'success');
        fetchEvents();
      }
    });
    $('evReminderEnabled').addEventListener('change', () => {
      syncReminderControls();
      if ($('evReminderEnabled').checked && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission();
      }
    });
    $('evReminderOffset').addEventListener('change', syncReminderControls);
    $('clearRecentBtn').addEventListener('click', () => {
      localStorage.removeItem(RECENT_KEY);
      renderRecent();
      toast('Recent history cleared.');
    });

    $('evCategory').addEventListener('change', syncEvCustomCategory);

    // Read-Only Checklist & Event Detail Modals
    $('closeClDetailBtn').addEventListener('click', () => $('clDetailModal').classList.add('hidden'));
    $('clDetailCloseBtn').addEventListener('click', () => $('clDetailModal').classList.add('hidden'));
    $('clDetailEditBtn').addEventListener('click', () => {
      const c = activeDetailChecklist;
      $('clDetailModal').classList.add('hidden');
      if (c) openChecklistModal(c);
    });
    $('clDetailPinBtn').addEventListener('click', async () => {
      const c = activeDetailChecklist;
      if (!c) return;
      const r = await fetch(`/api/checklists/${c.id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ isPinned: !c.isPinned }),
      });
      if (r.ok) {
        c.isPinned = !c.isPinned;
        $('clDetailPinBtn').classList.toggle('active', c.isPinned);
        await fetchChecklists();
        if (state.nav === 'favorites') renderFavorites();
      }
    });

    $('closeEvDetailBtn').addEventListener('click', () => $('evDetailModal').classList.add('hidden'));
    $('evDetailCloseBtn').addEventListener('click', () => $('evDetailModal').classList.add('hidden'));
    $('evDetailEditBtn').addEventListener('click', () => {
      const ev = activeDetailEvent;
      $('evDetailModal').classList.add('hidden');
      if (ev) openEventModal(ev);
    });
    $('evDetailPinBtn').addEventListener('click', async () => {
      const ev = activeDetailEvent;
      if (!ev) return;
      const r = await fetch(`/api/events/${ev.id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ isPinned: !ev.isPinned }),
      });
      if (r.ok) {
        ev.isPinned = !ev.isPinned;
        $('evDetailPinBtn').classList.toggle('active', ev.isPinned);
        await fetchEvents();
        updateFavBadge();
        if (state.nav === 'favorites') renderFavorites();
      }
    });

    $('eventForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('evId').value;
      const offsetVal = Number($('evReminderOffset').value);
      let category = $('evCategory').value;
      if (category === 'other') {
        category = $('evCustomCategoryInput').value.trim().toLowerCase() || 'personal';
      }
      const r = await fetch(id ? `/api/events/${id}` : '/api/events', {
        method: id ? 'PUT' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          title: $('evTitle').value.trim(),
          category,
          date: $('evDate').value,
          time: $('evTime').value,
          isPinned: $('evPinned').checked,
          reminderEnabled: $('evReminderEnabled').checked,
          reminderOffsetMinutes: offsetVal,
          reminderDate: offsetVal === 0 ? $('evReminderDate').value : '',
          reminderTime: offsetVal === 0 ? $('evReminderTime').value : '',
          reminderSound: $('evReminderSound').checked,
          notes: $('evNotes').value.trim(),
        }),
      });
      if (r.ok) {
        $('eventModal').classList.add('hidden');
        toast(id ? 'Event updated!' : 'Event saved!', 'success');
        await fetchEvents();
        updateFavBadge();
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        $('searchInput')?.focus();
      } else if (e.key === 'Escape') {
        closeNoteModal();
        closeDetailModal();
        $('checklistModal').classList.add('hidden');
        $('eventModal').classList.add('hidden');
        $('avatarCropModal').classList.add('hidden');
      }
    });
  }

  bind();
  boot();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
})();
