const ADMIN_HTML = "<!DOCTYPE html>\n<html lang=\"ar\" dir=\"rtl\">\n<head>\n  <meta charset=\"UTF-8\" />\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />\n  <title>مراجعة طلبات الاشتراك — Turbovax</title>\n  <style>\n    * { box-sizing: border-box; font-family: system-ui, -apple-system, \"Segoe UI\", Tahoma, sans-serif; }\n    body { margin: 0; background: #070a12; color: #f8fafc; padding: 18px 14px 48px; }\n    .wrap { max-width: 520px; margin: 0 auto; }\n    .card {\n      background: #111622;\n      border: 1px solid #232c40;\n      border-radius: 20px;\n      padding: 22px 20px;\n      margin-bottom: 18px;\n      box-shadow: 0 18px 40px rgba(0,0,0,.45);\n    }\n    h2 { margin: 0 0 8px; font-size: 1.45rem; color: #f8fafc; }\n    .muted { color: #94a3b8; font-size: .95rem; line-height: 1.5; margin-bottom: 14px; }\n    input, select {\n      width: 100%;\n      background: #0b0f18;\n      border: 1px solid #253047;\n      color: #f8fafc;\n      border-radius: 13px;\n      padding: 14px;\n      font-size: 1rem;\n      margin-bottom: 12px;\n    }\n    button {\n      background: #eab308;\n      color: #111827;\n      border: none;\n      border-radius: 13px;\n      padding: 13px 20px;\n      font-size: 1.02rem;\n      font-weight: 800;\n      cursor: pointer;\n    }\n    button:hover { filter: brightness(1.06); }\n    .status { margin-top: 12px; color: #cbd5e1; font-size: .95rem; }\n    .row-card {\n      background: #0b0f18;\n      border: 1px solid #232c40;\n      border-radius: 14px;\n      padding: 12px;\n      margin-top: 10px;\n    }\n    .actions { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }\n    .btn-ok { background: #22c55e; color: #052e16; padding: 8px 14px; border-radius: 10px; font-size: .9rem; }\n    .btn-no { background: #ef4444; color: #fff; padding: 8px 14px; border-radius: 10px; font-size: .9rem; }\n  </style>\n</head>\n<body>\n  <div class=\"wrap\">\n    <div class=\"card\">\n      <h2>🔐 مراجعة طلبات الاشتراك</h2>\n      <div class=\"muted\">الصفحة دي ماتحتويش أي سر. كلمة الأدمن بتتكتب هنا وتتحفظ في متصفحك أنت بس.</div>\n      <input id=\"workerUrl\" dir=\"ltr\" placeholder=\"https://turbovax-worker.on2006ar.workers.dev\" />\n      <input id=\"adminKey\" type=\"password\" placeholder=\"كلمة الأدمن\" />\n      <button onclick=\"loadRequests()\">حفظ وتحديث الطلبات</button>\n      <div id=\"status\" class=\"status\">مفيش طلبات جديدة ✓</div>\n      <div id=\"list\"></div>\n    </div>\n\n    <div class=\"card\">\n      <h2>🎁 إهداء اشتراك مجاني</h2>\n      <div class=\"muted\">للعروض أو التعويض أو التجربة. العميل لازم يكون مسجّل في المنصة الأول.</div>\n      <input id=\"giftPhone\" placeholder=\"01007968078\" />\n      <select id=\"giftPlan\">\n        <option value=\"vip\">VIP معرض 🏛️ — 950 ج</option>\n        <option value=\"pro\">الباقة المتكاملة — 500 ج</option>\n        <option value=\"basic\">الباقة الأساسية — 300 ج</option>\n      </select>\n      <input id=\"giftDays\" type=\"number\" min=\"1\" value=\"30\" />\n      <button onclick=\"sendGift()\">إهداء الاشتراك</button>\n      <div id=\"giftStatus\" class=\"status\"></div>\n    </div>\n  </div>\n\n  <script>\n    const SKEY = 'turbovax_admin_cfg_v1';\n    const urlInput = document.getElementById('workerUrl');\n    const keyInput = document.getElementById('adminKey');\n    const defaultOrigin = window.location.origin;\n\n    try {\n      const saved = JSON.parse(localStorage.getItem(SKEY) || '{}');\n      urlInput.value = saved.url || defaultOrigin;\n      keyInput.value = saved.key || '';\n    } catch {\n      urlInput.value = defaultOrigin;\n    }\n\n    function baseUrl() {\n      return (urlInput.value || defaultOrigin).trim().replace(/\\/$/, '');\n    }\n\n    function saveCfg() {\n      localStorage.setItem(SKEY, JSON.stringify({ url: baseUrl(), key: keyInput.value }));\n    }\n\n    async function loadRequests() {\n      saveCfg();\n      const st = document.getElementById('status');\n      const list = document.getElementById('list');\n      st.textContent = 'جاري التحديث...';\n      try {\n        const res = await fetch(baseUrl() + '/api/subscriptions', {\n          headers: keyInput.value ? { 'X-Admin-Key': keyInput.value } : {}\n        });\n        const data = await res.json();\n        if (!res.ok || !data.ok) {\n          st.textContent = data.error || 'تعذر جلب الطلبات';\n          list.innerHTML = '';\n          return;\n        }\n        const rows = data.requests || [];\n        if (!rows.length) {\n          st.textContent = 'مفيش طلبات جديدة ✓';\n          list.innerHTML = '';\n          return;\n        }\n        st.textContent = 'عدد الطلبات: ' + rows.length;\n        list.innerHTML = rows.map(r => `\n          <div class=\"row-card\">\n            <div><strong>${r.phone || ''}</strong> — ${r.plan_label || ''} (${r.days || 30} يوم) — <span>${r.status || 'pending'}</span></div>\n            <div class=\"muted\" style=\"margin:4px 0 0;\">فودافون كاش: ${r.vf_target || '01007968078'}</div>\n            <div class=\"actions\">\n              <button class=\"btn-ok\" onclick=\"setStatus(${r.id}, 'approved')\">قبول</button>\n              <button class=\"btn-no\" onclick=\"setStatus(${r.id}, 'rejected')\">رفض</button>\n            </div>\n          </div>\n        `).join('');\n      } catch {\n        st.textContent = 'تعذر الاتصال بالوركر';\n      }\n    }\n\n    async function setStatus(id, status) {\n      saveCfg();\n      await fetch(baseUrl() + '/api/subscriptions', {\n        method: 'PATCH',\n        headers: {\n          'Content-Type': 'application/json',\n          ...(keyInput.value ? { 'X-Admin-Key': keyInput.value } : {})\n        },\n        body: JSON.stringify({ id, status })\n      });\n      loadRequests();\n    }\n\n    async function sendGift() {\n      saveCfg();\n      const phone = document.getElementById('giftPhone').value.trim();\n      const plan = document.getElementById('giftPlan').value;\n      const days = Math.max(1, parseInt(document.getElementById('giftDays').value, 10) || 30);\n      const price = plan === 'vip' ? 950 : plan === 'pro' ? 500 : 300;\n      const gst = document.getElementById('giftStatus');\n      if (!phone) { gst.textContent = 'اكتب رقم العميل الأول'; return; }\n      const res = await fetch(baseUrl() + '/api/subscriptions', {\n        method: 'POST',\n        headers: { 'Content-Type': 'application/json' },\n        body: JSON.stringify({ phone, plan, price, days, vf_target: '01007968078', is_gift: true })\n      });\n      const data = await res.json();\n      gst.textContent = data.ok ? 'تم إهداء الاشتراك ✓' : (data.error || 'حدث خطأ');\n      loadRequests();\n    }\n\n    loadRequests();\n  </script>\n</body>\n</html>\n";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (!env.DB) {
      return Response.json({ ok: false, error: 'DB binding missing' }, { status: 500, headers: cors });
    }

    await ensureTables(env.DB);

    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, service: 'turbovax-admin' }, { headers: cors });
    }

    if (url.pathname === '/api/settings') {
      if (request.method === 'GET') {
        const row = await env.DB.prepare('SELECT * FROM store_settings WHERE id = 1').first();
        return Response.json({ ok: true, settings: row }, { headers: cors });
      }
      if (request.method === 'POST') {
        const b = await request.json();
        await env.DB.prepare(`
          UPDATE store_settings
          SET store_name = ?, vf_number = ?, plan = ?, sub_renewal_date = ?, fb_page = ?, ringtone = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = 1
        `).bind(
          b.store_name || 'Turbovax',
          b.vf_number || '01007968078',
          b.plan || 'basic',
          b.sub_renewal_date || '',
          b.fb_page || '',
          b.ringtone || 'ding'
        ).run();
        return Response.json({ ok: true }, { headers: cors });
      }
    }

    if (url.pathname === '/api/items') {
      if (request.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT * FROM items ORDER BY id DESC').all();
        return Response.json({ ok: true, items: results || [] }, { headers: cors });
      }
      if (request.method === 'POST') {
        const b = await request.json();
        const res = await env.DB.prepare(`
          INSERT INTO items (name, category, condition_text, price, qty, reserved, description, fb_synced)
          VALUES (?, ?, ?, ?, ?, 0, ?, ?)
        `).bind(
          b.name,
          b.category || 'أخرى',
          b.condition_text || '',
          Number(b.price) || 0,
          Number(b.qty) || 0,
          b.description || '',
          b.fb_synced ? 1 : 0
        ).run();
        return Response.json({ ok: true, id: res.meta?.last_row_id }, { headers: cors });
      }
    }

    if (url.pathname === '/api/orders') {
      if (request.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT * FROM orders ORDER BY id DESC').all();
        return Response.json({ ok: true, orders: results || [] }, { headers: cors });
      }
      if (request.method === 'POST') {
        const b = await request.json();
        const qty = Math.max(1, Number(b.qty) || 1);
        const price = Number(b.price) || 0;
        const total = price * qty;
        const day = new Date().toISOString().slice(0, 10);

        await env.DB.prepare(`
          INSERT INTO orders (order_day, item_id, item_name, customer_name, phone, wallet, price, qty, total, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
        `).bind(day, b.item_id || null, b.item_name, b.customer_name, b.phone, b.wallet, price, qty, total).run();

        if (b.item_id) {
          await env.DB.prepare('UPDATE items SET reserved = reserved + ? WHERE id = ?').bind(qty, b.item_id).run();
        }

        await env.DB.prepare('INSERT INTO notifications (title, body, is_read) VALUES (?, ?, 0)')
          .bind('حجز جديد بفودافون كاش', `${b.customer_name} حجز (${qty}) × ${b.item_name} — محفظة ${b.wallet}`).run();

        return Response.json({ ok: true, total }, { headers: cors });
      }
    }

    if (url.pathname === '/api/subscriptions') {
      if (request.method === 'GET' || request.method === 'PATCH') {
        const adminKey = request.headers.get('X-Admin-Key') || '';
        if (env.ADMIN_KEY && adminKey !== env.ADMIN_KEY) {
          return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401, headers: cors });
        }
      }
      if (request.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT * FROM subscription_requests ORDER BY id DESC').all();
        return Response.json({ ok: true, requests: results || [] }, { headers: cors });
      }
      if (request.method === 'POST') {
        const b = await request.json();
        const days = Math.max(1, Number(b.days) || 30);
        const plan = b.plan || 'basic';
        const price = Number(b.price) || (plan === 'vip' ? 950 : plan === 'pro' ? 500 : 300);
        const status = b.is_gift ? 'gifted' : 'pending';
        const vfTarget = b.vf_target || '01007968078';
        const res = await env.DB.prepare(`
          INSERT INTO subscription_requests (phone, plan_label, price, days, vf_target, status, note)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          String(b.phone || '').trim(),
          plan,
          price,
          days,
          vfTarget,
          status,
          b.is_gift ? 'إهداء اشتراك مجاني' : (b.note || 'طلب اشتراك فودافون كاش')
        ).run();
        await env.DB.prepare('INSERT INTO notifications (title, body, is_read) VALUES (?, ?, 0)')
          .bind(
            b.is_gift ? 'إهداء اشتراك مجاني' : 'طلب اشتراك جديد',
            `رقم ${b.phone} — ${plan} (${days} يوم) — فودافون كاش ${vfTarget}`
          ).run();
        return Response.json({ ok: true, id: res.meta?.last_row_id, status }, { headers: cors });
      }
      if (request.method === 'PATCH') {
        const b = await request.json();
        const status = b.status === 'approved' ? 'approved' : b.status === 'rejected' ? 'rejected' : 'pending';
        await env.DB.prepare('UPDATE subscription_requests SET status = ? WHERE id = ?').bind(status, Number(b.id)).run();
        return Response.json({ ok: true }, { headers: cors });
      }
    }

    if (url.pathname === '/' || url.pathname === '/admin') {
      return new Response(ADMIN_HTML, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    return new Response(ADMIN_HTML, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  },
};

async function ensureTables(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS subscription_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL,
      plan_label TEXT NOT NULL,
      price INTEGER NOT NULL DEFAULT 300,
      days INTEGER NOT NULL DEFAULT 30,
      vf_target TEXT NOT NULL DEFAULT '01007968078',
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
}
