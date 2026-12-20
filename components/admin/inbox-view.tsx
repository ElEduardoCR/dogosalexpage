"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, Bot, Check, CheckCheck, Clock, Download, FileText, Loader2, MapPin, Phone, Search, Send,
} from "lucide-react";
import { toast } from "sonner";
import type { InboxMessage, ThreadSummary } from "@/lib/server/inbox";
import { formatPhone } from "@/lib/pricing";
import { cn } from "@/lib/utils";

const TZ = "America/Chihuahua";
const QUICK = ["¡Hola! ¿En qué te ayudamos? 🌭", "Tu pedido ya va en camino 🛵", "¡Gracias por tu preferencia! 🙌"];

const displayName = (t: ThreadSummary) =>
  t.customerName || t.name || (t.phone ? formatPhone(t.phone) : t.waId ? `+${t.waId}` : "Cliente de WhatsApp");

/** ¿Alguien está viendo la pantalla? (para no marcar como leído ni gastar consultas en segundo plano) */
const looking = () => typeof document !== "undefined" && document.visibilityState === "visible" && document.hasFocus();

/** Repite fn cada ms mientras la pantalla esté visible; al volver, consulta de inmediato. */
function usePolling(fn: () => void, ms: number) {
  useEffect(() => {
    fn();
    const t = setInterval(() => document.visibilityState === "visible" && fn(), ms);
    const wake = () => document.visibilityState === "visible" && fn();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [fn, ms]);
}

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date().toLocaleDateString("es-MX", { timeZone: TZ });
  const day = d.toLocaleDateString("es-MX", { timeZone: TZ });
  return day === today
    ? d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", timeZone: TZ })
    : d.toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: TZ });
}

