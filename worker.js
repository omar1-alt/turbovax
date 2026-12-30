// Cloudflare Worker v2 لـ Turbovax (طلبات الاشتراك، الباقات الثلاث، القبول/الرفض، وسجل الأيام بالساعة والتاريخ)

const PLANS = {
  basic: { id: 'basic', label: 'الأساسية (300 ج)', price: 300, days: 30 },
  pro:   { id: 'pro',   label: 'المتكاملة / فيسبوك (500 ج)', price: 500, days: 30 },
  vip:   { id: 'vip',   label: 'VIP معرض (950 ج)', price: 950, days: 30 },
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key, Authorization',
};

const MAX_BODY_BYTES = 16384;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function getEgyptDateTime(isoOrDate = new Date()) {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  const dayKey = `${map.year}-${map.month}-${map.day}`;
  const time12 = `${map.hour}:${map.minute}:${map.second} ${map.dayPeriod || ''}`.trim();
  return {
    dayKey,
    time12,
    fullLabel: `${dayKey} — ${time12}`,
    iso: d.toISOString(),
  };
}

function isValidEgPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return /^01[0125][0-9]{8}$/.test(digits);
}

function slugifyStore(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isAuthorized(request, env) {
  if (!env.ADMIN_KEY) return true;
  const key = request.headers.get('X-Admin-Key') || '';
  return key === env.ADMIN_KEY;
}

async function loadState(env) {
  if (!env.SUBS_KV) {
    return { requests: [], dailyLog: {} };
  }
  const raw = await env.SUBS_KV.get('turbovax_admin_state_v1', 'json');
  return raw && typeof raw === 'object'
    ? { requests: Array.isArray(raw.requests) ? raw.requests : [], dailyLog: raw.dailyLog || {} }
    : { requests: [], dailyLog: {} };
}

async function saveState(env, state) {
  if (!env.SUBS_KV) return;
  await env.SUBS_KV.put('turbovax_admin_state_v1', JSON.stringify(state));
}

function buildArchiveByDay(requests, dailyLog) {
  const daysMap = {};
  for (const [dayKey, entries] of Object.entries(dailyLog || {})) {
    daysMap[dayKey] = Array.isArray(entries) ? [...entries] : [];
  }
  for (const r of requests) {
    const dayKey = r.dayKey || (r.createdAt ? r.createdAt.slice(0, 10) : 'unknown');
    if (!daysMap[dayKey]) daysMap[dayKey] = [];
    const idx = daysMap[dayKey].findIndex(e => String(e.id) === String(r.id));
    const entry = {
      id: r.id,
      phone: r.phone,
      storeName: r.storeName,
      storeSlug: r.storeSlug,
      plan: r.plan,
      planLabel: r.planLabel,
      price: r.price,
      days: r.days,
      status: r.status,
      isGift: !!r.isGift,
      expiresAt: r.expiresAt || '',
      createdAtLabel: r.createdAtLabel,
      updatedAtLabel: r.updatedAtLabel || r.createdAtLabel,
      timeOnly: r.timeOnly || '',
    };
    if (idx >= 0) daysMap[dayKey][idx] = entry;
    else daysMap[dayKey].push(entry);
  }
  const sortedDays = Object.keys(daysMap).sort((a, b) => b.localeCompare(a));
  return sortedDays.map(dayKey => {
    const items = daysMap[dayKey].sort((a, b) => b.id - a.id);
    const approvedItems = items.filter(x => x.status === 'approved' || x.status === 'gifted');
    const rejectedItems = items.filter(x => x.status === 'rejected');
    const pendingItems  = items.filter(x => x.status === 'pending');
    const revenue = approvedItems.reduce((sum, x) => sum + (x.isGift ? 0 : (Number(x.price) || 0)), 0);
    return {
      dayKey,
      totalCount: items.length,
      approvedCount: approvedItems.length,
      rejectedCount: rejectedItems.length,
      pendingCount: pendingItems.length,
      revenue,
      items,
    };
  });
}

function renderAdminHtml(plansList) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>لوحة الأدمن المركزي v2 — Turbovax</title>
  <style>
    :root { --bg:#0b0f19; --card:#131826; --card2:#0f172a; --border:#273046; --text:#f8fafc; --muted:#94a3b8; --gold:#eab308; --ok:#22c55e; --bad:#ef4444; --wait:#f59e0b; }
    * { box-sizing:border-box; font-family:system-ui,-apple-system,Tahoma,sans-serif; }
    body { margin:0; background:var(--bg); color:var(--text); padding:16px; }
    .wrap { max-width:1080px; margin:0 auto; }
    .top { display:flex; flex-wrap:wrap; gap:12px; justify-content:space-between; align-items:center; background:var(--card); border:1px solid var(--border); border-radius:16px; padding:16px; margin-bottom:16px; }
    .stats { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; margin-bottom:14px; }
    .stat { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:12px; }
    .stat strong { font-size:1.25rem; display:block; color:#facc15; }
    .plans-row { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:12px; margin-bottom:16px; }
    .plan-card { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:14px; }
    .plan-card strong { font-size:1.05rem; color:#facc15; }
    .tabs { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px; }
    button, input, select { background:var(--card2); color:var(--text); border:1px solid var(--border); border-radius:10px; padding:9px 12px; font-size:.95rem; }
    button { cursor:pointer; font-weight:700; }
    button.active { background:var(--gold); color:#111827; border-color:var(--gold); }
    button.ok { background:var(--ok); color:#052e16; border:none; }
    button.bad { background:var(--bad); color:#fff; border:none; }
    .panel { background:var(--card); border:1px solid var(--border); border-radius:16px; padding:16px; margin-bottom:16px; }
    .req-card { background:var(--card2); border:1px solid var(--border); border-radius:12px; padding:12px 14px; margin-bottom:10px; display:flex; flex-wrap:wrap; gap:10px; justify-content:space-between; align-items:center; }
    .badge { padding:3px 9px; border-radius:999px; font-size:.78rem; font-weight:800; border:1px solid var(--border); }
    .b-pending { color:#fbbf24; border-color:#b45309; }
    .b-approved, .b-gifted { color:#4ade80; border-color:#166534; }
    .b-rejected { color:#f87171; border-color:#991b1b; }
    .muted { color:var(--muted); font-size:.88rem; }
    .hidden { display:none !important; }
    .day-box { background:var(--card2); border:1px solid var(--border); border-radius:12px; padding:12px; margin-bottom:10px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div>
        <h2 style="margin:0 0 4px;">🛡️ صندوق الأدمن المركزي v2 — Turbovax</h2>
        <div class="muted">فصل حقيقي للطلبات + عدّادات + أرشيف اليوم المختار بالساعة والتاريخ</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <span id="authStatus" class="badge">غير مسجل</span>
        <input id="adminKeyInput" type="password" placeholder="ADMIN_KEY (إن وُجد)" />
        <button class="active" onclick="saveKeyAndLoad()">حفظ ودخول</button>
        <button onclick="loadAll()">تحديث</button>
        <button class="bad" onclick="logoutAdmin()">خروج</button>
      </div>
    </div>

    <div class="stats">
      <div class="stat"><span class="muted">معلق</span><strong id="cntPending">0</strong></div>
      <div class="stat"><span class="muted">مقبول</span><strong id="cntApproved">0</strong></div>
      <div class="stat"><span class="muted">مرفوض</span><strong id="cntRejected">0</strong></div>
      <div class="stat"><span class="muted">هدايا</span><strong id="cntGifts">0</strong></div>
    </div>

    <div class="plans-row">
      ${plansList.map(p => `<div class="plan-card"><strong>${p.label}</strong><div class="muted">المدة: ${p.days} يوم — السعر: ${p.price} ج.م</div></div>`).join('')}
    </div>

    <div class="panel">
      <h3 style="margin:0 0 10px;">🎁 إهداء باقة مباشرة</h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <input id="giftPhone" placeholder="رقم هاتف/محفظة المحل" style="flex:1;min-width:180px;" />
        <input id="giftStore" placeholder="اسم المحل (اختياري)" style="min-width:150px;" />
        <input id="giftSlug" placeholder="storeSlug (اختياري)" style="min-width:140px;direction:ltr;" />
        <select id="giftPlan">
          <option value="basic">الأساسية (300 ج)</option>
          <option value="pro">المتكاملة / فيسبوك (500 ج)</option>
          <option value="vip">VIP معرض (950 ج)</option>
        </select>
        <input id="giftDays" type="number" min="1" value="30" style="width:90px;" />
        <button class="active" onclick="sendGift()">إرسال هدية</button>
      </div>
    </div>

    <div class="tabs">
      <button id="tab-pending" class="active" onclick="setTab('pending')">المعلقة</button>
      <button id="tab-approved" onclick="setTab('approved')">المقبولة</button>
      <button id="tab-rejected" onclick="setTab('rejected')">المرفوضة</button>
      <button id="tab-gifts" onclick="setTab('gifts')">الهدايا</button>
      <button id="tab-days" onclick="setTab('days')">أرشيف اليوم</button>
    </div>

    <div id="sec-requests" class="panel">
      <h3 id="reqTitle" style="margin:0 0 10px;">الطلبات المعلقة</h3>
      <div id="reqList"></div>
    </div>

    <div id="sec-days" class="panel hidden">
      <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <h3 style="margin:0;">📅 أرشيف اليوم المختار</h3>
        <div style="display:flex;gap:8px;align-items:center;">
          <input id="dayPicker" type="date" onchange="renderDays()" />
          <button onclick="setToday()">اليوم</button>
        </div>
      </div>
      <div id="daysSummary" class="muted" style="margin-bottom:10px;"></div>
      <div id="daysList"></div>
    </div>
  </div>

  <script>
    let DATA = { requests: [], archiveByDay: [], todayKey: '' };
    let currentTab = 'pending';

    const KEY_STORAGE = 'turbovax_worker_admin_key_v1';

    function getSavedKey() {
      try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return ''; }
    }

    function setAuthUi(loggedIn) {
      const el = document.getElementById('authStatus');
      if (!el) return;
      el.textContent = loggedIn ? 'مفتوح ✓' : 'مقفل 🔒';
      el.style.color = loggedIn ? '#4ade80' : '#fbbf24';
      el.style.borderColor = loggedIn ? '#166534' : '#b45309';
    }

    function headers() {
      const inp = document.getElementById('adminKeyInput');
      const k = (inp && inp.value.trim()) || getSavedKey();
      return k ? { 'Content-Type': 'application/json', 'X-Admin-Key': k } : { 'Content-Type': 'application/json' };
    }

    async function saveKeyAndLoad() {
      const inp = document.getElementById('adminKeyInput');
      const k = (inp && inp.value.trim()) || '';
      if (!k) return alert('اكتب الـ ADMIN_KEY أولاً');
      try { localStorage.setItem(KEY_STORAGE, k); } catch {}
      await loadAll(true);
    }

    function logoutAdmin() {
      try { localStorage.removeItem(KEY_STORAGE); } catch {}
      const inp = document.getElementById('adminKeyInput');
      if (inp) inp.value = '';
      DATA = { requests: [], archiveByDay: [], todayKey: '' };
      setAuthUi(false);
      renderStats();
      renderRequests();
      renderDays();
    }

    async function loadAll(showAlertOnFail = false) {
      const saved = getSavedKey();
      const inp = document.getElementById('adminKeyInput');
      if (inp && saved && !inp.value) inp.value = saved;
      const res = await fetch('/api/subscriptions', { headers: headers() });
      const j = await res.json().catch(() => ({}));
      if (!j.ok) {
        setAuthUi(false);
        if (showAlertOnFail || res.status !== 401) {
          alert(j.error || 'تعذر التحميل — تأكد من ADMIN_KEY');
        }
        return;
      }
      setAuthUi(true);
      DATA = j;
      const dp = document.getElementById('dayPicker');
      if (dp && !dp.value && j.todayKey) dp.value = j.todayKey;
      renderStats();
      renderRequests();
      renderDays();
    }

    function renderStats() {
      const reqs = DATA.requests || [];
      document.getElementById('cntPending').textContent  = reqs.filter(r => r.status === 'pending').length;
      document.getElementById('cntApproved').textContent = reqs.filter(r => r.status === 'approved').length;
      document.getElementById('cntRejected').textContent = reqs.filter(r => r.status === 'rejected').length;
      document.getElementById('cntGifts').textContent    = reqs.filter(r => r.status === 'gifted' || r.isGift).length;
    }

    function setTab(t) {
      currentTab = t;
      ['pending','approved','rejected','gifts','days'].forEach(x => document.getElementById('tab-'+x)?.classList.toggle('active', x === t));
      document.getElementById('sec-requests').classList.toggle('hidden', t === 'days');
      document.getElementById('sec-days').classList.toggle('hidden', t !== 'days');
      renderRequests();
    }

    function setToday() {
      const dp = document.getElementById('dayPicker');
      if (dp && DATA.todayKey) { dp.value = DATA.todayKey; renderDays(); }
    }

    function statusLabel(s) {
      return s === 'approved' ? 'مقبول' : s === 'rejected' ? 'مرفوض' : s === 'gifted' ? 'هدية مفعّلة' : 'معلق';
    }

    function renderRequests() {
      const box = document.getElementById('reqList');
      const title = document.getElementById('reqTitle');
      const reqs = DATA.requests || [];
      let list = reqs;
      if (currentTab === 'pending') {
        title.textContent = 'الطلبات المعلقة';
        list = reqs.filter(r => r.status === 'pending');
      } else if (currentTab === 'approved') {
        title.textContent = 'الطلبات المقبولة';
        list = reqs.filter(r => r.status === 'approved');
      } else if (currentTab === 'rejected') {
        title.textContent = 'الطلبات المرفوضة';
        list = reqs.filter(r => r.status === 'rejected');
      } else if (currentTab === 'gifts') {
        title.textContent = 'الهدايا المفعّلة';
        list = reqs.filter(r => r.status === 'gifted' || r.isGift);
      }
      if (!list.length) {
        box.innerHTML = '<div class="muted">لا توجد طلبات في هذا القسم.</div>';
        return;
      }
      box.innerHTML = list.map(r => \`
        <div class="req-card">
          <div>
            <div><strong>\${r.phone || ''}</strong> — <span style="color:#facc15;">\${r.planLabel || r.plan}</span> (\${r.isGift ? 'هدية / 0 ج' : (r.price || 0) + ' ج'} / \${r.days || 30} يوم)</div>
            <div class="muted">المحل: \${r.storeName || '—'} \${r.storeSlug ? '(' + r.storeSlug + ')' : ''} • الإرسال: \${r.createdAtLabel || ''} • التحديث: \${r.updatedAtLabel || '—'} \${r.expiresAt ? '• ينتهي: ' + r.expiresAt : ''}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="badge b-\${r.status}">\${statusLabel(r.status)}</span>
            \${r.status === 'pending' ? \`
              <button class="ok" onclick="decide(\${r.id}, 'approved')">قبول</button>
              <button class="bad" onclick="decide(\${r.id}, 'rejected')">رفض</button>
            \` : ''}
          </div>
        </div>
      \`).join('');
    }

    async function decide(id, status) {
      const res = await fetch('/api/subscriptions', {
        method: 'PATCH',
        headers: headers(),
        body: JSON.stringify({ id, status })
      });
      const j = await res.json();
      if (!j.ok) return alert(j.error || 'فشل التحديث');
      await loadAll();
    }

    async function sendGift() {
      const phone = document.getElementById('giftPhone').value.trim();
      const storeName = document.getElementById('giftStore').value.trim();
      const storeSlug = document.getElementById('giftSlug').value.trim();
      const plan = document.getElementById('giftPlan').value;
      const days = Number(document.getElementById('giftDays').value) || 30;
      if (!phone) return alert('اكتب رقم الهاتف/المحفظة');
      const res = await fetch('/api/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, storeName, storeSlug, plan, days, is_gift: true })
      });
      const j = await res.json();
      if (!j.ok) return alert(j.error || 'فشل الإرسال');
      document.getElementById('giftPhone').value = '';
      await loadAll();
    }

    function renderDays() {
      const picked = document.getElementById('dayPicker').value || DATA.todayKey;
      const days = DATA.archiveByDay || [];
      const day = days.find(d => d.dayKey === picked);
      const summary = document.getElementById('daysSummary');
      const box = document.getElementById('daysList');
      if (!day) {
        summary.textContent = '';
        box.innerHTML = '<div class="muted">لا توجد اشتراكات مسجلة في يوم ' + (picked || '') + '.</div>';
        return;
      }
      summary.textContent = \`يوم \${day.dayKey}: إجمالي \${day.totalCount} | مقبول/هدية: \${day.approvedCount} | مرفوض: \${day.rejectedCount} | معلق: \${day.pendingCount} | إجمالي المقبول: \${day.revenue} ج.م\`;
      box.innerHTML = \`
        <div class="day-box">
          \${day.items.map(it => \`
            <div style="padding:7px 0;border-top:1px solid #1e293b;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
              <div><strong>\${it.phone}</strong> — \${it.planLabel || it.plan} (\${it.isGift ? 'هدية' : (it.price || 0) + ' ج'}) <span class="muted">[\${it.storeName || it.storeSlug || '—'}]</span></div>
              <div class="muted">\${it.createdAtLabel || ''} • <span class="badge b-\${it.status}">\${statusLabel(it.status)}</span></div>
            </div>
          \`).join('')}
        </div>
      \`;
    }

    loadAll();
  </script>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/admin')) {
      return new Response(renderAdminHtml(Object.values(PLANS)), {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    if (url.pathname === '/api/plans' && request.method === 'GET') {
      return jsonResponse({ ok: true, plans: Object.values(PLANS) });
    }

    if (url.pathname === '/api/subscriptions' && request.method === 'GET') {
      if (!isAuthorized(request, env)) return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);
      const state = await loadState(env);
      const now = getEgyptDateTime();
      const dayFilter = url.searchParams.get('day');
      const archiveByDay = buildArchiveByDay(state.requests, state.dailyLog);
      const filteredByDay = dayFilter ? archiveByDay.filter(d => d.dayKey === dayFilter) : archiveByDay;
      return jsonResponse({
        ok: true,
        todayKey: now.dayKey,
        plans: Object.values(PLANS),
        requests: state.requests,
        pending: state.requests.filter(r => r.status === 'pending'),
        approved: state.requests.filter(r => r.status === 'approved'),
        rejected: state.requests.filter(r => r.status === 'rejected'),
        gifts: state.requests.filter(r => r.status === 'gifted' || r.isGift),
        archiveByDay: filteredByDay,
      });
    }

    if (url.pathname === '/api/subscriptions' && request.method === 'POST') {
      const contentLen = Number(request.headers.get('content-length') || 0);
      if (contentLen > MAX_BODY_BYTES) return jsonResponse({ ok: false, error: 'Payload too large' }, 413);

      const rawText = await request.text();
      if (rawText.length > MAX_BODY_BYTES) return jsonResponse({ ok: false, error: 'Payload too large' }, 413);

      const body = JSON.parse(rawText || 'null');
      if (!body || !body.phone) return jsonResponse({ ok: false, error: 'رقم الهاتف مطلوب' }, 400);
      if (!isValidEgPhone(body.phone)) return jsonResponse({ ok: false, error: 'رقم الهاتف المصري غير صحيح' }, 400);

      const planKey = PLANS[body.plan] ? body.plan : 'basic';
      const planCfg = PLANS[planKey];
      const isGift = !!body.is_gift;
      const now = getEgyptDateTime();
      const days = Math.max(1, Math.min(365, parseInt(body.days, 10) || planCfg.days));
      const storeName = String(body.storeName || body.store_name || '').trim().slice(0, 80);
      const storeSlug = slugifyStore(body.storeSlug || body.store_slug || storeName).slice(0, 60);
      const id = Date.now() + Math.floor(Math.random() * 1000);

      const record = {
        id,
        phone: String(body.phone).replace(/\D/g, ''),
        storeName,
        storeSlug,
        plan: planKey,
        planLabel: planCfg.label,
        price: isGift ? 0 : (Number(body.price) || planCfg.price),
        days,
        expiresAt: isGift ? new Date(Date.now() + days * 86400000).toISOString().slice(0, 10) : '',
        vfTarget: String(body.vf_target || '01007968078'),
        isGift,
        status: isGift ? 'gifted' : 'pending',
        dayKey: now.dayKey,
        timeOnly: now.time12,
        createdAt: now.iso,
        createdAtLabel: now.fullLabel,
        updatedAtLabel: now.fullLabel,
      };

      const state = await loadState(env);
      state.requests.unshift(record);
      state.dailyLog[now.dayKey] = state.dailyLog[now.dayKey] || [];
      state.dailyLog[now.dayKey].unshift({ ...record });
      await saveState(env, state);

      return jsonResponse({ ok: true, request: record }, 201);
    }

    if (url.pathname === '/api/subscriptions' && request.method === 'PATCH') {
      if (!isAuthorized(request, env)) return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);
      const body = await request.json().catch(() => null);
      if (!body || !body.id || !['approved', 'rejected', 'pending'].includes(body.status)) {
        return jsonResponse({ ok: false, error: 'بيانات غير صحيحة' }, 400);
      }

      const state = await loadState(env);
      const now = getEgyptDateTime();
      const target = state.requests.find(r => String(r.id) === String(body.id));
      if (!target) return jsonResponse({ ok: false, error: 'الطلب غير موجود' }, 404);

      target.status = body.status;
      target.updatedAt = now.iso;
      target.updatedAtLabel = now.fullLabel;
      if (body.status === 'approved') {
        target.approvedAt = now.iso;
        target.approvedAtLabel = now.fullLabel;
        const baseMs = Date.parse(target.approvedAt) || Date.now();
        target.expiresAt = new Date(baseMs + (Number(target.days) || 30) * 86400000).toISOString().slice(0, 10);
      }

      const dayKey = target.dayKey || now.dayKey;
      state.dailyLog[dayKey] = (state.dailyLog[dayKey] || []).map(entry =>
        String(entry.id) === String(target.id) ? { ...entry, ...target } : entry
      );
      await saveState(env, state);

      return jsonResponse({ ok: true, request: target });
    }

    return jsonResponse({ ok: false, error: 'Not Found' }, 404);
  },
};
