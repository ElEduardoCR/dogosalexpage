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
  const post = (body, ck = auth) => orders.POST(reqFor(body, ck));
  await json(await post(payload, ""), 401);
  await json(await post({ ...payload, lines: [{ itemId: "1", qty: 5 }] }, ""), 401);
  await json(await post({ ...payload, phone: "6390000011" }), 401);
  await json(await post(payload, sec.PHONE_COOKIE + "=" + sec.signToken("phone", { p: phone }, 2000)), 401);
  await json(await post({ ...payload, lines: [{ itemId: "agotado", qty: 1 }] }), 409);
  assert.equal(await count(), 0);
  pass("Inventario y confirmación obligatoria, incluidas las órdenes de pago en línea");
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
  const line = (await db.query("select * from order_items where order_id=$1", [order.id])).rows[0];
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
    requestId: uuid(),
    address: "Calle de prueba 123",
    lat: 28.19469,
    lng: -105.46573,
  };
  await json(await post({ ...ship, lat: 0 }), 422);
  const s = await json(await post(ship), 201);
  const track = await server.getTracking(s.token);
  assert.equal(track.total, 145);
  assert.equal(track.deliveryFee, 35);
  assert.equal(
    Number((await db.query("select total from orders where waiter_name like '%Domicilio%'")).rows[0].total),
    110,
  );
  pass("Domicilio cobra $35 de envío fuera de caja y rechaza puntos fuera de zona");
  const pay = await json(await post({ ...payload, requestId: uuid(), lines: [{ itemId: "1", qty: 5 }] }), 201);
  assert.equal(pay.requiresPayment, true);
  assert.equal(await count(), 2);
  const w = await server.getOrderForPayment(pay.token);
  assert.equal((await server.markPaid(w.id, "mock", "prueba", 224)).ok, false);
  assert.equal(await count(), 2);
  for (let i = 0; i < 2; i++) assert.equal((await server.markPaid(w.id, "mock", "prueba", 225)).ok, true);
  assert.equal(await count(), 3);
  pass("Pago en línea, importe incorrecto bloqueado. Doble confirmación de pago agrega una sola comanda");
  await db.query("update daily_inventory set end_time=now()");
  await json(await post({ ...payload, requestId: uuid() }), 409);
  assert.equal(await count(), 3);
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
