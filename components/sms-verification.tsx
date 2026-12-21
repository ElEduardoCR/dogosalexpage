"use client";

import { useEffect, useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { formatPhone, normalizePhone } from "@/lib/pricing";

export interface KnownCustomer {
  name: string | null;
  lastAddress: string | null;
  lastAddressRefs: string | null;
  lastLat: number | null;
  lastLng: number | null;
}

type VerifyMethod = "sms" | "unavailable";
type Action = "send" | "verify" | "change";
type Session = { phone: string | null; customer: KnownCustomer | null; verifyMethod: VerifyMethod };

type Props = {
  canRequest?: boolean;
  disabled?: boolean;
  onVerified?: (phone: string, customer: KnownCustomer | null) => void;
  onReset?: () => void;
  onBusyChange?: (busy: boolean) => void;
};

/** Confirma el celular en este navegador. Nunca crea pedidos ni inicia pagos. */
export function SmsVerification({ canRequest = true, disabled = false, onVerified, onReset, onBusyChange }: Props) {
  const id = useId();
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const inFlight = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const [method, setMethod] = useState<VerifyMethod | null>(null);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [cooldown, setCooldown] = useState<{ phone: string; until: number } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizePhone(phone);
  const phoneOk = Boolean(normalized);
  const otpSent = !!normalized && normalized === sentTo;
  const isVerified = Boolean(verifiedPhone && normalized === verifiedPhone);

  const resendIn = cooldown?.phone === normalized ? secondsLeft : 0;

  // El navegador puede volver de la app de mensajes después de varios segundos.
  useEffect(() => {
    if (!cooldown) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((cooldown.until - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (!remaining) setCooldown(null);
    };
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [cooldown]);

  useEffect(() => {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 15_000);
    let mounted = true;
    fetch("/api/me", { cache: "no-store", signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("me");
        const data: Session = await res.json();
        if (!mounted) return;
        setMethod(data.verifyMethod === "sms" ? "sms" : "unavailable");
        if (data.phone) {
          setVerifiedPhone(data.phone);
          setPhone(data.phone);
          onVerified?.(data.phone, data.customer);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setMethod("unavailable");
        setError("No pudimos consultar tu celular. Revisa tu conexión y vuelve a intentar.");
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      mounted = false;
      clearTimeout(timeout);
      abort.abort();
    };
  }, [sessionAttempt, onVerified]);

  // El candado se toma antes del primer await, incluso si llegan dos toques juntos.
  const begin = (action: Action) => {
    if (disabled || inFlight.current) return false;
    inFlight.current = true;
    setBusy(action);
    onBusyChange?.(true);
    setError(null);
    return true;
  };

  const finish = () => {
    inFlight.current = false;
    setBusy(null);
    onBusyChange?.(false);
  };

  const sendCode = async () => {
    if (!normalized) return setError("Escribe tu celular a 10 dígitos.");
    if (method !== "sms" || resendIn > 0 || !canRequest || !begin("send")) return;
    try {
      const res = await fetch("/api/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalized, consent: true }),
        signal: AbortSignal.timeout?.(25_000),
      });
      const d = await res.json();
      const sent = res.ok && d.sent === true;
      const retry = Number.isFinite(d.retryIn) ? Math.ceil(d.retryIn) : sent ? 45 : 0;
      if (retry > 0) {
        setSecondsLeft(retry);
        setCooldown({ phone: normalized, until: Date.now() + retry * 1000 });
      }
      if (!sent) return setError(d.error || "No se pudo enviar el SMS. Intenta de nuevo.");
      setSentTo(normalized);
      setCode("");
      requestAnimationFrame(() => codeInput.current?.focus());
    } catch {
      setError("No pudimos confirmar el envío del SMS. Revisa tu conexión y vuelve a intentar.");
    } finally {
      finish();
    }
  };

  const verifyCode = async (value: string) => {
    if (!otpSent || value.length !== 6 || !normalized || !begin("verify")) return;
    try {
      const res = await fetch("/api/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: normalized, code: value }),
        signal: AbortSignal.timeout?.(20_000),
      });
      const d = await res.json();
      if (!res.ok || d.verified !== true || d.phone !== normalized) {
        setError(d.error || "No se pudo confirmar el código. Intenta de nuevo.");
        requestAnimationFrame(() => codeInput.current?.select());
        return;
      }
      setVerifiedPhone(normalized);
      setCooldown(null);
      setSentTo(null);
      setCode("");
      onVerified?.(normalized, d.customer ?? null);
    } catch {
      setError("No pudimos verificar el código. Revisa tu conexión y vuelve a intentar.");
    } finally {
      finish();
    }
  };

  const changePhone = async () => {
    if (!begin("change")) return;
    try {
      const res = await fetch("/api/me", { method: "DELETE", signal: AbortSignal.timeout?.(15_000) });
      if (!res.ok) throw new Error("me");
      setVerifiedPhone(null);
      setPhone("");
      setSentTo(null);
      setCode("");
      onReset?.();
    } catch {
      setError("No pudimos cambiar el celular. Revisa tu conexión y vuelve a intentar.");
    } finally {
      finish();
    }
  };

  const locked = disabled || !!busy;

  return (
    <div>
      {isVerified ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border-2 border-green-500/40 bg-green-50 px-3 py-1">
          <span role="status" className="flex items-center gap-2 text-sm font-semibold text-green-800">
            <CheckCircle2 aria-hidden className="h-4 w-4 shrink-0" />
            {formatPhone(verifiedPhone!)} confirmado
          </span>
          <button type="button" disabled={locked} onClick={changePhone} className="min-h-11 text-sm font-semibold text-ink-700 underline">
            {busy === "change" ? "Cambiando…" : "Cambiar"}
          </button>
        </div>
      ) : method === null ? (
        <div role="status" className="flex items-center gap-2 py-3 text-sm text-ink-600">
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> Consultando tu celular…
        </div>
      ) : method === "unavailable" ? (
        <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
          <p role="alert">{error || "La verificación por SMS no está disponible en este momento. Intenta más tarde."}</p>
          <button
            type="button"
            className="mt-2 min-h-11 rounded-full bg-ink-900 px-4 font-bold text-white"
            onClick={() => {
              setError(null);
              setMethod(null);
              setSessionAttempt((n) => n + 1);
            }}
          >
            Volver a intentar
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-ink-700" htmlFor={id + "-phone"}>Tu celular</label>
            <div className="mt-1.5 flex flex-col gap-2 min-[390px]:flex-row">
              <input
                id={id + "-phone"}
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                aria-describedby={id + "-consent"}
                value={phone}
                maxLength={24}
                disabled={locked}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (normalizePhone(e.target.value) !== normalized) {
                    setCode("");
                    setError(null);
                  }
                }}
                placeholder="10 dígitos"
                className="min-h-12 w-full min-w-0 rounded-2xl border-2 border-ink-200 bg-white px-3 text-base outline-none focus:border-brand-500"
              />
              <button
                type="button"
                aria-describedby={id + "-consent"}
                onClick={sendCode}
                disabled={!phoneOk || locked || resendIn > 0 || !canRequest}
                className="min-h-12 shrink-0 rounded-2xl bg-ink-900 px-3 text-sm font-bold text-cream disabled:opacity-50"
              >
                {busy === "send" ? "Enviando…" : resendIn > 0 ? `Espera ${resendIn} s` : otpSent ? "Reenviar código" : "Enviar código"}
              </button>
            </div>
            <p id={id + "-consent"} className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-ink-600">
              <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              Al pulsar el botón, aceptas recibir un solo SMS de Dogos El Alex con tu código. Cada reenvío solicita otro SMS.
            </p>
          </div>
          {otpSent && (
            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
              <label className="block text-sm font-bold text-ink-800" htmlFor={id + "-otp"}>Código de 6 dígitos</label>
              <p role="status" id={id + "-status"} className="mt-1 text-sm text-ink-700">
                {busy === "verify" ? "Verificando el código…" : `Enviamos un SMS al ${formatPhone(normalized!)}. El código vence en 3 minutos.`}
              </p>
              <input
                ref={codeInput}
                id={id + "-otp"}
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-describedby={id + "-status"}
                aria-invalid={!!error}
                value={code}
                readOnly={locked}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(v);
                  setError(null);
                  if (v.length === 6 && v !== code) void verifyCode(v);
                }}
                placeholder="••••••"
                className="mt-2 w-full rounded-2xl border-2 border-brand-400 bg-white px-4 py-3 text-center font-display text-2xl tracking-[0.5em] outline-none focus:border-brand-600"
              />
              {code.length === 6 && !busy && (
                <button type="button" onClick={() => verifyCode(code)} className="min-h-11 w-full text-sm font-bold text-ink-700 underline">
                  Volver a verificar el código
                </button>
              )}
            </motion.div>
          )}
        </div>
      )}
      {(method !== "unavailable" || isVerified) && error && (
        <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>
      )}
    </div>
  );
}
