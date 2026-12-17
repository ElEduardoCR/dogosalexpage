"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, CheckCircle2, Loader2, Send, ShieldCheck, CreditCard, Banknote } from "lucide-react";
import { useCart } from "@/lib/store";
import { formatMXN } from "@/lib/menu";
import { computeTotals, formatPhone, normalizePhone } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { LocationPicker, type LatLng } from "./location-picker";
import { useMenu } from "./menu-provider";

interface KnownCustomer {
  name: string | null;
  lastAddress: string | null;
  lastAddressRefs: string | null;
  lastLat: number | null;
  lastLng: number | null;
}

const MAPS_ON = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY);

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
  const needsOtp = !totals.online;

  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "send" | "verify" | "submit">(null);
  const [resendIn, setResendIn] = useState(0);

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

  // ¿Ya confirmó su celular en este dispositivo?
  useEffect(() => {
    fetch("/api/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { phone: string | null; customer: KnownCustomer | null }) => {
        if (d.phone) {
          setVerifiedPhone(d.phone);
          setPhone(d.phone);
          applyCustomer(d.customer);
        }
      })
      .catch(() => {});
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
  };

  const unlocked = !needsOtp || isVerified;

  const validation = useMemo(() => {
    if (!status.acceptingOrders) return "Estamos cerrados en este momento.";
    if (!phoneOk) return "Escribe tu celular a 10 dígitos.";
    if (needsOtp && !isVerified) return "Confirma tu celular con el código.";
    if (name.trim().length < 2) return "Escribe tu nombre.";
    if (mode === "delivery") {
      if (MAPS_ON && !pin) return "Marca tu ubicación en el mapa.";
      if (address.trim().length < 6) return "Escribe tu dirección (calle, número y colonia).";
    }
    return null;
  }, [status.acceptingOrders, phoneOk, needsOtp, isVerified, name, mode, pin, address]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validation) return setError(validation);
    setBusy("submit");
    setError(null);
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
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        if (d.code === "PHONE_NOT_VERIFIED") setVerifiedPhone(null);
        setError(d.error ?? "No se pudo crear el pedido.");
        return;
      }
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
        ) : (
          <>
            <div className="mt-1.5 flex gap-2">
              <input
                type="tel"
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

      {unlocked && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
          <div>
            <Label>Tu nombre</Label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 60))}
              autoComplete="given-name"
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
                {MAPS_ON && (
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
              Pedidos desde $200 se pagan en línea: Apple Pay, Google Pay o Mercado Pago.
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
              {totals.online ? "Continuar al pago" : "Hacer pedido"}
            </>
          )}
        </motion.button>
      </div>
    </form>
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
