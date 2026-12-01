// Pruebas de funcionamiento: usa formularios y botones como un visitante y revisa el resultado.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';

import { fileURLToPath } from 'node:url';
import os from 'node:os';
// Uso: node pruebas/funciones.mjs   (abre las páginas directo del disco; necesita google-chrome)
// Usa los formularios y botones como un visitante y revisa el resultado. Termina con «N de M pruebas pasaron».
const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[3] || os.tmpdir();
const port = 9339;
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, '--user-data-dir=' + path.join(base, 'yalech-pruebas-sistemas'), 'about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
const send = (method, params = {}, sessionId) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

// Próximas fechas por día de la semana (0=dom), en formato yyyy-mm-dd
const plus = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const next = (dow, plusWeeks = 1) => { const d = new Date(); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7) + 7 * plusWeeks); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Helpers que se inyectan en la página
const HELP = `
  window.__opened = []; window.confirm = () => true;
  window.open = (u) => { window.__opened.push(decodeURIComponent(u)); return null; };
  window.set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.check = (sel) => { const el = document.querySelector(sel); el.checked = true; el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.submit = (sel) => document.querySelector(sel).requestSubmit();
  window.txt = (sel) => document.querySelector(sel)?.textContent.trim();
  window.vis = (sel) => { const el = document.querySelector(sel); return !!el && el.checkVisibility(); };
`;

