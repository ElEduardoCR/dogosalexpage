"use client";

import { motion } from "motion/react";
import Image from "next/image";
import { ArrowRight, Star, MapPin, Clock } from "lucide-react";
import { RESTAURANT } from "@/lib/whatsapp";
import { useCart } from "@/lib/store";
import { formatMXN, type MenuItem } from "@/lib/menu";
import { useMenu } from "./menu-provider";

export function Hero() {
  const add = useCart((s) => s.add);
  const openCart = useCart((s) => s.open);
  const { items, status } = useMenu();
  const available = items.filter((m) => !m.soldOut);
  const ranked = [
    ...available.filter((m) => m.badge === "Bestseller"),
    ...available.filter((m) => m.badge === "Signature"),
    ...available.filter((m) => !m.badge && m.category !== "bebidas"),
  ];
  const bestsellers: MenuItem[] = ranked.slice(0, 4);
  const hero = bestsellers[0];
  const quickAdd = (item: MenuItem) => {
    if (!status.acceptingOrders) return;
    add(item);
    openCart();
  };

  return (
    <section
      id="inicio"
      className="relative isolate overflow-hidden pt-24 pb-12 sm:pt-28 sm:pb-16 lg:pt-32 lg:pb-20"
    >
      {/* Decorative blobs */}
      <div className="pointer-events-none absolute -left-32 top-20 h-96 w-96 rounded-full bg-brand-300/40 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 top-40 h-80 w-80 rounded-full bg-brand-200/50 blur-3xl" />
      <div className="pointer-events-none absolute left-1/2 bottom-0 h-72 w-[600px] -translate-x-1/2 rounded-full bg-brand-400/20 blur-3xl" />

      <div className="container-page relative">
        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          {/* Left: text */}
          <div className="relative z-10">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="mb-6 inline-flex items-center gap-2 rounded-full border-2 border-brand-500/30 bg-brand-50/80 px-4 py-1.5 text-sm font-semibold text-brand-700"
            >
              <Star className="h-3.5 w-3.5 fill-brand-500 text-brand-500" />
              El sabor de Chihuahua desde 1990
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.1 }}
              className="font-display text-6xl leading-[0.95] text-ink-900 sm:text-7xl lg:text-8xl"
            >
              El que
              <br />
              todos <span className="text-brand-500">se llevan.</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.25 }}
              className="mt-6 max-w-xl text-lg leading-relaxed text-ink-600 sm:text-xl"
            >
              35+ años de dogos, burgers y burritos con receta de casa. Ahora
              arma tu pedido en línea: pasa por él o te lo llevamos a tu casa.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.4 }}
              className="mt-8 flex flex-wrap items-center gap-3"
            >
              <a href="#menu" className="btn-primary group">
                Ver menú
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </a>
              {hero && status.acceptingOrders && (
                <button type="button" onClick={() => quickAdd(hero)} className="btn-ghost">
                  Pedir {hero.name}
                </button>
              )}
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.55 }}
              className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-ink-600"
            >
              <span className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-brand-500" />
                {RESTAURANT.city}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-brand-500" />
                {RESTAURANT.hours}
              </span>
              <span className="flex items-center gap-1.5">
                <Star className="h-4 w-4 fill-brand-500 text-brand-500" />
                Receta familiar
              </span>
            </motion.div>
          </div>

          {/* Right: hero card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.9, rotate: 2 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ duration: 0.8, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="relative"
          >
            <div className="relative mx-auto aspect-square w-full max-w-lg overflow-hidden rounded-[2.5rem] bg-brand-500 shadow-float">
              <div className="absolute inset-0 bg-gradient-to-br from-brand-400 via-brand-500 to-brand-700" />
              <div className="absolute inset-0 grain" />
              <Image
                src={hero?.image ?? "/images/dogo-clasico.jpg"}
                alt={hero?.name ?? "Dogos El Alex"}
                fill
                priority
                sizes="(max-width: 1024px) 90vw, 500px"
                className="object-cover mix-blend-luminosity opacity-90 transition-transform duration-700 hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-ink-900/80 via-transparent to-transparent" />

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.7, duration: 0.5 }}
                className="absolute bottom-6 left-6 right-6 rounded-2xl bg-cream/95 p-5 backdrop-blur"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-brand-500">
                      ⭐ El bestseller
                    </div>
                    <div className="mt-1 font-display text-3xl text-ink-900">
                      {hero?.name ?? "Dogo Clásico"}
                    </div>
                    <div className="mt-1 line-clamp-1 text-sm text-ink-500">
                      {hero?.description ?? "Salchicha de pavo, tocino y aderezos"}
                    </div>
                  </div>
                  {hero && (
                    <div className="shrink-0 rounded-full bg-brand-500 px-4 py-2 font-display text-2xl text-white">
                      {formatMXN(hero.price)}
                    </div>
                  )}
                </div>
              </motion.div>

              <motion.div
                animate={{ y: [0, -10, 0] }}
                transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                className="absolute -right-4 top-6 hidden rounded-2xl bg-white px-4 py-2.5 shadow-xl sm:block"
              >
                <div className="text-xs font-bold uppercase text-ink-500">Desde</div>
                <div className="font-display text-2xl text-brand-500">1990</div>
              </motion.div>
            </div>
          </motion.div>
        </div>

        {/* Bestseller strip */}
        <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-6">
          {bestsellers.slice(1).map((item, i) => (
            <motion.button
              key={item.id}
              type="button"
              onClick={() => quickAdd(item)}
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.6 + i * 0.1 }}
              whileHover={{ y: -6 }}
              className="group flex items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-[0_2px_20px_-10px_rgba(0,0,0,0.15)] transition-shadow hover:shadow-[0_15px_40px_-15px_rgba(242,92,0,0.4)]"
            >
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-brand-50">
                <Image
                  src={item.image}
                  alt={item.name}
                  fill
                  sizes="80px"
                  className="object-cover transition-transform duration-500 group-hover:scale-110"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold uppercase tracking-wider text-brand-500">
                  {item.badge ?? "Favorito"}
                </div>
                <div className="mt-0.5 font-display text-xl text-ink-900">
                  {item.name}
                </div>
                <div className="mt-1 text-sm text-ink-500">
                  {status.acceptingOrders ? "Tap para agregar" : "Disponible en horario"}
                </div>
              </div>
              <div className="shrink-0 font-display text-2xl text-brand-500">
                {formatMXN(item.price)}
              </div>
            </motion.button>
          ))}
        </div>
      </div>
    </section>
  );
}
