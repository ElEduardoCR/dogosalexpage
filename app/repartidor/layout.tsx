import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Back office · Dogos El Alex",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0a0a0c" };

export default function RepartidorLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-[100dvh] bg-ink-50">{children}</div>;
}