const tests = [
  // ---------- Sistemas a la medida ----------
  ['inventario/index.html#vender', 'Inventario: vender descuenta existencias, da cambio y suma al corte', `
    localStorage.removeItem('demo-inventario-v1'); db = cargar(CLAVE, semilla, limpiar); ticket = []; todo();
    const antes = porId('p0').stock, ventasAntes = ventasHoy().length, totalAntes = resumen().total;
    document.querySelector('[data-add=p0]').click(); document.querySelector('[data-add=p0]').click(); document.querySelector('[data-add=p3]').click();
    const total = txt('[data-total]'); document.querySelector('[data-cobrar]').click(); set('[name=recibido]', '200'); const cambio = txt('[data-cambio]'); submit('[data-form-cobro]');
    ({ ok: total === '$100' && cambio === '$100' && porId('p0').stock === antes - 2 && ventasHoy().length === ventasAntes + 1 && resumen().total === totalAntes + 100 && JSON.parse(localStorage.getItem('demo-inventario-v1')).productos[0].stock === antes - 2, info: total + ' · cambio ' + cambio + ' · quedan ' + porId('p0').stock })`],
  ['inventario/index.html#vender', 'Inventario: no deja vender más de lo que hay ni lo agotado', `
    ticket = []; todo(); const p = porId('p5'); for (let i = 0; i < p.stock + 3; i++) document.querySelector('[data-add=p5]').click();
    const enT = ticket.find(l => l.id === 'p5')?.qty; const agotado = document.querySelector('[data-add=p7]').disabled; ticket = []; todo();
    ({ ok: enT === p.stock && agotado, info: 'máximo ' + enT + ' de ' + p.stock })`],
  ['inventario/index.html#inventario', 'Inventario: agregar producto (texto con código se muestra como texto) y entrada de mercancía', `
    document.querySelector('[data-nuevo]').click(); set('[data-form-producto] [name=nombre]', '<img src=x onerror=alert(1)>Cuaderno'); set('[data-form-producto] [name=precio]', '30'); set('[data-form-producto] [name=stock]', '2'); submit('[data-form-producto]');
    const nuevo = db.productos.find(x => x.nombre.includes('onerror')); const sinImg = !document.querySelector('[data-inventario] img');
    document.querySelector('[data-entrada="' + nuevo.id + '"]').click(); set('[data-form-entrada] [name=cantidad]', '10'); submit('[data-form-entrada]');
    const r = { ok: !!nuevo && sinImg && nuevo.stock === 12, info: 'existencias ' + nuevo?.stock }; localStorage.removeItem('demo-inventario-v1'); ({ ...r })`],
  ['pedidos/index.html', 'Pedidos: nuevo pedido con anticipo, avanzar a listo, aviso y liquidar', `
    localStorage.removeItem('demo-pedidos-v1'); db = cargar(CLAVE, semilla, limpiar); todo();
    document.querySelector('[data-nuevo]').click(); set('[data-form-nuevo] [name=cliente]', 'Laura Pérez'); set('[data-form-nuevo] [name=tel]', '55 1234 5678'); set('[data-form-nuevo] [name=producto]', 'Pastel de fresa'); set('[data-form-nuevo] [name=total]', '600'); set('[data-form-nuevo] [name=anticipo]', '200'); submit('[data-form-nuevo]');
    const o = db.pedidos.find(x => x.cliente === 'Laura Pérez'); const s1 = saldo(o);
    avanzar(o); avanzar(o); const wa1 = decodeURIComponent(wa(o.tel, mensajeCliente(o)));
    abrirCobro(o); submit('[data-form-cobro]'); const s2 = saldo(o);
    const r = { ok: o.folio === 109 && s1 === 400 && o.estado === 'listo' && wa1.includes('wa.me/525512345678') && wa1.includes('ya está listo') && wa1.includes('Saldo pendiente: $400') && s2 === 0, info: '#' + o.folio + ' · ' + o.estado + ' · saldo ' + s1 + '→' + s2 }; localStorage.removeItem('demo-pedidos-v1'); ({ ...r })`],
  ['pedidos/index.html', 'Pedidos: anticipo mayor al total marca error', `
    document.querySelector('[data-nuevo]').click(); set('[data-form-nuevo] [name=cliente]', 'X'); set('[data-form-nuevo] [name=producto]', 'Y'); set('[data-form-nuevo] [name=total]', '100'); set('[data-form-nuevo] [name=anticipo]', '300'); submit('[data-form-nuevo]');
    ({ ok: vis('[data-form-nuevo] .form-error') && !db.pedidos.some(x => x.cliente === 'X'), info: txt('[data-form-nuevo] .form-error') })`],
  ['citas/index.html', 'Citas: agendar en horario libre y no permitir encimar otra cita', `
    localStorage.removeItem('demo-citas-v1'); db = cargar(CLAVE, semilla, limpiar); todo();
    const f = sumarDias(4);
    const o1 = { fecha: f, hora: '10:00' }; abrirCita(o1); set('[data-form-cita] [name=cliente]', 'c1'); set('[data-form-cita] [name=servicio]', 'tinte'); set('[data-form-cita] [name=hora]', '10:00'); submit('[data-form-cita]');
    const ok1 = db.citas.some(x => x.fecha === f && x.hora === '10:00' && x.servicio === 'tinte');
    const o2 = { fecha: f }; abrirCita(o2); set('[data-form-cita] [name=servicio]', 'manicure'); const opciones = [...document.querySelectorAll('[data-sel-hora] option')].map(o => o.value);
    document.querySelector('#cita').close();
    ({ ok: ok1 && choca(f, 11 * 60, 60) && !opciones.includes('11:00') && !opciones.includes('9:30') && opciones.includes('12:00') && opciones.includes('9:00'), info: 'libres: ' + opciones.slice(0, 4).join(', ') + '…' })`],
  ['citas/index.html', 'Citas: marcar atendida suma al historial y al gasto del cliente', `
    const ci = db.citas.find(x => x.fecha === isoDia() && x.estado !== 'atendida' && x.estado !== 'cancelada'); const antes = gasto(ci.clienteId);
    dia = isoDia(); pintarAgenda(); document.querySelector('[data-atendida="' + ci.id + '"]').click();
    const r = { ok: ci.estado === 'atendida' && gasto(ci.clienteId) === antes + SERVICIOS[ci.servicio].precio, info: cliente(ci.clienteId).nombre + ': ' + pesos(antes) + ' → ' + pesos(gasto(ci.clienteId)) }; localStorage.removeItem('demo-citas-v1'); ({ ...r })`],
  ['citas/index.html', 'Citas: datos guardados alterados se limpian sin romper la página', `
    const malo = { clientes: [{ id: 'z', nombre: '<b>Hack</b>', tel: 'abc' }], citas: [{ id: 'k', clienteId: 'z', servicio: 'nope', fecha: 'x', hora: 'y' }, { id: 'k2', clienteId: 'z', servicio: 'corte', fecha: '2027-01-05', hora: '10:00', estado: 'raro' }] }; localStorage.setItem('demo-citas-v1', JSON.stringify(malo));
    db = cargar(CLAVE, semilla, limpiar); todo(); const r = { ok: db.citas.length === 1 && db.citas[0].estado === 'agendada' && db.clientes[0].tel === '' && !document.querySelector('[data-clientes] b b'), info: db.citas.length + ' cita válida' };
    localStorage.removeItem('demo-citas-v1'); ({ ...r })`],
  // ---------- Taller ----------
  ['taller/index.html', 'Taller: tablero con 5 columnas y cuentas (6 autos, 1 espera, 1 listo, $1,730 por cobrar)', `
    localStorage.removeItem('demo-taller-v1'); db = cargar(CLAVE, semilla, limpiar); todo();
    const cols = [...document.querySelectorAll('.col .count')].map(c => c.textContent).join();
    ({ ok: cols === '1,1,1,2,1' && txt('[data-st="taller"]') === '6' && txt('[data-st="autorizar"]') === '1' && txt('[data-st="cobrar"]') === '$1,730', info: 'columnas ' + cols + ' · por cobrar ' + txt('[data-st="cobrar"]') })`],
  ['taller/index.html', 'Taller: placas que ya vinieron llenan los datos del cliente', `
    document.querySelector('[data-nueva]').click(); set('[data-form-nueva] [name=placas]', 'nlm482a');
    const r = { ok: document.querySelector('[data-form-nueva] [name=cliente]').value === 'Laura Méndez' && document.querySelector('[data-form-nueva] [name=auto]').value === 'Nissan Versa 2018' && vis('[data-placas-previo]'), info: txt('[data-placas-previo]') };
    document.querySelector('#nueva').close(); ({ ...r })`],
  ['taller/index.html', 'Taller: recibir auto, cotizar con IVA, mandar por WhatsApp, autorizar, terminar y cobrar', `
    localStorage.removeItem('demo-taller-v1'); db = cargar(CLAVE, semilla, limpiar); todo();
    document.querySelector('[data-nueva]').click(); set('[data-form-nueva] [name=cliente]', 'Ana Pérez'); set('[data-form-nueva] [name=tel]', '55 1234 5678'); set('[data-form-nueva] [name=auto]', 'Mazda 3 2019'); set('[data-form-nueva] [name=placas]', 'xyz-999'); set('[data-form-nueva] [name=falla]', 'Rechinan los frenos'); submit('[data-form-nueva]');
    const o = db.ordenes.find(x => x.cliente === 'Ana Pérez'); abrirOrden(o);
    document.querySelector('#orden [data-paso=diagnostico]').click(); document.querySelector('#orden [data-cotizar]').click(); const sinConceptos = vis('[data-concepto-error]') && __opened.length === 0;
    const add = (t, d, c, p) => { set('[data-form-concepto] [name=tipo]', t); set('[data-form-concepto] [name=desc]', d); set('[data-form-concepto] [name=cant]', c); set('[data-form-concepto] [name=precio]', p); submit('[data-form-concepto]'); };
    add('ref', 'Balatas', '2', '400'); add('mo', 'Cambio de balatas', '1', '300'); const sin = txt('[data-o-total]');
    document.querySelector('[data-o-iva]').click(); const con = txt('[data-o-total]');
    document.querySelector('#orden [data-cotizar]').click(); const m = __opened[0] || ''; const espera = o.estado;
    document.querySelector('#orden [data-paso=reparando]').click(); document.querySelector('#orden [data-paso=listo]').click(); document.querySelector('#orden [data-entregar]').click();
    const r = { ok: o.folio === 2309 && o.placas === 'XYZ-999' && sinConceptos && sin === '$1,100' && con === '$1,276' && espera === 'autorizar' && m.includes('wa.me/525512345678') && m.includes('2 × Balatas — $800') && m.includes('Total: $1,276') && o.estado === 'entregado' && pagado(o) === 1276, info: sin + ' → ' + con + ' · ' + o.estado + ' · ' + m.split('text=')[1]?.split('\\n').slice(2, 4).join(' | ') };
    localStorage.removeItem('demo-taller-v1'); ({ ...r })`],
  ['taller/index.html#historial', 'Taller: historial encuentra las placas aunque se escriban sin guion', `
    localStorage.removeItem('demo-taller-v1'); db = cargar(CLAVE, semilla, limpiar); todo(); set('[data-buscar]', 'prk119');
    const n = document.querySelectorAll('[data-historial] .hist').length;
    ({ ok: n === 2, info: n + ' órdenes del Aveo' })`],
  ['taller/index.html', 'Taller: un concepto con código se muestra como texto', `
    abrirOrden(db.ordenes.find(o => o.estado === 'diagnostico')); set('[data-form-concepto] [name=desc]', '<img src=x onerror=alert(1)>'); set('[data-form-concepto] [name=precio]', '10'); submit('[data-form-concepto]');
    const r = { ok: !document.querySelector('[data-o-conceptos] img') && txt('[data-o-conceptos] .c-desc').startsWith('<img'), info: txt('[data-o-conceptos] .c-desc') };
    localStorage.removeItem('demo-taller-v1'); ({ ...r })`],
  // ---------- Gimnasio ----------
  ['gimnasio/index.html', 'Gimnasio: estado de cada socio (venció hace 4 días, vence hoy, vence en 3 días)', `
    localStorage.removeItem('demo-gimnasio-v1'); db = cargar(CLAVE, semilla, limpiar); todo();
    const e = id => estado(porId(id)).texto; const r = [e('s1021'), e('s1029'), e('s1020')];
    ({ ok: r.join('|') === 'Venció hace 4 días|Vence hoy|Vence en 3 días' && txt('[data-st="vencidos"]') === '2', info: r.join(' · ') })`],
  ['gimnasio/index.html', 'Gimnasio: entrada por número registra la visita; un vencido no puede entrar, solo renovar', `
    set('[data-form-entrada] [name=q]', '1024'); submit('[data-form-entrada]'); document.querySelector('[data-entrar=s1024]').click();
    const entro = porId('s1024').asistencias.includes(isoDia()) && txt('[data-resultado]').includes('Ya entró hoy');
    set('[data-form-entrada] [name=q]', 'emilio'); submit('[data-form-entrada]');
    ({ ok: entro && !document.querySelector('[data-entrar=s1021]') && !!document.querySelector('[data-resultado] [data-renovar=s1021]'), info: 'Karla entró; Emilio debe renovar' })`],
  ['gimnasio/index.html', 'Gimnasio: renovar un vencido cuenta desde hoy; uno vigente, desde que vence', `
    localStorage.removeItem('demo-gimnasio-v1'); db = cargar(CLAVE, semilla, limpiar); todo(); const caja = db.pagos.filter(p => p.fecha === isoDia()).reduce((s, p) => s + p.monto, 0);
    abrirRenovar(porId('s1021')); document.querySelector('#renovar [name=plan][value=mensual]').click(); submit('[data-form-renovar]');
    abrirRenovar(porId('s1020')); document.querySelector('#renovar [name=plan][value=trimestral]').click(); const aviso = txt('[data-r-vence]'); submit('[data-form-renovar]');
    const caja2 = db.pagos.filter(p => p.fecha === isoDia()).reduce((s, p) => s + p.monto, 0);
    ({ ok: porId('s1021').vence === sumarDias(30) && porId('s1020').vence === sumarDias(93) && porId('s1020').plan === 'trimestral' && caja2 === caja + 1650 && aviso.includes(fechaBonita(sumarDias(93))), info: 'Emilio → ' + porId('s1021').vence + ' · Valeria → ' + porId('s1020').vence + ' · caja +' + (caja2 - caja) })`],
  ['gimnasio/index.html', 'Gimnasio: inscribir da número nuevo, cobra y el nombre se muestra como texto', `
    localStorage.removeItem('demo-gimnasio-v1'); db = cargar(CLAVE, semilla, limpiar); todo();
    document.querySelector('[data-nuevo]').click(); set('[data-form-nuevo] [name=nombre]', '<b>Ana</b> Ruiz'); set('[data-form-nuevo] [name=tel]', '5512345678'); submit('[data-form-nuevo]');
    const s = db.socios.find(x => x.nombre.includes('Ana'));
    ({ ok: s.num === 1031 && s.vence === sumarDias(30) && !document.querySelector('[data-resultado] strong b') && txt('[data-resultado] .member-main strong') === '<b>Ana</b> Ruiz' && db.pagos.at(-1).monto === 450, info: '#' + s.num + ' · vence ' + s.vence })`],
  ['gimnasio/index.html#socios', 'Gimnasio: «Avisar» a un vencido lleva el mensaje para renovar', `
    localStorage.removeItem('demo-gimnasio-v1'); db = cargar(CLAVE, semilla, limpiar); todo(); document.querySelector('[data-f=vencido]').click();
    const a = decodeURIComponent(document.querySelector('[data-wa-socio]').href);
    ({ ok: document.querySelectorAll('[data-socios] .row-socio').length === 2 && a.includes('wa.me/52') && a.includes('Te extrañamos') && a.includes('venció'), info: a.split('text=')[1] })`],
  ['gimnasio/index.html', 'Gimnasio: sin socio se cobra visita y entra a la caja de hoy', `
    localStorage.removeItem('demo-gimnasio-v1'); db = cargar(CLAVE, semilla, limpiar); todo(); const antes = txt('[data-st="visitas"]');
    set('[data-form-entrada] [name=q]', 'Zacarías'); submit('[data-form-entrada]'); document.querySelector('[data-visita]').click();
    const r = { ok: antes === '1' && txt('[data-st="visitas"]') === '2', info: 'visitas ' + antes + ' → ' + txt('[data-st="visitas"]') + ' · caja ' + txt('[data-st="cajahoy"]') };
    localStorage.removeItem('demo-gimnasio-v1'); ({ ...r })`],
  // ---------- Renta de mobiliario ----------
  ['mobiliario/index.html', 'Mobiliario: lo libre de cada día descuenta lo reservado (hoy 80 Tiffany; en 3 días 0 y sin carpas)', `
    localStorage.removeItem('demo-mobiliario-v1'); db = cargar(CLAVE, semilla, limpiar); dia = isoDia(); todo();
    const hoy = txt('[data-art=tiffany] [data-libre]'); document.querySelector('[data-dia="' + sumarDias(3) + '"]').click();
    ({ ok: hoy === '80' && txt('[data-art=tiffany] [data-libre]') === '0' && txt('[data-art=carpa] [data-libre]') === '0' && document.querySelector('[data-art=tiffany]').classList.contains('is-out'), info: 'hoy ' + hoy + ' · en 3 días ' + txt('[data-art=tiffany] [data-libre]') })`],
  ['mobiliario/index.html', 'Mobiliario: no deja reservar más de lo libre; otro día sí y descuenta', `
    localStorage.removeItem('demo-mobiliario-v1'); db = cargar(CLAVE, semilla, limpiar); dia = isoDia(); todo();
    document.querySelector('[data-nueva]').click(); set('[data-form-nueva] [name=cliente]', 'Rosa'); set('[data-form-nueva] [name=fecha]', sumarDias(3)); set('[data-form-nueva] [name=direccion]', 'Calle 1'); set('[name=q-tiffany]', '10'); submit('[data-form-nueva]');
    const err = txt('[data-form-nueva] .form-error'); const marcado = document.querySelector('[name=q-tiffany]').closest('li').classList.contains('is-over');
    set('[data-form-nueva] [name=fecha]', sumarDias(4)); set('[data-form-nueva] [name=anticipo]', '200'); const tot = txt('[data-total]'); submit('[data-form-nueva]');
    const r = db.reservas.find(x => x.cliente === 'Rosa');
    ({ ok: err === 'Ese día solo quedan 0 de «Silla Tiffany».' && marcado && tot === '$500' && !!r && r.folio === 512 && libre(sumarDias(4), 'tiffany') === 190 && saldo(r) === 300, info: err + ' · ' + tot })`],
  ['mobiliario/index.html#reservas', 'Mobiliario: entregar, recoger y cobrar; confirmación por WhatsApp con artículos y saldo', `
    localStorage.removeItem('demo-mobiliario-v1'); db = cargar(CLAVE, semilla, limpiar); todo();
    const m = decodeURIComponent(document.querySelector('[data-wa-r=r502]').href);
    document.querySelector('[data-paso=r502]').click(); const e1 = porId('r502').estado; document.querySelector('[data-paso=r502]').click(); document.querySelector('[data-liquidar=r502]').click();
    const r = porId('r502');
    ({ ok: m.includes('80 × Silla plegable — $960') && m.includes('Total: $2,420') && m.includes('Resta: $1,620') && e1 === 'entregado' && r.estado === 'recogido' && saldo(r) === 0, info: m.split('\\n').slice(-2, -1)[0] })`],
  ['mobiliario/index.html#ruta', 'Mobiliario: la ruta de hoy dice qué cargar y a quién recoger', `
    localStorage.removeItem('demo-mobiliario-v1'); db = cargar(CLAVE, semilla, limpiar); todo();
    const hoy = document.querySelector('.route-day'); const carga = [...hoy.querySelectorAll('.load li')].map(l => l.textContent.trim());
    const r = { ok: carga.includes('80 Silla plegable') && carga.includes('1 Brincolín') && hoy.textContent.includes('Escuela Benito Juárez') && hoy.querySelectorAll('.stop--r').length === 1, info: carga.join(', ') };
    localStorage.removeItem('demo-mobiliario-v1'); ({ ...r })`],
  // ---------- Portada ----------
  ['index.html', 'Portada: 6 sistemas en 2 carruseles (3 y 3)', `
    const c = [...document.querySelectorAll('.rail-count')].map(x => x.textContent.trim());
    ({ ok: document.querySelectorAll('.item--system').length === 6 && c.join() === '1 de 3,1 de 3', info: c.join(' | ') })`],
  ['index.html', 'Portada: «Lo quiero» en Taller abre el cotizador con el ejemplo', `
    document.querySelector('[data-ejemplo="Taller mecánico"]').click(); document.querySelector('[data-cz-next]').click(); set('.cz [name=nombre]', 'Laura'); submit('.cz form'); const m = __opened[0] || '';
    ({ ok: m.includes('Sistema a la medida') && m.includes('Taller mecánico') && m.includes('Laura'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
];

try {
  let info;
  for (let t = 0; t < 40; t++) { try { info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(250); } }
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m); pending.delete(m.id); } });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId); await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);

  let pass = 0;
  const lista = process.env.ONLY ? tests.filter(t => t[0].includes(process.env.ONLY)) : tests;
  for (const [page, name, code] of lista) {
    const [file, q] = page.split('?');
    await send('Page.navigate', { url: 'file://' + path.join(root, file) + (q ? '?' + q : '') }, sessionId);
    await sleep(1500);
    await send('Runtime.evaluate', { expression: HELP }, sessionId);
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${code.trim().replace(/;?\s*\(\{/, ';return ({')} })()`, returnByValue: true, awaitPromise: true }, sessionId);
    const v = r.result?.value || { ok: false, info: r.exceptionDetails?.exception?.description || JSON.stringify(r).slice(0, 200) };
    if (v.ok) pass++;
    console.log(`${v.ok ? '✓' : '✗'} ${name}\n    ${v.info}`);
  }
  console.log(`\n${pass} de ${lista.length} pruebas pasaron`);
} finally { ws?.close(); chrome.kill(); }
