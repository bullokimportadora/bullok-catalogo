// Backend de pedidos, clientes e inventario de Bullok — Cloudflare Worker + D1
// Sirve los archivos estáticos (catálogo) y expone una API en /api/*

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, x-bullok-key',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS },
  });

const pad = (n) => 'BK-' + String(n).padStart(5, '0');

function clave(req) {
  const u = new URL(req.url);
  return req.headers.get('x-bullok-key') || u.searchParams.get('k') || '';
}
function autorizado(req, env) {
  return !!env.ADMIN_KEY && clave(req) === env.ADMIN_KEY;
}

// Stock inicial (sembrado una sola vez; no pisa las existencias ya guardadas)
const STOCK_INICIAL = {"BLK-013":6000,"BLK-014":6000,"BLK-018":6000,"BLK-410":48,"BLK-412":48,"BLK-413":32,"BLK-417":1000,"BLK-420":1400,"BLK-424":2160,"BLK-444":700,"GBA-B":300,"4V":1200,"DWS-JW-150":30,"DWS-JW-300":30,"DWS-JW-500":15,"SF-400":400,"73005":600,"BLK-344":1320,"BLK-490":6000,"WFM786454":1440,"TC04":480,"HM-109":800,"HM-67":800,"HM-61":800,"HM-55":800,"HM-1":800,"GD-12240":120,"GD1280":240,"DWS-P-150":50,"BLK-SQ23":1728,"BLK-SQ24":1728,"BLK-SQ22":1728,"BLK-SQ21":1728,"BLK-SQ20":1728,"BLK-SQ19":1728,"BLK-SQ18":1728,"BLK-SQ17":1728,"BLK-SQ16":1728,"BLK-SQ15":864,"BLK-SQ14":1728,"BLK-SQ13":1728,"BLK-GL8-2":1500,"BLK-GL8-1":1500,"BLK-GL8":1500,"BLK-489-4":1000,"BLK-489-3":1000,"BLK-489-2":1000,"BLK-489":1000,"BLK-489-1":1000,"BLK-423":2160,"BLK-422":4320,"BLK-419":2600,"BLK-418":2400,"BLK-411":48,"BLK-384":1500,"BLK-358":2000,"BLK-345":480,"BLK-066":100,"BLK-065":64,"10417":2880,"10045":800,"5511":180,"5014":480,"5012":480,"5010":400,"4807":480,"6-30":1320,"11401":40,"11402":80,"11411":30,"WX-PW02":60,"WX-PW03":60,"BLS-M503":60};

// Contenedor 10 (Yino / TMJ-06). SET = refs nuevas + ya existentes sin stock en D1
// (se insertan con su valor). ADD = compartidas, su stock C10 se SUMA al C11 ya cargado.
const STOCK_C10_SET = {"BLK-508":720,"BLK-509":320,"BLK-513":320,"BLK-514":720,"BLK-515":2240,"BLK-506":400,"BLK-507":400,"BLK-SQ25":480,"BLK-SQ26":480,"BLK-SQ27":480,"BLK-SQ28":1440,"BLK-SQ29":160,"BLK-SQ30":1440,"BLK-SQ31":480,"BLK-SQ32":240,"BLK-SQ33":2400,"BLK-SQ34":1440,"BLK-SQ35":480,"BLK-SQ36":480,"BLK-SQ37":960,"BLK-SQ38":240,"BLK-505":3000,"BLK-504":2000,"BLK-503-60":1800,"BLK-502-60":1080,"BLK-502-80":1200,"BLK-502-100":800,"BLK-501-60":1800,"BLK-501-80":1200,"BLK-500-S":1200,"BLK-500-M":1080,"BLK-500-L":900,"BLK-498":500,"BLK-J23":864,"BLK-J24":864,"BLK-J17":864,"BLK-J18":864,"BLK-J19":864,"BLK-J20":864,"BLK-J21":864,"BLK-J29":480,"BLK-J30":480,"BLK-GL17":500,"BLK-GL17-1":500,"BLK-GL17-2":500,"BLK-GL17-3":500,"BLK-GL18":500,"BLK-GL18-1":500,"BLK-GL19":500,"BLK-493":100,"BLK-GL22":500,"BLK-GL23":1000,"BLK-GL24":1000,"BLK-J28":480,"BLK-J33":240,"BLK-J25":324,"BLK-GL16":500,"BLK-GL16-1":500,"BLK-GL16-2":500,"BLK-GL16-3":500,"BLK-491":300,"BLK-491-1":300,"BLK-491-2":300,"BLK-491-3":300,"BLK-491-4":300,"BLK-491-5":600,"BLK-GL20":500,"BLK-GL21":500,"BLK-GL21-1":500,"BLK-GL21-2":500,"BLK-478":576,"BLK-479":864,"BLK-1600":55,"BLK-BL1":400,"BLK-BL2":400,"BLK-BL3":400,"BLK-BL4":400,"BLK-BL5":480,"BLK-BL6":480,"BLK-426":1000,"179-7":4000,"BLK-103":600,"K905CTDS":72,"K905CTDM":48,"K905CTDL":36};
const STOCK_C10_ADD = {"6-30":1980,"73005":360,"GBA-B":120,"BLK-344":2500,"BLK-358":1000};

