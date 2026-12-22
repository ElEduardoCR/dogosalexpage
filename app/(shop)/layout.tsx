import { SmoothScroll } from "@/components/smooth-scroll";
import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";
import { CartDrawer } from "@/components/cart-drawer";
import { MenuProvider, type MenuData } from "@/components/menu-provider";
import { getWebMenu } from "@/lib/server/menu";

// El menú (precios, agotados, abierto/cerrado) se lee del sistema en cada visita.
export const dynamic = "force-dynamic";

async function loadMenu(): Promise<MenuData> {
  try {
    return await getWebMenu();
  } catch (e) {
    console.error("No se pudo cargar el menú del sistema", e);
    return { items: [], extras: [], status: { open: false, acceptingOrders: false, onlineRequired: false, changesInMs: null } };
  }
}

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const menu = await loadMenu();
  return (
    <MenuProvider initial={menu}>
      <SmoothScroll>
        <Nav />
        <main className="min-h-screen">{children}</main>
        <Footer />
        <CartDrawer />
      </SmoothScroll>
    </MenuProvider>
  );
}
