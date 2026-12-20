"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, CheckCircle2, Loader2, Send, ShieldCheck, CreditCard, Banknote, MessageCircle } from "lucide-react";
import { useCart } from "@/lib/store";
import { formatMXN } from "@/lib/menu";
import { computeTotals, formatPhone, normalizePhone } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { LocationPicker, type LatLng } from "./location-picker";
import { checkDeliveryZone, DELIVERY_MAX_KM } from "@/lib/zone";
import { buildOrderWhatsAppUrl } from "@/lib/whatsapp";
import { useMenu } from "./menu-provider";

interface KnownCustomer {
  name: string | null;
  lastAddress: string | null;
  lastAddressRefs: string | null;
  lastLat: number | null;
  lastLng: number | null;
}

type VerifyMethod = "whatsapp" | "sms" | "dev" | "manual";
type WaPending = { code: string; link: string; shareContact?: boolean };

export function CheckoutForm({
  onBack,
  onPlaced,
}: {
  onBack: () => void;
  onPlaced: (token: string, code: string) => void;
}) {
  const lines = useCart((s) => s.lines);
  const mode = useCart((s) => s.mode) ?? "pickup";
  const subtotal = useCart((s) => s.subtotal());
  const { status } = useMenu();
  const totals = computeTotals(subtotal, mode);
  // forceOtp: el servidor pidió confirmar el número (p. ej. cambió un precio y bajó de $200)
  const [forceOtp, setForceOtp] = useState(false);
  const needsOtp = !totals.online || forceOtp;
  // Mismo id si se reintenta el envío tras perder la conexión → el servidor no duplica el pedido
  const requestId = useRef<string | null>(null);

  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "send" | "verify" | "submit">(null);
  const [resendIn, setResendIn] = useState(0);
  // null = aún no sabemos (no mostrar el SMS por error mientras carga)
  const [method, setMethod] = useState<VerifyMethod | null>(null);
  const [wa, setWa] = useState<WaPending | null>(null);
  const [waNote, setWaNote] = useState<string | null>(null);
  const [manualSent, setManualSent] = useState(false);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [addressRefs, setAddressRefs] = useState("");
  const [addressTouched, setAddressTouched] = useState(false);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizePhone(phone);
  const phoneOk = Boolean(normalized);
  const isVerified = Boolean(verifiedPhone && normalized === verifiedPhone);

  const applyCustomer = (c: KnownCustomer | null) => {
    if (!c) return;
    if (c.name) setName((n) => n || c.name!);
    if (c.lastAddress) {
      setAddress((a) => a || c.lastAddress!);
      setAddressTouched(true);
    }
    if (c.lastAddressRefs) setAddressRefs((r) => r || c.lastAddressRefs!);
    if (c.lastLat != null && c.lastLng != null) setPin((p) => p ?? { lat: c.lastLat!, lng: c.lastLng! });
  };

  type WaStatus = {
    status: "none" | "pending" | "expired" | "verified";
    shareContact?: boolean;
    code?: string | null;
    link?: string | null;
    phone?: string;
    waName?: string | null;
    customer?: KnownCustomer | null;
  };
  const applyWaVerified = (d: WaStatus) => {
    if (!d.phone) return;
    setPhone((typed) => {
      const t = normalizePhone(typed);
      if (t && t !== d.phone) setWaNote(`Usaremos el número de tu WhatsApp: ${formatPhone(d.phone!)}.`);
      return d.phone!;
    });
    setVerifiedPhone(d.phone);
    setWa(null);
    applyCustomer(d.customer ?? null);
    if (d.waName) setName((n) => n || String(d.waName).slice(0, 60));
  };

  // ¿Ya confirmó su celular en este dispositivo? ¿Dejó una confirmación por WhatsApp a medias?
  const loadMe = () =>
    fetch("/api/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("me"))))
      .then((d: { phone: string | null; customer: KnownCustomer | null; verifyMethod?: VerifyMethod }) => {
        setMethod(d.verifyMethod ?? "dev");
        if (d.phone) {
          setVerifiedPhone(d.phone);
          setPhone(d.phone);
          applyCustomer(d.customer);
        }
      });
  useEffect(() => {
    fetch("/api/verify/whatsapp/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: WaStatus | null) => {
        if (d?.status === "pending" && d.code && d.link) setWa({ code: d.code, link: d.link, shareContact: d.shareContact });
        else if (d?.status === "verified") applyWaVerified(d);
      })
      .catch(() => {});
    // Si falla (red lenta), reintentamos; como último recurso, el método que diga el servidor al pedir código
    loadMe().catch(() => setTimeout(() => loadMe().catch(() => setMethod("dev")), 3000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const sendCode = async () => {
    if (!normalized) return setError("Escribe tu celular a 10 dígitos.");
    setBusy("send");
    setError(null);
    try {
      const res = await fetch("/api/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalized }),
      });
      const d = await res.json();
      if (!res.ok) {
        // El servidor usa WhatsApp (no SMS): cambiar a esa opción
        if (d.code === "NOT_FOUND") return setMethod("whatsapp");
        setError(d.error ?? "No se pudo enviar el código.");
        return;
      }
      setOtpSent(true);
      setCode("");
      setDevCode(d.devCode ?? null);
      setResendIn(45);
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
    } finally {
      setBusy(null);
    }
  };

  // ── Confirmación por WhatsApp (gratis): el cliente nos manda el código ──
  const startWhatsApp = async () => {
    setBusy("send");
    setError(null);
    try {
      const res = await fetch("/api/verify/whatsapp/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalized }),
      });
      const d = await res.json();
      if (!res.ok) return setError(d.error ?? "No se pudo iniciar la confirmación.");
      setWa({ code: d.code, link: d.link });
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!wa) return;
    let stop = false;
    const check = async () => {
      try {
        const res = await fetch("/api/verify/whatsapp/status", { cache: "no-store" });
        if (!res.ok) return;
        const d: WaStatus = await res.json();
        if (stop) return;
        if (d.status === "verified") {
          stop = true;
          applyWaVerified(d);
        } else if (d.status === "pending" && d.shareContact) {
          setWa((w) => (w && !w.shareContact ? { ...w, shareContact: true } : w));
        } else if (d.status === "expired" || d.status === "none") {
          stop = true;
          setWa(null);
          setError("Se venció el código. Toca otra vez «Confirmar con WhatsApp».");
        }
      } catch {}
    };
    const t = setInterval(check, 2500);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stop = true;
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wa]);

  const verifyCode = async (value = code) => {
    if (value.length !== 6 || !normalized) return;
    setBusy("verify");
    setError(null);
    try {
      const res = await fetch("/api/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalized, code: value }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error ?? "Código incorrecto.");
        return;
      }
      setVerifiedPhone(normalized);
      setOtpSent(false);
      setDevCode(null);
      applyCustomer(d.customer);
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
    } finally {
      setBusy(null);
    }
  };

  const changePhone = async () => {
    await fetch("/api/me", { method: "DELETE" }).catch(() => {});
    setVerifiedPhone(null);
    setPhone("");
    setOtpSent(false);
    setCode("");
    setWa(null);
    setWaNote(null);
  };

  // Respaldo: pedidos chicos por mensaje de WhatsApp (sin confirmación automática)
  const manual = needsOtp && method === "manual";
  const unlocked = !needsOtp || isVerified || manual;
  const zone = mode === "delivery" && pin ? checkDeliveryZone(pin) : null;

  const validation = useMemo(() => {
    if (!status.acceptingOrders) return "Estamos cerrados en este momento.";
    if (!phoneOk) return "Escribe tu celular a 10 dígitos.";
    if (needsOtp && !isVerified && !manual) {
      return method === "whatsapp" ? "Confirma tu número por WhatsApp." : "Confirma tu celular con el código.";
    }
    if (name.trim().length < 2) return "Escribe tu nombre.";
    if (mode === "delivery") {
      if (!pin) return "Marca tu ubicación en el mapa.";
      if (zone && !zone.ok) return zone.message;
      if (address.trim().length < 6) return "Escribe tu dirección (calle, número y colonia).";
    }
    return null;
  }, [status.acceptingOrders, phoneOk, needsOtp, isVerified, manual, method, name, mode, pin, address, zone]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validation) return setError(validation);
    if (manual) {
      // Se abre WhatsApp con el pedido ya escrito; el negocio lo captura como siempre
      window.open(
        buildOrderWhatsAppUrl({
          mode,
          name: name.trim(),
          phone: normalized!,
          lines: lines.map((l) => ({ qty: l.qty, name: l.name, unitPrice: l.unitPrice, extras: l.extras, notes: l.notes })),
          address: mode === "delivery" ? address : undefined,
          addressRefs: mode === "delivery" ? addressRefs : undefined,
          pin: mode === "delivery" ? pin : null,
          notes,
        }),
        "_blank",
        "noopener",
      );
      setError(null);
      setManualSent(true);
      return;
    }
    setBusy("submit");
    setError(null);
    requestId.current ??= crypto.randomUUID();
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          name,
          phone: normalized,
          lines: lines.map((l) => ({
            itemId: l.itemId,
            qty: l.qty,
            extraIds: l.extras.map((x) => x.id),
            notes: l.notes,
          })),
          address: mode === "delivery" ? address : undefined,
          addressRefs: mode === "delivery" ? addressRefs : undefined,
          lat: mode === "delivery" ? pin?.lat ?? null : null,
          lng: mode === "delivery" ? pin?.lng ?? null : null,
          notes,
          requestId: requestId.current,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status < 500) requestId.current = null; // no se creó: el siguiente envío es otro intento
        if (d.code === "PHONE_NOT_VERIFIED") {
          setVerifiedPhone(null);
          setForceOtp(true);
        }
        setError(d.error ?? "No se pudo crear el pedido.");
        return;
      }
      requestId.current = null;
      onPlaced(d.token, d.code);
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {/* Celular */}
      <div>
        <Label>Tu celular</Label>
        {isVerified ? (
          <div className="mt-1.5 flex items-center justify-between rounded-2xl border-2 border-green-500/40 bg-green-50 px-4 py-3">
            <span className="flex items-center gap-2 text-sm font-semibold text-green-800">
              <CheckCircle2 className="h-4 w-4" />
              {formatPhone(verifiedPhone!)} confirmado
            </span>
            <button type="button" onClick={changePhone} className="text-xs font-semibold text-ink-500 underline">
              Cambiar
            </button>
          </div>
        ) : needsOtp && method === null ? (
          <div className="mt-1.5 flex items-center gap-2 rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-sm text-ink-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
          </div>
        ) : manual ? (
          <div className="mt-1.5 space-y-2">
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              aria-label="Tu celular"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 14))}
              placeholder="10 dígitos"
              className="w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-base outline-none focus:border-brand-500 sm:text-sm"
            />
            <p className="text-xs text-ink-500">
              Al terminar te abrimos WhatsApp con tu pedido ya escrito: sólo envíalo y te confirmamos por ahí.
            </p>
          </div>
        ) : needsOtp && method === "whatsapp" ? (
          <WhatsAppConfirm
            phone={phone}
            onPhone={(v) => {
              setPhone(v);
              setError(null);
            }}
            wa={wa}
            busy={busy === "send"}
            onStart={startWhatsApp}
            onCancel={() => {
              setWa(null);
              fetch("/api/verify/whatsapp/status", { method: "DELETE" }).catch(() => {});
            }}
          />
        ) : (
          <>
            <div className="mt-1.5 flex gap-2">
              <input
                type="tel"
                aria-label="Tu celular"
                inputMode="numeric"
                autoComplete="tel-national"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setOtpSent(false);
                  setError(null);
                }}
                placeholder="10 dígitos"
                className="w-full min-w-0 rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-sm outline-none focus:border-brand-500"
              />
              {needsOtp && (
                <button
                  type="button"
                  onClick={sendCode}
                  disabled={!phoneOk || busy === "send" || resendIn > 0}
                  className="shrink-0 rounded-2xl bg-ink-900 px-4 text-sm font-bold text-cream disabled:opacity-40"
                >
                  {busy === "send" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : otpSent ? (
                    resendIn > 0 ? `${resendIn}s` : "Reenviar"
                  ) : (
                    "Enviar código"
                  )}
                </button>
              )}
            </div>
            {needsOtp && !otpSent && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-500">
                <ShieldCheck className="h-3.5 w-3.5 text-brand-500" />
                Te mandamos un SMS con un código para confirmar tu pedido.
              </p>
            )}
            {needsOtp && otpSent && (
              <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="mt-3">
                <Label>Código que te llegó por SMS</Label>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-label="Código de 6 dígitos"
                  maxLength={6}
                  value={code}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                    setCode(v);
                    if (v.length === 6) verifyCode(v);
                  }}
                  placeholder="••••••"
                  className="mt-1.5 w-full rounded-2xl border-2 border-brand-400 bg-white px-4 py-3 text-center font-display text-2xl tracking-[0.5em] outline-none focus:border-brand-500"
                />
                {busy === "verify" && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-ink-500">
                    <Loader2 className="h-3 w-3 animate-spin" /> Verificando…
                  </p>
                )}
                {devCode && (
                  <p className="mt-1 text-xs text-ink-400">Modo prueba (sin SMS configurado): código {devCode}</p>
                )}
              </motion.div>
            )}
          </>
        )}
      </div>

      {waNote && isVerified && <p className="-mt-3 text-xs text-ink-500">{waNote}</p>}

      {unlocked && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
          <div>
            <Label>Tu nombre</Label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 60))}
              autoComplete="given-name"
              aria-label="Tu nombre"
              placeholder="¿A nombre de quién?"
              className="mt-1.5 w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-sm outline-none focus:border-brand-500"
            />
          </div>

          {mode === "delivery" && (
            <div className="space-y-3">
              <div>
                <Label>Tu ubicación en el mapa</Label>
                <LocationPicker
                  value={pin}
                  onChange={setPin}
                  onAddressSuggestion={(a) => {
                    if (!addressTouched) setAddress(a);
                  }}
                />
                {zone && !zone.ok ? (
                  <p className="mt-1 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{zone.message}</p>
                ) : (
                  <p className="mt-1 text-xs text-ink-500">Entregamos sólo en Cd. Delicias, hasta {DELIVERY_MAX_KM} km del local.</p>
                )}
                {process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY && (
                  <p className="mt-1 text-xs text-ink-500">Mueve el mapa hasta que el pin quede en tu puerta.</p>
                )}
              </div>
              <div>
                <Label>Dirección escrita</Label>
                <input
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value.slice(0, 200));
                    setAddressTouched(true);
                  }}
                  autoComplete="street-address"
                  aria-label="Dirección escrita"
                  placeholder="Calle, número y colonia"
                  className="mt-1.5 w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-sm outline-none focus:border-brand-500"
                />
              </div>
              <div>
                <Label className="text-ink-400">Referencias (opcional)</Label>
                <input
                  value={addressRefs}
                  onChange={(e) => setAddressRefs(e.target.value.slice(0, 200))}
                  placeholder="Casa azul, portón negro, junto a la tienda…"
                  aria-label="Referencias de la dirección"
                  className="mt-1.5 w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-sm outline-none focus:border-brand-500"
                />
              </div>
            </div>
          )}

          <div>
            <Label className="text-ink-400">Notas del pedido (opcional)</Label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value.slice(0, 300))}
              rows={2}
              placeholder="Algo que debamos saber"
              aria-label="Notas del pedido"
              className="mt-1.5 w-full resize-none rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-sm text-ink-900 outline-none transition-colors focus:border-brand-500"
            />
          </div>
        </motion.div>
      )}

      {/* Resumen */}
      <div className="rounded-2xl border border-dashed border-brand-300 bg-brand-50/50 p-4 text-sm">
        <Row label="Subtotal" value={formatMXN(totals.subtotal)} />
        {mode === "delivery" && (
          <Row label="Envío" value={totals.deliveryFee ? formatMXN(totals.deliveryFee) : "¡Gratis!"} />
        )}
        <div className="mt-2 flex items-end justify-between border-t border-dashed border-brand-200 pt-2">
          <span className="font-display text-xl text-ink-900">Total</span>
          <span className="font-display text-2xl text-brand-500">{formatMXN(totals.total)}</span>
        </div>
        <div className="mt-3 flex items-start gap-2 text-xs text-ink-600">
          {totals.online ? (
            <>
              <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
              Pedidos desde $200 se pagan en línea: Apple Pay, Google Pay o Mercado Pago. No hay cancelaciones ni devoluciones.
            </>
          ) : (
            <>
              <Banknote className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
              Pagas en efectivo {mode === "delivery" ? "al recibir" : "al recoger"}.
            </>
          )}
        </div>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-600">{error}</p>}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center justify-center gap-1 rounded-full border-2 border-ink-200 bg-white px-5 py-3 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver
        </button>
        <motion.button
          type="submit"
          whileTap={{ scale: 0.98 }}
          disabled={busy === "submit" || !unlocked}
          className={cn("btn-primary flex-1", (!unlocked || validation) && "opacity-60")}
        >
          {busy === "submit" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <Send className="h-4 w-4" />
              {totals.online ? "Continuar al pago" : manual ? "Enviar pedido por WhatsApp" : "Hacer pedido"}
            </>
          )}
        </motion.button>
      </div>
      {manualSent && (
        <p className="rounded-2xl bg-green-50 p-3 text-center text-sm font-semibold text-green-800">
          Te abrimos WhatsApp con tu pedido. Envía el mensaje y te confirmamos por ahí. 🌭
        </p>
      )}
      <p className="text-center text-[11px] text-ink-400">
        Al pedir aceptas nuestro{" "}
        <a href="/privacidad" target="_blank" className="underline">
          aviso de privacidad
        </a>
        .
      </p>
    </form>
  );
}

