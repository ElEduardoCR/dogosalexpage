// Prueba los handlers de Next.js sin llamadas externas, cobros ni mensajes reales.
const req = require;
const jit = req("jiti").createJiti(process.cwd() + "/package.json", {
  alias: { "@": process.cwd(), "server-only": req.resolve("server-only").replace("index.js", "empty.js") },
  moduleCache: true,
  fsCache: false,
});
const { NextRequest } = req("next/server");
const otp = jit("@/app/api/otp/send/route.ts");
const verify = jit("@/app/api/otp/verify/route.ts");
const me = jit("@/app/api/me/route.ts");
const orders = jit("@/app/api/orders/route.ts");
const server = jit("@/lib/server/orders.ts");
const { currentStoreStatus, storeStatus } = jit("@/lib/server/menu.ts");
const { computeTotals, savedServiceFee } = jit("@/lib/pricing.ts");
const { formatMXN } = jit("@/lib/menu.ts");
const { getStats } = jit("@/lib/server/stats.ts");
const sec = jit("@/lib/server/security.ts");
const assert = require("node:assert/strict");
const db = globalThis.__dogosPool;
process.env.APP_SECRET = require("node:crypto").randomBytes(40).toString("hex");

process.env.WHATSAPP_ENABLED = "true";
process.env.WHATSAPP_TOKEN = "fake";
let phone = "6390000010",
  code = "323213",
  numSent = 0,
  attempt = 0,
  failSend = false,
  badNumber = false,
  fakeTest = false,
  freeCode = "";
global.fetch = async (url, options) => {
  if (url === "https://textbelt.com/text") {
    assert.equal(options.body.get("key"), "textbelt");
    freeCode = options.body.get("message").match(/[0-9]{6}/)[0];
    return Response.json({ success: true, textId: "mock" });
  }
  const body = JSON.parse(options.body);
  assert.equal(options.headers.Authorization, "Bearer P_TEST");
  assert.match(body.loginId, /^\+52[0-9]{10}$/);
  if (url === "https://api.descope.com/v1/auth/otp/signup-in/sms") {
    numSent++;
    if (failSend) return Response.json({ errorCode: "failed" }, { status: 503 });
    return Response.json({ maskedPhone: "***10" });
  }
  assert.equal(url, "https://api.descope.com/v1/auth/otp/verify/sms");
  attempt++;
  if (body.code !== code) return Response.json({ errorCode: "wrong" }, { status: 400 });
  return Response.json({
    user: { verifiedPhone: true, phone: badNumber ? "+526390000099" : body.loginId, test: fakeTest },
    sessionJwt: "private",
    refreshJwt: "private2",
  });
};
const reqFor = (data, cookie = "", origin = "same-origin") =>
  new NextRequest("https://unit.test/api/", {
    method: data ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      cookie: cookie,
      "x-forwarded-for": "192.0.2.1",
      "sec-fetch-site": origin,
    },
    ...(data && { body: JSON.stringify(data) }),
  });
