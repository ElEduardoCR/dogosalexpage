"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ShoppingBag, Menu as MenuIcon, X } from "lucide-react";
import { useCart } from "@/lib/store";
import { cn } from "@/lib/utils";
import { LastOrderLink } from "./last-order";

const links = [
  { href: "#inicio", label: "Inicio" },
  { href: "#menu", label: "Menú" },
  { href: "#nosotros", label: "Nosotros" },
  { href: "#contacto", label: "Contacto" },
];

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Se calcula desde el estado (no con count()) para que el servidor y el navegador coincidan
  const count = useCart((s) => s.lines.reduce((acc, l) => acc + l.qty, 0));
  const openCart = useCart((s) => s.open);
  const pathname = usePathname();
  const prefix = pathname === "/" ? "" : "/";

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <motion.header
        initial={{ y: -80, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className={cn(
          "fixed left-0 right-0 top-0 z-50 transition-all duration-500",
          scrolled
            ? "bg-cream/90 backdrop-blur-xl shadow-[0_2px_30px_-20px_rgba(0,0,0,0.4)]"
            : "bg-transparent",
        )}
      >
        <div className="container-page flex h-20 items-center justify-between">
          <Link href="/" className="group flex items-center gap-3">
            <motion.div
              whileHover={{ rotate: [0, -10, 10, 0] }}
              transition={{ duration: 0.5 }}
              className="relative h-12 w-12 overflow-hidden rounded-full ring-2 ring-brand-500/40 group-hover:ring-brand-500 transition-all"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/logo.png"
                alt="Dogos El Alex"
                className="h-full w-full object-cover"
              />
            </motion.div>
            <div className="hidden sm:block">
              <div className="font-display text-2xl leading-none text-ink-900">
                DOGOS EL ALEX
              </div>
              <div className="font-script text-sm text-brand-500 -mt-0.5">
                desde 1990
              </div>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {links.map((l) => (
              <a
                key={l.href}
                href={prefix + l.href}
                className="rounded-full px-4 py-2 text-sm font-semibold text-ink-700 transition-colors hover:bg-brand-50 hover:text-brand-600"
              >
                {l.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <LastOrderLink />
            <button
              type="button"
              onClick={openCart}
              className="relative flex h-11 items-center gap-2 rounded-full bg-ink-900 px-4 text-sm font-semibold text-cream transition-all hover:scale-105 hover:bg-brand-500"
              aria-label="Abrir carrito"
            >
              <ShoppingBag className="h-4 w-4" />
              <span className="hidden sm:inline">Pedido</span>
              <AnimatePresence>
                {count > 0 && (
                  <motion.span
                    key={count}
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-500 px-1.5 text-xs font-bold text-white ring-2 ring-cream"
                  >
                    {count}
                  </motion.span>
                )}
              </AnimatePresence>
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-ink-900 text-cream md:hidden"
              aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </motion.header>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
            className="fixed left-0 right-0 top-20 z-40 origin-top bg-cream/95 backdrop-blur-xl shadow-2xl md:hidden"
          >
            <nav className="container-page flex flex-col gap-1 py-6">
              {links.map((l, i) => (
                <motion.a
                  key={l.href}
                  href={prefix + l.href}
                  onClick={() => setMobileOpen(false)}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className="rounded-2xl px-4 py-3 text-lg font-semibold text-ink-800 hover:bg-brand-50 hover:text-brand-600"
                >
                  {l.label}
                </motion.a>
              ))}
              <a
                href={prefix + "#menu"}
                onClick={() => setMobileOpen(false)}
                className="btn-primary mt-3 w-full"
              >
                <ShoppingBag aria-hidden className="h-4 w-4" />
                Hacer pedido
              </a>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