let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady || !env.DB) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS stock (ref TEXT PRIMARY KEY, cantidad INTEGER NOT NULL DEFAULT 0, actualizado TEXT)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS pedido_stock (numero TEXT PRIMARY KEY, aplicado INTEGER DEFAULT 0, despachado INTEGER DEFAULT 0, unidades_json TEXT, actualizado TEXT)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS migraciones (clave TEXT PRIMARY KEY, aplicada TEXT)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS pedidos (
       id INTEGER PRIMARY KEY AUTOINCREMENT, numero TEXT, fecha TEXT,
       cliente_nombre TEXT, cliente_razon TEXT, cliente_tel TEXT, cliente_nit TEXT, cliente_cedula TEXT,
       ciudad TEXT, direccion TEXT, vendedor TEXT, observaciones TEXT,
       total REAL, items_json TEXT, payload_json TEXT)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS clientes (
       id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, razon TEXT, nit TEXT, cedula TEXT,
       tel TEXT, ciudad TEXT, direccion TEXT, vendedor TEXT, actualizado TEXT)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS clientes_sag (nit TEXT PRIMARY KEY, nombre TEXT, tel TEXT, direccion TEXT, ven TEXT, actualizado TEXT)`
  ).run();
  try { await env.DB.prepare(`ALTER TABLE clientes_sag ADD COLUMN ciudad TEXT`).run(); } catch (e) {}
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS fv_estado (numero TEXT PRIMARY KEY, despachado_en TEXT, exportado_en TEXT)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS pedidos_eliminados (numero TEXT PRIMARY KEY, eliminado_en TEXT, devuelto INTEGER, fila_json TEXT, stock_json TEXT)`
  ).run();
  const now = new Date().toISOString();
  // Semilla C11 + C10 SET: se corre una sola vez (guard), para que el arranque
  // en frío sea rápido y no haga timeout la primera petición tras un deploy.
  const yaSeed = await env.DB.prepare(`SELECT 1 FROM migraciones WHERE clave='seed_v2'`).first();
  if (!yaSeed) {
    const stmts = [];
    for (const ref in STOCK_INICIAL) {
      stmts.push(
        env.DB.prepare(`INSERT OR IGNORE INTO stock (ref,cantidad,actualizado) VALUES (?,?,?)`).bind(ref, STOCK_INICIAL[ref], now)
      );
    }
    for (const ref in STOCK_C10_SET) {
      stmts.push(
        env.DB.prepare(`INSERT OR IGNORE INTO stock (ref,cantidad,actualizado) VALUES (?,?,?)`).bind(ref, STOCK_C10_SET[ref], now)
      );
    }
    for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
    await env.DB.prepare(`INSERT OR IGNORE INTO migraciones (clave,aplicada) VALUES ('seed_v2',?)`).bind(now).run();
  }
  // Compartidas C10 ADD: suma única y atómica (guard + sumas en un solo batch)
  const yaC10 = await env.DB.prepare(`SELECT 1 FROM migraciones WHERE clave='c10_add_v1'`).first();
  if (!yaC10) {
    const m = [ env.DB.prepare(`INSERT OR IGNORE INTO migraciones (clave,aplicada) VALUES ('c10_add_v1',?)`).bind(now) ];
    for (const ref in STOCK_C10_ADD) {
      m.push(
        env.DB.prepare(`INSERT INTO stock (ref,cantidad,actualizado) VALUES (?,?,?) ON CONFLICT(ref) DO UPDATE SET cantidad = cantidad + ?, actualizado = ?`)
          .bind(ref, STOCK_C10_ADD[ref], now, STOCK_C10_ADD[ref], now)
      );
    }
    await env.DB.batch(m);
  }
  schemaReady = true;
}