function WhatsAppConfirm({
  phone,
  onPhone,
  wa,
  busy,
  onStart,
  onCancel,
}: {
  phone: string;
  onPhone: (v: string) => void;
  wa: WaPending | null;
  busy: boolean;
  onStart: () => void;
  onCancel: () => void;
}) {
  if (wa) {
    return (
      <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="mt-1.5 rounded-2xl border-2 border-[#25D366]/50 bg-[#25D366]/5 p-4">
        <ol className="space-y-1 text-sm text-ink-700">
          <li>
            <b>1.</b> Toca el botón: se abre WhatsApp con el mensaje ya escrito.
          </li>
          <li>
            <b>2.</b> Sólo envíalo y regresa a esta página: se confirma sola en unos segundos.
          </li>
        </ol>
        <a
          href={wa.link}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex items-center justify-center gap-2 rounded-full bg-[#25D366] py-3 text-sm font-bold text-white"
        >
          <MessageCircle className="h-4 w-4" /> Enviar mensaje por WhatsApp
        </a>
        <p className="mt-3 flex items-center justify-center gap-2 text-xs text-ink-500">
          <Loader2 className="h-3 w-3 animate-spin" />{" "}
          {wa.shareContact ? (
            <>En WhatsApp toca <b>«Compartir»</b> para mandarnos tu número.</>
          ) : (
            <>Esperando tu mensaje… código <b className="font-mono">{wa.code}</b></>
          )}
        </p>
        <button type="button" onClick={onCancel} className="mx-auto mt-2 block text-xs font-semibold text-ink-400 underline">
          Cancelar
        </button>
      </motion.div>
    );
  }
  return (
    <>
      <input
        type="tel"
                aria-label="Tu celular"
        inputMode="numeric"
        autoComplete="tel-national"
        value={phone}
        onChange={(e) => onPhone(e.target.value)}
        placeholder="10 dígitos"
        className="mt-1.5 w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-sm outline-none focus:border-brand-500"
      />
      <button
        type="button"
        onClick={onStart}
        disabled={busy || !normalizePhone(phone)}
        className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-[#25D366] py-3 text-sm font-bold text-white disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
        Confirmar con WhatsApp
      </button>
      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-500">
        <ShieldCheck className="h-3.5 w-3.5 text-brand-500" />
        Nos mandas un mensaje ya escrito y queda confirmado. Gratis, sin códigos por SMS.
      </p>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-600">{label}</span>
      <span className="font-semibold text-ink-900">{value}</span>
    </div>
  );
}

function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block text-xs font-bold uppercase tracking-wider text-ink-700", className)}>
      {children}
    </label>
  );
}