/** Bandeja de WhatsApp: leer y contestar a los clientes desde el back office. */
export function InboxView() {
  const [threads, setThreads] = useState<ThreadSummary[] | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState(""); // búsqueda ya "asentada" (300 ms sin teclear)
  const [sel, setSel] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const loadList = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const res = await fetch(`/api/admin/inbox?q=${encodeURIComponent(query)}`, { cache: "no-store" });
      if (res.status === 401) return window.location.reload();
      if (mine !== seq.current) return; // llegó tarde: hay una búsqueda más nueva
      if (!res.ok) return setFailed(true);
      const d = await res.json();
      setThreads(d.threads);
      setFailed(false);
    } catch {
      if (mine === seq.current) setFailed(true);
    }
  }, [query]);

  usePolling(loadList, 8000);

  // La conversación abierta va en la URL (?c=<id>): así "atrás" del teléfono regresa a la lista
  useEffect(() => {
    const sync = () => setSel(new URLSearchParams(window.location.search).get("c"));
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const open = (id: string) => {
    if (id === sel) return;
    window.history.pushState({ c: id }, "", `?c=${id}`);
    setSel(id);
  };
  const close = () => {
    if (window.history.state?.c) window.history.back();
    else {
      window.history.replaceState(null, "", window.location.pathname);
      setSel(null);
    }
  };

  return (
    <div className="mx-auto flex h-[100dvh] max-w-5xl flex-col lg:flex-row lg:gap-4 lg:px-4 lg:py-4">
      {/* Lista */}
      <section className={cn("flex min-h-0 flex-1 flex-col lg:max-w-sm", sel && "hidden lg:flex")}>
        <div className="flex items-center gap-3 px-4 pb-3 pt-5">
          <Link href="/repartidor" className="rounded-full bg-white p-2 shadow-sm" aria-label="Volver">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="font-display text-3xl text-ink-900">Mensajes</h1>
        </div>
        <div className="px-4 pb-3">
          <label className="flex items-center gap-2 rounded-2xl border-2 border-ink-200 bg-white px-3 py-2">
            <Search className="h-4 w-4 text-ink-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar nombre o celular"
              aria-label="Buscar conversación"
              className="w-full bg-transparent text-base outline-none sm:text-sm"
            />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
          {!threads ? (
            <p className="py-16 text-center text-sm text-ink-500">
              {failed ? "No se pudieron cargar los mensajes. Revisa tu conexión." : "Cargando…"}
            </p>
          ) : threads.length === 0 ? (
            <p className="py-16 text-center text-sm text-ink-500">Todavía no hay mensajes de clientes.</p>
          ) : (
            <ul className="space-y-1">
              {threads.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => open(t.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-white",
                      sel === t.id && "bg-white shadow-sm",
                    )}
                  >
                    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15 font-bold text-[#128C7E]">
                      {displayName(t).replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/g, "").slice(0, 1).toUpperCase() || "?"}
                      {t.canReply && (
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-cream bg-green-500" title="Puedes contestar" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={cn("truncate text-sm text-ink-900", t.unread > 0 ? "font-bold" : "font-semibold")}>
                          {displayName(t)}
                        </span>
                        <span className="shrink-0 text-[11px] text-ink-400">{when(t.lastMessageAt)}</span>
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className={cn("truncate text-xs", t.unread > 0 ? "font-semibold text-ink-800" : "text-ink-500")}>
                          {t.lastPreview ?? ""}
                        </span>
                        {t.unread > 0 && (
                          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#25D366] px-1.5 text-[11px] font-bold text-white">
                            {t.unread}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Conversación */}
      <section className={cn("min-h-0 flex-1", !sel && "hidden lg:flex")}>
        {sel ? (
          <ThreadPane key={sel} id={sel} onBack={close} onChanged={loadList} />
        ) : (
          <div className="hidden flex-1 items-center justify-center rounded-3xl bg-white text-sm text-ink-400 lg:flex">
            Elige una conversación
          </div>
        )}
      </section>
    </div>
  );
}

function ThreadPane({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const [data, setData] = useState<{ thread: ThreadSummary; messages: InboxMessage[] } | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true); // ¿está abajo del todo? (sólo entonces bajamos solos)
  const lastId = useRef<string | null>(null);
  // Un id por borrador: si se cae la conexión y se reintenta, el cliente no recibe dos veces
  const draftRef = useRef<string | null>(null);
  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      // Sólo se marca como leído si alguien está viendo la pantalla
      const res = await fetch(`/api/admin/inbox/${id}${looking() ? "?read=1" : ""}`, { cache: "no-store" });
      if (res.status === 401) return window.location.reload();
      if (res.ok) setData(await res.json());
      else if (res.status === 404) setError("Esta conversación ya no existe.");
    } catch {
    } finally {
      loadingRef.current = false;
    }
  }, [id]);

  usePolling(load, 4000);
  useEffect(() => {
    onChanged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.thread.unread]);

  const toBottom = (smooth: boolean) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };
  // Bajar al último mensaje cuando llega uno nuevo, sólo si ya estaba abajo
  const newest = data?.messages.at(-1)?.id ?? null;
  useEffect(() => {
    if (!newest || newest === lastId.current) return;
    const first = lastId.current === null;
    lastId.current = newest;
    if (first || pinned.current) toBottom(!first);
  }, [newest]);

  const send = async (value: string, fromComposer: boolean) => {
    const body = value.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    const ref = fromComposer ? (draftRef.current ??= crypto.randomUUID()) : crypto.randomUUID();
    try {
      const res = await fetch(`/api/admin/inbox/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: body, ref }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (d.code === "SEND_UNKNOWN") throw new Error("No sabemos si llegó. Revisa la conversación antes de reenviar.");
        if (fromComposer && res.status < 500) draftRef.current = null; // no salió: el siguiente intento es nuevo
        throw new Error(d.error ?? "No se pudo enviar.");
      }
      if (d.thread) setData(d);
      else load();
      if (fromComposer) {
        setText("");
        draftRef.current = null;
      }
      pinned.current = true;
      onChanged();
    } catch (e) {
      const m = (e as Error).message === "Failed to fetch" || (e as Error).message === "Load failed"
        ? "Sin conexión. Revisa la conversación antes de reenviar."
        : (e as Error).message;
      setError(m);
      toast.error(m);
    } finally {
      setSending(false);
    }
  };

  const t = data?.thread;
  return (
    <div className="flex h-full min-h-0 flex-col bg-[#efeae2] lg:overflow-hidden lg:rounded-3xl">
      <header className="flex items-center gap-3 bg-ink-900 px-4 py-3 text-cream">
        <button type="button" onClick={onBack} className="rounded-full p-1.5 hover:bg-ink-700 lg:hidden" aria-label="Volver a la lista">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{t ? displayName(t) : "…"}</div>
          <div className="text-xs text-ink-300">
            {t?.phone ? formatPhone(t.phone) : t?.waId ? `+${t.waId}` : "Sin número (usa nombre de usuario)"}
          </div>
        </div>
        {t?.phone && (
          <a href={`tel:${t.phone}`} className="rounded-full bg-ink-700 p-2" aria-label="Llamar">
            <Phone className="h-4 w-4" />
          </a>
        )}
      </header>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 80;
        }}
        className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-4"
      >
        {!data ? (
          <p className="py-16 text-center text-sm text-ink-500">{error ?? "Cargando…"}</p>
        ) : (
          data.messages.map((m) => <Bubble key={m.id} m={m} onMediaLoad={() => pinned.current && toBottom(false)} />)
        )}
      </div>

      <footer className="border-t border-ink-200 bg-white p-3">
        {t && !t.canReply ? (
          <p className="rounded-2xl bg-amber-50 p-3 text-xs text-amber-900">
            Pasaron más de 24 h desde el último mensaje de este cliente. WhatsApp sólo deja contestar cuando el cliente
            vuelve a escribir{t.phone ? <> (o llámale al <a className="font-semibold underline" href={`tel:${t.phone}`}>{formatPhone(t.phone)}</a>)</> : null}.
          </p>
        ) : (
          <>
            <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
              {QUICK.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  disabled={sending || !t}
                  onClick={() => send(qr, false)}
                  className="shrink-0 rounded-full border border-ink-200 px-3 py-1.5 text-xs text-ink-700 hover:bg-ink-50 disabled:opacity-50"
                >
                  {qr}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(text, true);
              }}
              className="flex items-end gap-2"
            >
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value.slice(0, 4096));
                  draftRef.current = null; // cambió el texto: es otro mensaje
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    send(text, true);
                  }
                }}
                rows={1}
                placeholder="Escribe un mensaje"
                aria-label="Mensaje"
                className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl border-2 border-ink-200 px-4 py-2.5 text-base outline-none focus:border-[#25D366] sm:text-sm"
              />
              <button
                type="submit"
                disabled={sending || !text.trim() || !t}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white disabled:opacity-50"
                aria-label="Enviar"
              >
                {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
              </button>
            </form>
          </>
        )}
      </footer>
    </div>
  );
}

function Bubble({ m, onMediaLoad }: { m: InboxMessage; onMediaLoad: () => void }) {
  const [broken, setBroken] = useState(false);
  const out = m.direction === "out";
  const media = m.mediaId ? `/api/admin/inbox/media/${m.mediaId}` : null;
  const lat = Number(m.meta?.lat);
  const lng = Number(m.meta?.lng);
  const time = new Date(m.createdAt).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

  if (m.type === "reaction") {
    return (
      <div className={cn("flex", out ? "justify-end" : "justify-start")}>
        <span className="rounded-full bg-white/80 px-2 py-0.5 text-sm">{m.body}</span>
      </div>
    );
  }

  return (
    <div className={cn("flex", out ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm",
          out ? (m.automatic ? "bg-ink-100 text-ink-700" : "bg-[#d9fdd3] text-ink-900") : "bg-white text-ink-900",
        )}
      >
        {m.automatic && (
          <div className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-ink-500">
            <Bot className="h-3 w-3" /> Automático
          </div>
        )}
        {m.meta?.kind === "verify" && (
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#128C7E]">Confirmación de pedido</div>
        )}

        {media && broken && m.type !== "document" && (
          <em className="text-ink-500">No se pudo mostrar aquí (WhatsApp guarda los archivos 30 días).</em>
        )}
        {(m.type === "image" || m.type === "sticker") && media && !broken && (
          <a href={media} target="_blank" rel="noopener">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={media}
              alt="Foto del cliente"
              loading="lazy"
              onLoad={onMediaLoad}
              onError={() => setBroken(true)}
              className={cn("rounded-xl", m.type === "sticker" ? "h-28 w-28" : "max-h-72")}
            />
          </a>
        )}
        {m.type === "audio" && media && !broken && (
          <audio controls preload="none" src={media} onError={() => setBroken(true)} className="w-60 max-w-full" />
        )}
        {(m.type === "audio" || m.type === "video") && media && (
          // Algunos iPhone no reproducen notas de voz de WhatsApp (.ogg): se pueden descargar
          <a href={media} download className="mt-1 flex items-center gap-1 text-[11px] text-ink-500 underline">
            <Download className="h-3 w-3" /> Descargar
          </a>
        )}
        {m.type === "video" && media && !broken && (
          <video controls preload="none" src={media} onError={() => setBroken(true)} className="max-h-72 rounded-xl" />
        )}
        {m.type === "document" && media && (
          <a href={media} target="_blank" rel="noopener" className="flex items-center gap-2 font-semibold underline">
            <FileText className="h-4 w-4" /> {String(m.meta?.filename ?? "Documento")}
          </a>
        )}
        {m.type === "location" && Number.isFinite(lat) && Number.isFinite(lng) && (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}
            target="_blank"
            rel="noopener"
            className="flex items-center gap-2 font-semibold text-[#128C7E] underline"
          >
            <MapPin className="h-4 w-4" /> Ver ubicación en Google Maps
          </a>
        )}
        {m.type === "unsupported" && <em className="text-ink-500">Mensaje que no se puede mostrar aquí.</em>}

        {m.body && <p className={cn("whitespace-pre-wrap break-words", media || m.type === "location" ? "mt-1" : "")}>{m.body}</p>}

        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-ink-400">
          {time}
          {out && m.status === "pending" ? (
            <Clock className="h-3 w-3" aria-label="Enviando" />
          ) : out && m.status === "unknown" ? (
            <span className="flex items-center gap-0.5 text-amber-600" title={m.error ?? ""}>
              <AlertTriangle className="h-3 w-3" /> ¿Llegó?
            </span>
          ) : out && m.status === "failed" ? (
            <span className="flex items-center gap-0.5 text-red-600" title={m.error ?? ""}>
              <AlertTriangle className="h-3 w-3" /> No enviado
            </span>
          ) : out && m.status === "read" ? (
            <CheckCheck className="h-3.5 w-3.5 text-sky-500" aria-label="Leído" />
          ) : out && m.status === "delivered" ? (
            <CheckCheck className="h-3.5 w-3.5" aria-label="Entregado" />
          ) : out ? (
            <Check className="h-3.5 w-3.5" aria-label="Enviado" />
          ) : null}
        </div>
        {out && m.status === "failed" && m.error && <div className="mt-1 text-[11px] text-red-600">{m.error}</div>}
      </div>
    </div>
  );
}
