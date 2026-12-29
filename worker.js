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
      return Response.json({ ok: true, service: 'turbovax-d1-showroom' }, { headers: cors });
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

    return new Response('Turbovax Worker is running.', { status: 200, headers: cors });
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