// Suma las unidades sueltas pedidas por referencia, leídas del payload (it[x][9])
function unidadesDePayload(b) {
  const it = (b && b.payload && b.payload.it) || (b && b.items) || [];
  const m = {};
  for (const x of it) {
    const ref = x && x[0];
    const u = Math.round(Number(x && x[9]) || 0);
    if (ref && u) m[ref] = (m[ref] || 0) + u;
  }
  return m;
}

// Aplica un cambio de stock por referencia. sign +1 devuelve, -1 descuenta.
async function aplicarStock(env, uds, sign) {
  const now = new Date().toISOString();
  const stmts = [];
  for (const ref in uds) {
    const d = sign * uds[ref];
    if (!d) continue;
    stmts.push(
      env.DB.prepare(`UPDATE stock SET cantidad = MAX(0, cantidad + ?), actualizado = ? WHERE ref = ?`).bind(d, now, ref)
    );
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    // Todo lo que no sea /api/ se sirve como archivo estático (catálogo)
    if (!p.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
    }

    try {
      await ensureSchema(env);
      if (p === '/api/login' && req.method === 'POST') return await login(req, env);
      if (p === '/api/import' && req.method === 'POST') return await importarClientes(req, env);
      if (p === '/api/pedido' && req.method === 'POST') return await crearPedido(req, env);
      if (p === '/api/pedido' && req.method === 'GET') return await traerPedido(req, env);
      if (p === '/api/pedido/actualizar' && req.method === 'POST') return await actualizarPedido(req, env);
      if (p === '/api/pedido/eliminar' && req.method === 'POST') return await eliminarPedido(req, env);
      if (p === '/api/pedidos/eliminados' && req.method === 'GET') return await listarEliminados(req, env);
      if (p === '/api/pedido/restaurar' && req.method === 'POST') return await restaurarPedido(req, env);
      if (p === '/api/pedido/despachar' && req.method === 'POST') return await despacharPedido(req, env);
      if (p === '/api/pedidos' && req.method === 'GET') return await listarPedidos(req, env);
      if (p === '/api/clientes' && req.method === 'GET') return await buscarClientes(req, env);
      if (p === '/api/stock' && req.method === 'GET') return await traerStock(req, env);
      if (p === '/api/sag/clientes' && req.method === 'POST') return await cargarClientesSag(req, env);
      if (p === '/api/sag/cliente' && req.method === 'GET') return await clienteSag(req, env);
      if (p === '/api/sag/fv' && req.method === 'GET') return await pedidosFV(req, env);
      if (p === '/api/sag/fv/marcar' && req.method === 'POST') return await marcarFV(req, env);
      if (p === '/api/stock/ajustar' && req.method === 'POST') return await ajustarStock(req, env);
      return json({ ok: false, error: 'ruta no encontrada' }, 404);
    } catch (e) {
      return json({ ok: false, error: String((e && e.message) || e) }, 500);
    }
  },
};

// --- Validar clave compartida (modo equipo) ---
async function login(req, env) {
  const b = await req.json().catch(() => ({}));
  if (env.ADMIN_KEY && b.key === env.ADMIN_KEY) return json({ ok: true });
  return json({ ok: false, error: 'clave incorrecta' }, 401);
}