const send = (p = phone) => otp.POST(reqFor({ phone: p, consent: true }));
const check = (cookie, c = code, p = phone) => verify.POST(reqFor({ phone: p, code: c }, cookie));
const cookie = (res, name) => name + "=" + res.cookies.get(name).value;
const json = async (res, status) => {
  const data = await res.json();
  assert.equal(res.status, status, JSON.stringify(data));
  return data;
};
const count = async () => Number((await db.query("select count(*) from orders")).rows[0].count);
const uuid = () => require("node:crypto").randomUUID();
const payload = {
  name: "Prueba",
  mode: "pickup",
  paymentMethod: "cash",
  expectedTotal: 110,
  phone,
  requestId: uuid(),
  lines: [{ itemId: "1", qty: 2, extraIds: ["queso"], notes: "Sin cebolla" }],
  notes: "prueba",
};
let total = 0;
const pass = (msg) => console.log("ok", ++total, msg);
async function test() {
  assert(!process.env.DATABASE_URL && db?.server);
  assert.equal((await json(await me.GET(reqFor()), 200)).verifyMethod, "unavailable");
  await json(await send(), 503);
  process.env.DESCOPE_PROJECT_ID = "P_TEST";
  assert.equal((await json(await me.GET(reqFor()), 200)).verifyMethod, "sms");
  await json(await otp.POST(reqFor({ phone })), 400);
  await json(await otp.POST(reqFor({ phone, consent: true }, "", "cross-site")), 403);
  await json(await send("invalid"), 400);
  assert.equal(numSent, 0);
  pass("Sin proveedor, sin consentimiento, origen cruzado o número inválido nunca se envía");
  const firstPair = await Promise.all([send("+52 " + phone), send()]);
  assert.deepEqual(firstPair.map((x) => x.status).sort(), [200, 429]);
  const r = firstPair.find((x) => x.status === 200);
  const challenge = cookie(r, sec.CHALLENGE_COOKIE);
  const sent = await r.json();
  assert.deepEqual(sent, { sent: true, retryIn: sent.retryIn, expiresIn: sent.expiresIn });
  assert(sent.retryIn > 0 && sent.retryIn <= 60);
  assert(sent.expiresIn > 0 && sent.expiresIn <= 180);
  assert.equal(numSent, 1);
  assert.match(r.headers.get("set-cookie"), /HttpOnly/);
  assert.match(r.headers.get("set-cookie"), /Secure/);
  pass("Dos solicitudes simultáneas, un solo SMS, sin código en la respuesta");
  const resume = async (ck) => json(await me.GET(reqFor(null, ck)), 200);
  assert.equal((await resume("")).pending, null);
  assert.equal((await resume(challenge + "x")).pending, null);
  const saved = await resume(challenge);
  assert.equal(saved.phone, null);
  assert.equal(saved.customer, null);
  assert.deepEqual(Object.keys(saved.pending).sort(), ["expiresIn", "phone", "retryIn"]);
  assert.equal(saved.pending.phone, phone);
  assert(saved.pending.expiresIn > 0 && saved.pending.expiresIn <= sent.expiresIn);
  assert(saved.pending.retryIn > 0 && saved.pending.retryIn <= sent.retryIn);
  await db.query("update web_otp_codes set created_at=now()-interval '95 seconds', expires_at=now()+interval '85 seconds' where phone=$1", [phone]);
  const later = (await resume(challenge)).pending;
  assert(later.expiresIn > 0 && later.expiresIn <= 85 && later.retryIn === 0);
  assert.equal(numSent, 1);
  pass("Retoma el SMS vigente en el mismo navegador sin repetir el envío ni confirmar el teléfono");
  await json(await check(""), 400);
  await json(await check(challenge, code, "6390000020"), 400);
  assert.equal(attempt, 0);
  await json(await check(challenge, "111111"), 400);
  badNumber = true;
  await json(await check(challenge), 400);
  badNumber = false;
  fakeTest = true;
  await json(await check(challenge), 400);
  fakeTest = false;
  pass("No acepta otro teléfono, otra sesión, código incorrecto ni usuario de prueba");
  const dual = await Promise.all([check(challenge), check(challenge)]);
  assert.deepEqual(dual.map((r) => r.status).sort(), [200, 400]);
  const yes = dual.find((r) => r.status === 200);
  const auth = cookie(yes, sec.PHONE_COOKIE);
  const ok = await json(yes, 200);
  assert(ok.verified && ok.phone === phone && !JSON.stringify(ok).includes("private"));
  assert.equal((await resume(auth)).phone, phone);
  assert.equal((await resume(challenge)).pending, null);
  await json(await check(challenge), 400);
  assert.equal(await count(), 0);
  pass("Código de un solo uso. Verificar celular no crea ningún pedido");
  assert.deepEqual(computeTotals(180, "delivery", "cash"), { subtotal: 180, serviceFee: 0, deliveryFee: 35, total: 215 });
  assert.deepEqual(computeTotals(180, "delivery", "online"), { subtotal: 180, serviceFee: 11.7, deliveryFee: 35, total: 226.7 });
  assert.equal(formatMXN(226.7), "$226.70");
  assert.equal(computeTotals(207, "pickup", "cash").total, 207);
  assert.equal(computeTotals(207, "pickup", "online").total, 220.46);
  assert.equal(computeTotals(199.99, "delivery", "online").deliveryFee, 35);
  assert.equal(computeTotals(200, "delivery", "cash").total, 200);
  assert.equal(computeTotals(200, "delivery", "online").total, 213);
  assert.equal(computeTotals(45, "pickup", "online").total, 47.93);
  assert.equal(computeTotals(90, "pickup", "online").serviceFee, 5.85);
  assert.equal(savedServiceFee(145, 110, 35), 0);
  pass("Cargo del 6.5% solo en línea, redondeado una vez sobre productos, sin incluir el envío");

  // Las pruebas se ejecutan a cualquier hora. Avanza sólo el reloj de los handlers y el turno de prueba.
  const realNow = Date.now;
  const day = new Date(realNow() + 86400000).toISOString().slice(0, 10);
  const local = (time) => Date.parse(day + "T" + time + "-06:00");
  const at = (time) => { Date.now = () => local(time); };
  const shift = new Date(local("19:00:00"));
  await db.query("update daily_inventory set start_time=$1", [shift]);
  at("20:00:00");
  const timeOrder = async (token) => {
    await db.query("update web_orders set created_at=$1 where tracking_token=$2", [new Date(Date.now()), token]);
    return server.getOrderForPayment(token);
  };
  const post = (body, ck = auth) => orders.POST(reqFor(body, ck));
  await json(await post(payload, ""), 401);
  const onlinePickup = { ...payload, paymentMethod: "online", expectedTotal: 117.15 };
  await json(await post(onlinePickup, ""), 401);
  await json(await post({ ...payload, phone: "6390000011" }), 401);
  await json(await post(payload, sec.PHONE_COOKIE + "=" + sec.signToken("phone", { p: phone }, 2000)), 401);
  await json(await post({ ...payload, lines: [{ itemId: "agotado", qty: 1 }] }), 409);
  assert.equal(await count(), 0);
  pass("Inventario y confirmación obligatoria, incluidas las órdenes de pago en línea");
  assert.equal((await json(await post({ ...payload, paymentMethod: "online", serviceFee: 0 }), 409)).code, "PRICE_CHANGED");
  assert.equal((await json(await post({ ...onlinePickup, paymentMethod: "cash" }), 409)).code, "PRICE_CHANGED");
  assert.equal((await db.query("select id from web_orders")).rowCount, 0);
  pass("Cambiar entre pago al recibir y en línea exige confirmar el total correspondiente en ambos sentidos");
  await json(await post({ ...payload, expectedTotal: undefined }), 409);
  await json(await post({ ...payload, paymentMethod: "unknown" }), 400);
  await json(await post({ ...payload, requestedCollectionMethod: "online" }), 400);
  await json(await post({ ...onlinePickup, requestedCollectionMethod: "card" }), 400);
  await json(await post({ ...onlinePickup, requestedCollectionMethod: "cash" }), 400);
  await json(await post({ ...payload, requestedCollectionMethod: "card", expectedTotal: 117.15 }), 409);
  assert.equal(await count(), 0);
  pass("Bloquea métodos desconocidos y totales antiguos o alterados sin crear comandas");
  const results = await Promise.all([post(payload), post(payload)]);
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 201]);
  const [a, b] = await Promise.all(results.map((x) => x.json()));
  assert.equal(a.token, b.token);
  assert(!a.requiresPayment);
  assert.equal(await count(), 1);
  await json(await post(payload, ""), 401);
  const order = (
    await db.query(
      "select o.*,w.phone_verified,w.fulfillment,w.id as wid from orders o join web_orders w on o.id=w.pos_order_id",
    )
  ).rows[0];
  assert.equal(order.status, "pending");
  assert.equal(order.external_id, "web-" + order.wid);
  assert(order.phone_verified);
  assert.equal(Number(order.total), 110);
  assert.match(order.waiter_name, /Recoger/);
  const { rows: [line], rowCount } = await db.query("select * from order_items where order_id=$1 order by position", [order.id]);
  assert.equal(rowCount, 1);
  assert.equal((await server.getTracking(a.token)).serviceFee, 0);
  assert.equal(line.quantity, 2);
  assert.match(line.notes, /Sin cebolla/);
  assert.equal(line.extras[0].id, "queso");
  pass("Pedido web duplicado produce una sola comanda real en tablas de mesero y cocina con extras y notas");
  await db.query("update orders set status='preparing' where id=$1", [order.id]);
  assert.equal((await server.getTracking(a.token)).status, "preparing");
  await db.query("update orders set status='ready' where id=$1", [order.id]);
  assert.equal((await server.getTracking(a.token)).status, "ready");
  pass("El cliente ve preparación y pedido listo al actualizar cocina");
  const ship = {
    ...payload,
    mode: "delivery",
    expectedTotal: 145,
    requestId: uuid(),
    address: "Calle de prueba 123",
    lat: 28.19469,
    lng: -105.46573,
  };
  await json(await post({ ...ship, lat: 0 }), 422);
  const s = await json(await post(ship), 201);
  const track = await server.getTracking(s.token);
  assert.equal(track.requestedCollectionMethod, null);
  assert.equal(track.total, 145);
  assert.equal(track.serviceFee, 0);
  assert.equal(track.deliveryFee, 35);
  assert.equal(
    Number((await db.query("select total from orders where waiter_name like '%Domicilio%'")).rows[0].total),
    110,
  );
  pass("Domicilio cobra $35 de envío fuera de caja y rechaza puntos fuera de zona");
  const large = { ...payload, expectedTotal: 225, lines: [{ itemId: "1", qty: 5 }] };
  const onlineLarge = { ...large, paymentMethod: "online", expectedTotal: 239.63 };
  const pay = await json(await post({ ...onlineLarge, requestId: uuid() }), 201);
  assert.equal(pay.requiresPayment, true);
  assert.equal(await count(), 2);
  const w = await timeOrder(pay.token);
  assert.equal((await server.markPaid(w.id, "mock", "prueba", 239.62)).ok, false);
  assert.equal(await count(), 2);
  for (let i = 0; i < 2; i++) assert.equal((await server.markPaid(w.id, "mock", "prueba", 239.63)).ok, true);
  assert.equal(await count(), 3);
  pass("Bloquea diferencias de un centavo. Doble confirmación de pago agrega una sola comanda");

  const prepaid = await json(await post({ ...ship, requestId: uuid(), paymentMethod: "online", expectedTotal: 152.15 }), 201);
  assert(prepaid.requiresPayment);
  const online = await timeOrder(prepaid.token);
  await server.assertPayable(online);
  await server.markPaid(online.id, "mock", "con-envio", 152.15);
  const pos = (await db.query("select * from orders where external_id=$1", ["web-" + online.id])).rows[0];
  assert.equal(Number(pos.total), 117.15);
  assert.equal(pos.payments[0].amount, 117.15);
  assert.deepEqual(pos.paid_item_indices, [0, 1]);
  const onlineLines = await db.query("select * from order_items where order_id=$1 order by position", [pos.id]);
  assert.equal(onlineLines.rowCount, 2);
  const fee = onlineLines.rows[1];
  assert.equal(fee.menu_item_snapshot.category, "servicio");
  assert.equal(fee.menu_item_snapshot.price, 7.15);
  assert.deepEqual(fee.menu_item_snapshot.recipe, []);
  assert.equal(fee.menu_item_snapshot.preparationTime, 0);
  assert.equal(fee.quantity, 1);
  assert.equal((await server.getTracking(prepaid.token)).serviceFee, 7.15);
  const cashOrder = await server.getOrderForPayment(s.token);
  await server.markDelivered(cashOrder.id);
  await server.markDelivered(online.id);
  const cashPos = (await db.query("select * from orders where id=$1", [cashOrder.pos_order_id])).rows[0];
  assert.equal(cashPos.payments[0].amount, 110);
  assert.equal(cashPos.payments[0].method, "cash");
  assert.equal((await db.query("select id from order_items where order_id=$1", [cashPos.id])).rowCount, 1);
  assert.equal(cashPos.status, "completed");
  const stats = (await getStats()).periods.find((p) => p.key === "all");
  assert.equal(stats.webSales, 220);
  assert.equal(stats.deliveryFees, 70);
  assert.equal(stats.onlineDeliveryFees, 35);
  assert.equal(stats.serviceFees, 7.15);
  pass("Efectivo y pago en línea por debajo de $200. Caja y envío del repartidor cuadran al entregar");

  await server.markDelivered(order.wid, "card");
  await server.markDelivered(order.wid, "card");
  const terminal = (await db.query("select * from orders where id=$1", [order.id])).rows[0];
  assert.equal(terminal.status, "completed");
  assert.equal(terminal.payments.length, 1);
  assert.equal(terminal.payments[0].method, "card");
  assert.equal(terminal.payments[0].amount, 110);
  assert.equal(terminal.payments[0].cardAmount, 110);
  assert.deepEqual(terminal.paid_item_indices, [0]);
  const terminalView = (await server.listBackofficeOrders()).find((o) => o.id === order.wid);
  assert.equal(terminalView.posMethod, "card");
  assert.equal(terminalView.partialPayment, false);
  const collected = await server.getTracking(a.token);
  assert.equal(collected.total, 110);
  assert.equal(collected.serviceFee, 0);
  assert.equal(collected.paymentStatus, "paid");
  const afterTerminal = (await getStats()).periods.find((p) => p.key === "all");
  assert.equal(afterTerminal.webSales, 330);
  assert.equal(afterTerminal.serviceFees, 7.15);
  pass("La terminal física registra el importe sin cargo y un doble marcado de entrega no duplica el pago");

  at("22:29:59.999");
  const before = await currentStoreStatus();
  assert(before.acceptingOrders && !before.onlineRequired && before.changesInMs === 1);
  const cash = await json(await post({ ...large, requestedCollectionMethod: "cash", requestId: uuid() }), 201);
  assert(!cash.requiresPayment);
  assert.equal(await count(), 5);
  const recorded = await server.getOrderForPayment(cash.token);
  const pickup = (await db.query("select waiter_name from orders where id=$1", [recorded.pos_order_id])).rows[0];
  assert.match(pickup.waiter_name, /Recoger/);
  assert.match(pickup.waiter_name, /Efectivo/i);
  await db.query(`update orders set payments='[{"method":"card","amount":25,"cardAmount":25}]' where id=$1`, [recorded.pos_order_id]);
  await assert.rejects(server.markDelivered(recorded.id, "cash"), { code: "PARTIAL_PAYMENT" });
  const pendingCollection = (await server.listBackofficeOrders()).find((o) => o.id === recorded.id);
  assert(pendingCollection.partialPayment);
  await db.query(`update orders set status='completed', payment_method='card', payments='[{"method":"card","amount":225,"cardAmount":225}]' where id=$1`, [recorded.pos_order_id]);
  assert.equal((await server.getTracking(cash.token)).paymentStatus, "paid");
  const completedByWaiter = await server.getOrderForPayment(cash.token);
  assert.equal(completedByWaiter.collected_method, "card");
  assert.equal(completedByWaiter.payment_status, "paid");
  await server.markDelivered(recorded.id);
  await server.markDelivered(recorded.id, "cash");
  const finalPos = (await db.query("select payments from orders where id=$1", [recorded.pos_order_id])).rows[0];
  assert.deepEqual(finalPos.payments, [{ method: "card", amount: 225, cardAmount: 225 }]);
  pass("El repartidor ve el abono y no se duplica un pago que ya completó el mesero");
  at("22:30:00");
  const after = await currentStoreStatus();
  assert(after.acceptingOrders && after.onlineRequired);
  assert.equal((await json(await post({ ...payload, requestId: uuid() }), 409)).code, "ONLINE_REQUIRED");
  assert.equal((await json(await post({ ...large, requestId: uuid() }), 409)).code, "ONLINE_REQUIRED");
  for (const requestedCollectionMethod of ["cash", "card"]) {
    const blocked = await post({ ...ship, requestedCollectionMethod, requestId: uuid() });
    assert.equal((await json(blocked, 409)).code, "ONLINE_REQUIRED");
  }
  assert.equal(await count(), 5);
  pass("Efectivo y terminal sin límite de importe antes de las 22:30. Desde esa hora solo pago en línea");

  at("23:59:59");
  const last = await json(await post({ ...onlinePickup, requestId: uuid() }), 201);
  const late = await timeOrder(last.token);
  assert.equal((await currentStoreStatus()).changesInMs, 1000);
  assert.equal(server.paymentDeadline(late.created_at).getTime(), local("24:00:00"));
  assert.equal(server.paymentDeadline(new Date(local("20:10:00"))).getTime(), local("20:40:00"));
  await server.assertPayable(late);
  at("24:00:00");
  const closed = await currentStoreStatus();
  assert(closed.open && !closed.acceptingOrders);
  assert.equal((await json(await post({ ...onlinePickup, requestId: uuid() }), 409)).code, "CLOSED");
  await assert.rejects(server.assertPayable(late), { code: "PAYMENT_EXPIRED" });
  await server.markPaid(late.id, "mock", "tardio", 117.15);
  assert((await server.getTracking(last.token)).paidWaiting);
  assert.equal(await count(), 5);
  assert(!storeStatus(shift, local("20:00:00") + 86400000).acceptingOrders);
  pass("Medianoche cierra pedidos y pagos con caja abierta. Un pago tardío queda en revisión sin duplicar ni cocinar");
  at("20:00:00");
  // Pedido iniciado antes de la publicación. La cotización original ya estaba en la pasarela.
  const old = await json(await post({ ...onlineLarge, requestId: uuid() }), 201);
  const oldOrder = await timeOrder(old.token);
  await db.query("update web_orders set total=subtotal where id=$1", [oldOrder.id]);
  await server.markPaid(oldOrder.id, "mock", "historico", 225);
  const historic = await server.getTracking(old.token);
  assert.equal(historic.total, 225);
  assert.equal(historic.serviceFee, 0);
  const historicLines = await db.query("select i.* from order_items i join orders o on o.id=i.order_id where o.external_id=$1", ["web-" + oldOrder.id]);
  assert.equal(historicLines.rowCount, 1);
  pass("Un pago iniciado antes del cambio conserva su total y pasa a caja sin cargo retroactivo");

  // El cliente pide cómo pagar. La venta se liquida solo con el método confirmado al entregar.
  assert.equal(await count(), 6);
  for (const [requested, actual] of [["card", "card"], ["cash", "cash"], ["card", "cash"], ["cash", "card"]]) {
    const body = { ...ship, requestedCollectionMethod: requested, requestId: uuid() };
    const created = await json(await post(body), 201);
    assert(!created.requiresPayment);
    assert.equal((await json(await post(body), 200)).token, created.token);
    const web = await server.getOrderForPayment(created.token);
    const posForOrder = async () => (await db.query("select * from orders where id=$1", [web.pos_order_id])).rows[0];
    const boardForOrder = async () => (await server.listBackofficeOrders()).find((o) => o.id === web.id);
    const pending = await posForOrder();
    assert.match(pending.waiter_name, /Domicilio/);
    assert.match(pending.waiter_name, requested === "card" ? /Terminal/i : /Efectivo/i);
    assert.equal(Number(pending.total), 110);
    assert.deepEqual(pending.payments, []);
    assert.equal(web.requested_collection_method, requested);
    assert.equal(web.collected_method, null);
    assert.equal((await boardForOrder()).requestedCollectionMethod, requested);
    const tracking = await server.getTracking(created.token);
    assert.equal(tracking.requestedCollectionMethod, requested);
    assert.equal(tracking.paymentStatus, "pending");
    assert.equal(tracking.serviceFee, 0);
    assert.equal(tracking.deliveryFee, 35);
    assert.equal(tracking.total, 145);
    await server.startRoute(web.id);
    await assert.rejects(server.markDelivered(web.id), { code: "COLLECTION_REQUIRED" });
    assert.deepEqual((await posForOrder()).payments, []);
    await server.markDelivered(web.id, actual);
    await server.markDelivered(web.id, actual === "cash" ? "card" : "cash");
    const paid = await posForOrder();
    assert.equal(paid.status, "completed");
    assert.equal(paid.payments.length, 1);
    assert.equal(paid.payments[0].method, actual);
    assert.equal(paid.payments[0].amount, 110);
    const savedOrder = await server.getOrderForPayment(created.token);
    assert.equal(savedOrder.requested_collection_method, requested);
    assert.equal(savedOrder.collected_method, actual);
    assert.equal((await boardForOrder()).posMethod, actual);
    const delivered = await server.getTracking(created.token);
    assert.equal(delivered.posMethod, actual);
    assert.equal(delivered.paymentStatus, "paid");
    assert.equal(delivered.total, 145);
  }
  assert.equal(await count(), 10);
  pass("Contraentrega conserva la elección del cliente y registra una sola vez el cobro real en efectivo o terminal, sin envío ni servicio en caja");

  await db.query("update daily_inventory set end_time=now()");
  await json(await post({ ...payload, requestId: uuid() }), 409);
  assert.equal(await count(), 10);
  Date.now = realNow;
  pass("Día cerrado bloquea comanda");
  let pending = await send("6390000012");
  let ck = cookie(pending, sec.CHALLENGE_COOKIE);
  for (let i = 0; i < 5; i++) await json(await check(ck, "111111", "6390000012"), 400);
  await json(await check(ck, code, "6390000012"), 400);
  assert.equal((await resume(ck)).pending, null);
  await db.query("update web_otp_codes set created_at=now()-interval '2 minutes' where phone='6390000012'");
  pending = await send("6390000012");
  let ck2 = cookie(pending, sec.CHALLENGE_COOKIE);
  await json(await check(ck, code, "6390000012"), 400);
  await db.query("update web_otp_codes set expires_at=now()-interval '1 second' where phone='6390000012'");
  assert.equal((await resume(ck2)).pending, null);
  await json(await check(ck2, code, "6390000012"), 400);
  pass("Tope de intentos, sustitución y vencimiento de códigos");
  failSend = true;
  const failed = await send("6390000013");
  await json(failed, 503);
  assert(!failed.cookies.get(sec.CHALLENGE_COOKIE));
  failSend = false;
  await db.query(
    "insert into web_otp_codes(phone,code_hash,expires_at) select '6390000020','descope:sent',now() from generate_series(1,100)",
  );
  await json(await send("6390000015"), 429);
  pass("Fallo del proveedor y cuota mensual agotada sin aceptar ni derivar pedidos");
  process.env.SMS_PROVIDER = "textbelt-free";
  const test = await send("6390000016");
  const c = cookie(test, sec.CHALLENGE_COOKIE);
  await json(await check(c, freeCode, "6390000016"), 200);
  await json(await send("6390000017"), 429);
  pass("Alternativa de prueba limitada a un SMS por 24 horas");
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.end());