// --- Crear/guardar un pedido (público: lo dispara el envío por WhatsApp) ---
async function crearPedido(req, env) {
  const b = await req.json();
  const c = b.cliente || {};
  const fecha = new Date().toISOString();

  const ins = await env.DB.prepare(
    `INSERT INTO pedidos
       (fecha,cliente_nombre,cliente_razon,cliente_tel,cliente_nit,cliente_cedula,
        ciudad,direccion,vendedor,observaciones,total,items_json,payload_json)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
    .bind(
      fecha,
      c.nombre || '', c.razon || '', c.tel || '', c.nit || '', c.cedula || '',
      c.ciudad || '', c.direccion || '', c.vendedor || '',
      b.observaciones || '', Number(b.total) || 0,
      JSON.stringify(b.items || []),
      JSON.stringify(b.payload || b)
    )
    .run();

  const id = ins.meta.last_row_id;
  const numero = pad(id);
  await env.DB.prepare(`UPDATE pedidos SET numero=? WHERE id=?`).bind(numero, id).run();

  // Descontar inventario y dejar registro para poder devolver al eliminar
  const uds = unidadesDePayload(b);
  if (Object.keys(uds).length) await aplicarStock(env, uds, -1);
  await env.DB.prepare(
    `INSERT OR REPLACE INTO pedido_stock (numero,aplicado,despachado,unidades_json,actualizado) VALUES (?,1,0,?,?)`
  ).bind(numero, JSON.stringify(uds), fecha).run();

  await upsertCliente(env, c, fecha);
  return json({ ok: true, numero, id });
}

// --- Guardar/actualizar el cliente para autollenado futuro ---
async function upsertCliente(env, c, fecha) {
  if (!(c.nombre || c.razon || c.tel || c.nit || c.cedula)) return;

  const find = async (col, val) => {
    if (!val) return null;
    return await env.DB.prepare(`SELECT id FROM clientes WHERE ${col}=? LIMIT 1`).bind(val).first();
  };
  const row = (await find('nit', c.nit)) || (await find('cedula', c.cedula)) || (await find('tel', c.tel));

  if (row) {
    await env.DB.prepare(
      `UPDATE clientes SET nombre=?,razon=?,nit=?,cedula=?,tel=?,ciudad=?,direccion=?,vendedor=?,actualizado=? WHERE id=?`
    )
      .bind(
        c.nombre || '', c.razon || '', c.nit || '', c.cedula || '', c.tel || '',
        c.ciudad || '', c.direccion || '', c.vendedor || '', fecha, row.id
      )
      .run();
  } else {
    await env.DB.prepare(
      `INSERT INTO clientes (nombre,razon,nit,cedula,tel,ciudad,direccion,vendedor,actualizado)
       VALUES (?,?,?,?,?,?,?,?,?)`
    )
      .bind(
        c.nombre || '', c.razon || '', c.nit || '', c.cedula || '', c.tel || '',
        c.ciudad || '', c.direccion || '', c.vendedor || '', fecha
      )
      .run();
  }
}

// --- Importar clientes en lote (protegido con clave) ---
async function importarClientes(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const b = await req.json();
  const arr = Array.isArray(b.clientes) ? b.clientes : [];
  const fecha = new Date().toISOString();
  let n = 0;
  for (const c of arr) { await upsertCliente(env, c, fecha); n++; }
  return json({ ok: true, importados: n });
}

// --- Buscar clientes para autollenar (protegido con clave) ---
async function buscarClientes(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const q = (new URL(req.url).searchParams.get('q') || '').trim();
  if (q.length < 2) return json({ ok: true, clientes: [] });
  const like = '%' + q + '%';
  const r = await env.DB.prepare(
    `SELECT id,nombre,razon,nit,cedula,tel,ciudad,direccion,vendedor
       FROM clientes
      WHERE nombre LIKE ? OR razon LIKE ? OR nit LIKE ? OR cedula LIKE ? OR tel LIKE ?
      ORDER BY actualizado DESC LIMIT 12`
  ).bind(like, like, like, like, like).all();
  const web = r.results || [];
  let sag = [];
  if (web.length < 12) {
    const qn = q.replace(/[^0-9]/g, '');
    const s2 = await env.DB.prepare(
      `SELECT nit,nombre,tel,direccion,ciudad FROM clientes_sag WHERE nombre LIKE ? OR nombre LIKE ?` + (qn.length >= 4 ? ` OR nit LIKE ?` : ``) + ` LIMIT ?`
    ).bind(...(qn.length >= 4 ? [like, like.toUpperCase(), qn + '%', 12 - web.length] : [like, like.toUpperCase(), 12 - web.length])).all();
    const ya = new Set(web.map(c => String(c.nit || '').split('-')[0].replace(/[^0-9]/g, '')));
    sag = (s2.results || []).filter(c => !ya.has(c.nit)).map(c => ({ nombre: c.nombre, nit: c.nit, tel: c.tel, direccion: c.direccion, ciudad: c.ciudad, sag: 1 }));
  }
  return json({ ok: true, clientes: web.concat(sag) });
}

// ---------- SAG: clientes y exportación FV (protegido con clave) ----------
function nitBase(n) { return String(n || '').split('-')[0].replace(/[^0-9]/g, ''); }

async function cargarClientesSag(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const b = await req.json();
  const arr = Array.isArray(b.clientes) ? b.clientes : [];
  const now = new Date().toISOString();
  if (b.reemplazar) await env.DB.prepare(`DELETE FROM clientes_sag`).run();
  const st = [];
  for (const c of arr) {
    const nit = nitBase(c.nit);
    if (!nit) continue;
    st.push(env.DB.prepare(`INSERT OR REPLACE INTO clientes_sag (nit,nombre,tel,direccion,ven,ciudad,actualizado) VALUES (?,?,?,?,?,?,?)`)
      .bind(nit, String(c.nombre || '').trim(), String(c.tel || ''), String(c.dir || c.direccion || ''), String(c.ven || ''), String(c.ciudad || ''), now));
  }
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
  const t = await env.DB.prepare(`SELECT COUNT(*) AS n FROM clientes_sag`).first();
  return json({ ok: true, cargados: st.length, total: t ? t.n : 0 });
}

async function clienteSag(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const nit = nitBase(new URL(req.url).searchParams.get('nit'));
  if (!nit) return json({ ok: true, encontrado: false });
  const c = await env.DB.prepare(`SELECT nit,nombre,tel,direccion,ciudad FROM clientes_sag WHERE nit=?`).bind(nit).first();
  return json({ ok: true, encontrado: !!c, cliente: c || null });
}

// Pedidos despachados en un rango (fechas Colombia AAAA-MM-DD), con su payload y el cliente SAG del NIT
async function pedidosFV(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const u = new URL(req.url);
  const desde = u.searchParams.get('desde') || '2000-01-01';
  const hasta = u.searchParams.get('hasta') || '2100-01-01';
  const pend = u.searchParams.get('pendientes') === '1';
  // Colombia = UTC-5: el día local D va de D 05:00Z a D+1 05:00Z
  const ini = desde + 'T05:00:00.000Z';
  const fh = new Date(hasta + 'T05:00:00.000Z'); fh.setUTCDate(fh.getUTCDate() + 1);
  const fin = fh.toISOString();
  const r = await env.DB.prepare(
    `SELECT p.numero, p.fecha, p.cliente_nombre, p.cliente_nit, p.vendedor, p.total, p.payload_json, f.despachado_en, f.exportado_en
       FROM fv_estado f JOIN pedidos p ON p.numero = f.numero
       JOIN pedido_stock s ON s.numero = f.numero AND s.despachado = 1
      WHERE f.despachado_en >= ? AND f.despachado_en < ?` + (pend ? ` AND f.exportado_en IS NULL` : ``) + `
      ORDER BY f.despachado_en ASC`
  ).bind(ini, fin).all();
  const out = [];
  for (const row of (r.results || [])) {
    let pay = null; try { pay = JSON.parse(row.payload_json || 'null'); } catch (e) {}
    const nit = nitBase((pay && pay.c && pay.c.ni) || row.cliente_nit);
    let sag = null;
    if (nit) sag = await env.DB.prepare(`SELECT nombre FROM clientes_sag WHERE nit=?`).bind(nit).first();
    out.push({ numero: row.numero, fecha: row.fecha, despachado_en: row.despachado_en, exportado_en: row.exportado_en,
      cliente: row.cliente_nombre || (pay && pay.c && pay.c.nm) || '', vendedor: row.vendedor || (pay && pay.c && pay.c.ve) || '', total: row.total, nit, nombre_sag: sag ? sag.nombre : null,
      it: (pay && Array.isArray(pay.it)) ? pay.it : [] });
  }
  return json({ ok: true, pedidos: out });
}

async function marcarFV(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const b = await req.json();
  const nums = Array.isArray(b.numeros) ? b.numeros : [];
  const val = b.desmarcar ? null : new Date().toISOString();
  const st = nums.map(n => env.DB.prepare(`UPDATE fv_estado SET exportado_en=? WHERE numero=?`).bind(val, String(n)));
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
  return json({ ok: true, marcados: st.length });
}

// --- Listar / buscar pedidos (protegido con clave) ---
async function listarPedidos(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const u = new URL(req.url);
  const q = (u.searchParams.get('q') || '').trim();
  const estado = u.searchParams.get('estado') || 'todos';
  const lim = Math.min(parseInt(u.searchParams.get('limit') || '300', 10) || 300, 1000);
  const where = [], args = [];
  if (q) {
    const like = '%' + q + '%';
    const qn = q.replace(/[^0-9]/g, '');
    const parts = ['p.numero LIKE ?', 'p.cliente_nombre LIKE ?', 'p.cliente_razon LIKE ?', 'p.cliente_tel LIKE ?', 'p.cliente_nit LIKE ?', 'p.ciudad LIKE ?', 'p.vendedor LIKE ?', 'p.payload_json LIKE ?'];
    args.push(like, like, like, like, like, like, like, like);
    if (qn.length >= 4) { parts.push("REPLACE(REPLACE(p.cliente_nit,'.',''),'-','') LIKE ?"); args.push('%' + qn + '%'); }
    where.push('(' + parts.join(' OR ') + ')');
  }
  if (estado === 'pendientes') where.push('COALESCE(ps.despachado,0)=0');
  if (estado === 'despachados') where.push('COALESCE(ps.despachado,0)=1');
  const base = `FROM pedidos p LEFT JOIN pedido_stock ps ON ps.numero=p.numero LEFT JOIN fv_estado f ON f.numero=p.numero`;
  const r = await env.DB.prepare(
    `SELECT p.id,p.numero,p.fecha,p.cliente_nombre,p.cliente_nit,p.ciudad,p.vendedor,p.total,
            COALESCE(ps.despachado,0) AS despachado, f.despachado_en, f.exportado_en,
            CASE WHEN COALESCE(p.cliente_nombre,'')='' THEN p.payload_json ELSE NULL END AS pj
       ${base} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY p.id DESC LIMIT ?`
  ).bind(...args, lim).all();
  const out = (r.results || []).map(x => {
    if (x.pj) { try { const c = (JSON.parse(x.pj) || {}).c || {}; x.cliente_nombre = c.nm || ''; x.cliente_nit = x.cliente_nit || c.ni || ''; x.ciudad = x.ciudad || c.ci || ''; x.vendedor = x.vendedor || c.ve || ''; } catch (e) {} }
    delete x.pj; return x;
  });
  const c = await env.DB.prepare(`SELECT SUM(CASE WHEN COALESCE(ps.despachado,0)=0 THEN 1 ELSE 0 END) AS pend, SUM(CASE WHEN COALESCE(ps.despachado,0)=1 THEN 1 ELSE 0 END) AS desp FROM pedidos p LEFT JOIN pedido_stock ps ON ps.numero=p.numero`).first();
  return json({ ok: true, pedidos: out, conteo: { pendientes: (c && c.pend) || 0, despachados: (c && c.desp) || 0 } });
}

// --- Actualizar un pedido existente (protegido con clave) ---
async function actualizarPedido(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const b = await req.json();
  const numero = (b.numero || '').trim();
  if (!numero) return json({ ok: false, error: 'falta numero' }, 400);
  const row = await env.DB.prepare(`SELECT id FROM pedidos WHERE numero=? LIMIT 1`).bind(numero).first();
  if (!row) return json({ ok: false, error: 'no existe' }, 404);
  const c = b.cliente || {};
  await env.DB.prepare(
    `UPDATE pedidos SET cliente_nombre=?,cliente_razon=?,cliente_tel=?,cliente_nit=?,cliente_cedula=?,
       ciudad=?,direccion=?,vendedor=?,observaciones=?,total=?,items_json=?,payload_json=? WHERE id=?`
  )
    .bind(
      c.nombre || '', c.razon || '', c.tel || '', c.nit || '', c.cedula || '',
      c.ciudad || '', c.direccion || '', c.vendedor || '',
      b.observaciones || '', Number(b.total) || 0,
      JSON.stringify(b.items || []),
      JSON.stringify(b.payload || b),
      row.id
    )
    .run();

  // Ajustar inventario por la diferencia (nuevo - viejo), si el pedido descontó y no está despachado
  const nuevo = unidadesDePayload(b);
  const ps = await env.DB.prepare(`SELECT aplicado,despachado,unidades_json FROM pedido_stock WHERE numero=?`).bind(numero).first();
  const ahora = new Date().toISOString();
  if (ps && ps.aplicado && !ps.despachado) {
    const viejo = JSON.parse(ps.unidades_json || '{}');
    const diff = {};
    const refs = new Set([...Object.keys(viejo), ...Object.keys(nuevo)]);
    refs.forEach((r) => { const d = (nuevo[r] || 0) - (viejo[r] || 0); if (d) diff[r] = d; });
    if (Object.keys(diff).length) await aplicarStock(env, diff, -1);
    await env.DB.prepare(`UPDATE pedido_stock SET unidades_json=?, actualizado=? WHERE numero=?`).bind(JSON.stringify(nuevo), ahora, numero).run();
  } else if (!ps) {
    await env.DB.prepare(`INSERT OR REPLACE INTO pedido_stock (numero,aplicado,despachado,unidades_json,actualizado) VALUES (?,0,0,?,?)`).bind(numero, JSON.stringify(nuevo), ahora).run();
  }
  return json({ ok: true, numero });
}

// --- Eliminar un pedido (protegido con clave) ---
async function eliminarPedido(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const b = await req.json();
  const numero = (b.numero || '').trim();
  if (!numero) return json({ ok: false, error: 'falta numero' }, 400);

  // Devolver inventario si el pedido descontó y no está despachado
  const ps = await env.DB.prepare(`SELECT aplicado,despachado,unidades_json FROM pedido_stock WHERE numero=?`).bind(numero).first();
  let devuelto = false;
  if (ps && ps.aplicado && !ps.despachado) {
    const uds = JSON.parse(ps.unidades_json || '{}');
    if (Object.keys(uds).length) await aplicarStock(env, uds, +1);
    devuelto = true;
  }
  const fila = await env.DB.prepare(`SELECT * FROM pedidos WHERE numero=?`).bind(numero).first();
  if (fila) {
    await env.DB.prepare(`INSERT OR REPLACE INTO pedidos_eliminados (numero,eliminado_en,devuelto,fila_json,stock_json) VALUES (?,?,?,?,?)`)
      .bind(numero, new Date().toISOString(), devuelto ? 1 : 0, JSON.stringify(fila), JSON.stringify(ps || null)).run();
  }
  await env.DB.prepare(`DELETE FROM pedido_stock WHERE numero=?`).bind(numero).run();
  await env.DB.prepare(`DELETE FROM pedidos WHERE numero=?`).bind(numero).run();
  return json({ ok: true, numero, devuelto });
}

// --- Papelera: pedidos eliminados (protegido) ---
async function listarEliminados(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const q = (new URL(req.url).searchParams.get('q') || '').trim().toLowerCase();
  const qn = q.replace(/[^0-9]/g, '');
  const r = await env.DB.prepare(`SELECT numero,eliminado_en,devuelto,fila_json FROM pedidos_eliminados ORDER BY eliminado_en DESC LIMIT 500`).all();
  const out = [];
  for (const x of (r.results || [])) {
    let f = {}; try { f = JSON.parse(x.fila_json || '{}'); } catch (e) {}
    let pay = null; try { pay = JSON.parse(f.payload_json || 'null'); } catch (e) {}
    const c = (pay && pay.c) || {};
    const it = (pay && Array.isArray(pay.it)) ? pay.it : [];
    const o = { numero: x.numero, eliminado_en: x.eliminado_en, devuelto: x.devuelto, fecha: f.fecha,
      cliente_nombre: f.cliente_nombre || c.nm || '', cliente_nit: f.cliente_nit || c.ni || '', ciudad: f.ciudad || c.ci || '',
      vendedor: f.vendedor || c.ve || '', total: f.total || 0,
      productos: it.map(i => [i[0], i[1], i[3], i[4]]) };
    if (q) {
      const txt = JSON.stringify(o).toLowerCase();
      if (!txt.includes(q) && !(qn.length >= 4 && txt.replace(/[^0-9]/g, '').includes(qn))) continue;
    }
    out.push(o);
  }
  return json({ ok: true, pedidos: out });
}

async function restaurarPedido(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const b = await req.json();
  const numero = (b.numero || '').trim();
  const x = await env.DB.prepare(`SELECT * FROM pedidos_eliminados WHERE numero=?`).bind(numero).first();
  if (!x) return json({ ok: false, error: 'no está en la papelera' }, 404);
  const ya = await env.DB.prepare(`SELECT numero FROM pedidos WHERE numero=?`).bind(numero).first();
  if (ya) return json({ ok: false, error: 'ya existe' }, 409);
  const f = JSON.parse(x.fila_json || '{}');
  await env.DB.prepare(
    `INSERT INTO pedidos (id,numero,fecha,cliente_nombre,cliente_razon,cliente_tel,cliente_nit,cliente_cedula,ciudad,direccion,vendedor,observaciones,total,items_json,payload_json)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(f.id, numero, f.fecha || '', f.cliente_nombre || '', f.cliente_razon || '', f.cliente_tel || '', f.cliente_nit || '', f.cliente_cedula || '',
    f.ciudad || '', f.direccion || '', f.vendedor || '', f.observaciones || '', f.total || 0, f.items_json || '[]', f.payload_json || '{}').run();
  let ps = null; try { ps = JSON.parse(x.stock_json || 'null'); } catch (e) {}
  const now = new Date().toISOString();
  if (ps) {
    if (x.devuelto) {
      const uds = JSON.parse(ps.unidades_json || '{}');
      if (Object.keys(uds).length) await aplicarStock(env, uds, -1);
    }
    await env.DB.prepare(`INSERT OR REPLACE INTO pedido_stock (numero,aplicado,despachado,unidades_json,actualizado) VALUES (?,?,?,?,?)`)
      .bind(numero, ps.aplicado ? 1 : 0, ps.despachado ? 1 : 0, ps.unidades_json || '{}', now).run();
  }
  await env.DB.prepare(`DELETE FROM pedidos_eliminados WHERE numero=?`).bind(numero).run();
  return json({ ok: true, numero });
}

// --- Marcar un pedido como despachado (ya no devuelve inventario si se elimina) ---
async function despacharPedido(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const b = await req.json();
  const numero = (b.numero || '').trim();
  if (!numero) return json({ ok: false, error: 'falta numero' }, 400);
  const val = b.despachado === false ? 0 : 1;
  const ahora = new Date().toISOString();
  const ps = await env.DB.prepare(`SELECT numero FROM pedido_stock WHERE numero=?`).bind(numero).first();
  if (ps) {
    await env.DB.prepare(`UPDATE pedido_stock SET despachado=?, actualizado=? WHERE numero=?`).bind(val, ahora, numero).run();
  } else {
    await env.DB.prepare(`INSERT OR REPLACE INTO pedido_stock (numero,aplicado,despachado,unidades_json,actualizado) VALUES (?,0,?,?,?)`).bind(numero, val, '{}', ahora).run();
  }
  if (val) {
    await env.DB.prepare(`INSERT INTO fv_estado (numero,despachado_en) VALUES (?,?) ON CONFLICT(numero) DO UPDATE SET despachado_en=excluded.despachado_en`).bind(numero, ahora).run();
  } else {
    await env.DB.prepare(`UPDATE fv_estado SET despachado_en=NULL WHERE numero=?`).bind(numero).run();
  }
  return json({ ok: true, numero, despachado: val });
}

// --- Traer un pedido completo para reimprimir (protegido con clave) ---
async function traerPedido(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const numero = (new URL(req.url).searchParams.get('numero') || '').trim();
  const r = await env.DB.prepare(
    `SELECT numero,fecha,payload_json FROM pedidos WHERE numero=? LIMIT 1`
  ).bind(numero).first();
  if (!r) return json({ ok: false, error: 'no existe' }, 404);
  return json({ ok: true, numero: r.numero, fecha: r.fecha, payload: JSON.parse(r.payload_json || '{}') });
}

// --- Traer el inventario vivo (público: la página lo usa para topar cantidades) ---
async function traerStock(req, env) {
  const r = await env.DB.prepare(`SELECT ref,cantidad FROM stock`).all();
  const m = {};
  (r.results || []).forEach((x) => { m[x.ref] = x.cantidad; });
  return json({ ok: true, stock: m });
}

// --- Ajustar stock a mano / recargar inventario (protegido con clave) ---
// body: { stock: {ref: cantidad, ...}, modo: 'set' | 'sumar' }
async function ajustarStock(req, env) {
  if (!autorizado(req, env)) return json({ ok: false, error: 'no-auth' }, 401);
  const b = await req.json();
  const s = b.stock || {};
  const modo = b.modo === 'sumar' ? 'sumar' : 'set';
  const now = new Date().toISOString();
  const stmts = [];
  for (const ref in s) {
    const v = Math.round(Number(s[ref]) || 0);
    if (modo === 'sumar') {
      stmts.push(env.DB.prepare(`INSERT INTO stock (ref,cantidad,actualizado) VALUES (?,?,?) ON CONFLICT(ref) DO UPDATE SET cantidad=MAX(0,cantidad+?), actualizado=?`).bind(ref, Math.max(0, v), now, v, now));
    } else {
      stmts.push(env.DB.prepare(`INSERT INTO stock (ref,cantidad,actualizado) VALUES (?,?,?) ON CONFLICT(ref) DO UPDATE SET cantidad=?, actualizado=?`).bind(ref, Math.max(0, v), now, Math.max(0, v), now));
    }
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  return json({ ok: true, n: Object.keys(s).length, modo });
}
