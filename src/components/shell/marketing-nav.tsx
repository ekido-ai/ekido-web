"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Boxes, ChevronDown, Coins, Cpu, Menu, Server, Sparkles, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui/cx";
import { useTranslations } from "next-intl";
import { PlansLink } from "@/components/plans/plans-link";
import { type Status } from "@/lib/landing/products";
import { closedMenu, menuReducer, type MenuState } from "./menu-state";
import { useProducts, useSolutions } from "@/lib/landing/products-client";

/*
 * The home page's header, like a platform site: Products and Solutions open menus, then Developers, Pricing and
 * Roadmap. Menus open on hover or click; a click keeps a menu open (see menu-state.ts). They close on Escape, a click
 * outside, choosing a link, or the pointer leaving a menu that hover opened.
 */

const ICONS: Record<string, typeof Boxes> = { assistant: Sparkles, train: Boxes, verify: BadgeCheck, host: Server, pay: Coins, devices: Cpu };

export function StatusBadge({ status }: { status: Status }) {
  const t = useTranslations("status");
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        status === "live" ? "px-0 text-muted" : status === "building" ? "bg-accent-soft text-accent-text" : "bg-surface-3 text-muted",
      )}
    >
      {status === "live" && <span className="size-1.5 rounded-full bg-success" />}
      {t(status)}
    </span>
  );
}

type MenuKey = "products" | "solutions";

export function MarketingNav() {
  const t = useTranslations("nav");
  const PRODUCTS = useProducts();
  const SOLUTIONS = useSolutions();
  const [{ open }, dispatch] = useReducer(menuReducer<MenuKey>, closedMenu as MenuState<MenuKey>);
  const close = () => dispatch({ type: "close" });
  const ref = useRef<HTMLElement>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Moving the pointer from a trigger to its menu must never close it: closing waits a moment and is cancelled
  // the instant the pointer is back over the nav or a menu.
  const keepOpen = (menu?: MenuKey) => {
    if (closing.current) clearTimeout(closing.current);
    closing.current = null;
    if (menu !== undefined) dispatch({ type: "hover", key: menu });
  };
  const closeSoon = () => {
    if (closing.current) clearTimeout(closing.current);
    closing.current = setTimeout(() => dispatch({ type: "leave" }), 180);
  };

  useEffect(() => {
    const away = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && dispatch({ type: "close" });
    const esc = (e: KeyboardEvent) => e.key === "Escape" && dispatch({ type: "close" });
    document.addEventListener("click", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", away);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  const trigger = (menu: MenuKey, label: string) => (
    <button
      type="button"
      aria-expanded={open === menu}
      aria-controls={`menu-${menu}`}
      onClick={() => dispatch({ type: "click", key: menu })}
      onMouseEnter={() => keepOpen(menu)}
      className={cx("inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium", open === menu ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}
    >
      {label}
      <ChevronDown className={cx("size-3.5 transition-transform", open === menu && "rotate-180")} aria-hidden />
    </button>
  );
  const plain = (href: string, label: string) => (
    <Link href={href} onClick={close} className="rounded-full px-3 py-1.5 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
      {label}
    </Link>
  );

  return (
    <nav ref={ref} aria-label="Product" className="relative hidden items-center gap-0.5 lg:flex" onMouseLeave={closeSoon} onMouseEnter={() => keepOpen()}>
      {trigger("products", t("products"))}
      {trigger("solutions", t("solutions"))}
      {plain("/developers", t("developers"))}
      {plain("/pricing", t("pricing"))}
      <PlansLink onClick={close} className="rounded-full px-3 py-1.5 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink" />
      {plain("/roadmap", t("roadmap"))}

      {open === "products" && (
        <div id="menu-products" className="absolute left-0 top-full z-50 pt-3">
          <div className="nav-pop w-[44rem] rounded-2xl border border-line bg-surface p-3 shadow-[0_24px_60px_-24px_rgba(31,42,51,0.4)]">
          <div className="grid grid-cols-2 gap-1">
            {PRODUCTS.map((p) => {
              const Icon = ICONS[p.key] ?? Boxes;
              return (
                <Link key={p.key} href={p.href} onClick={close} className="flex gap-3 rounded-2xl p-3 hover:bg-surface-2">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-action text-action-ink">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                      {p.name} <StatusBadge status={p.status} />
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-ink-2">{p.line}</span>
                  </span>
                </Link>
              );
            })}
          </div>
          <Link href="/products" onClick={close} className="mt-2 block rounded-2xl bg-surface-2 px-4 py-3 text-sm font-semibold text-ink hover:bg-surface-3">
            {t("wholePlatform")}
          </Link>
          </div>
        </div>
      )}

      {open === "solutions" && (
        <div id="menu-solutions" className="absolute left-16 top-full z-50 pt-3">
          <div className="nav-pop grid w-[38rem] grid-cols-2 gap-4 rounded-2xl border border-line bg-surface p-5 shadow-[0_24px_60px_-24px_rgba(31,42,51,0.4)]">
          {([[t("byIndustry"), SOLUTIONS.industries], [t("byRole"), SOLUTIONS.roles]] as const).map(([title, items]) => (
            <div key={title}>
              <p className="kicker mb-2 text-[0.7rem]">{title}</p>
              {items.map((s) => (
                <Link key={s.name} href={s.href} onClick={close} className="block rounded-xl p-2.5 hover:bg-surface-2">
                  <span className="block text-sm font-semibold text-ink">{s.name}</span>
                  <span className="block text-[13px] text-ink-2">{s.line}</span>
                </Link>
              ))}
            </div>
          ))}
          </div>
        </div>
      )}
    </nav>
  );
}

/*
 * Below lg the menus above are hidden, so phones and tablets get one Menu button with the same places
 * (ekido-ai/ekido-core#120), plus email sign-in, whose header link is hidden on phones. It closes on Escape, a tap
 * outside, choosing a link or a new page.
 */
export function MarketingMenu() {
  const t = useTranslations("nav");
  const PRODUCTS = useProducts();
  const SOLUTIONS = useSolutions();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [shownPath, setShownPath] = useState(path);
  if (shownPath !== path) {
    setShownPath(path);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("click", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const close = () => setOpen(false);
  const row = "block rounded-lg px-3 py-2.5 text-sm font-medium text-ink hover:bg-surface-2";
  return (
    // Not positioned, so the panel is placed against the sticky header and spans the screen.
    <div ref={ref} className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="menu-site"
        aria-label={open ? t("closeMenu") : t("menu")}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-9 w-8 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink sm:w-9"
      >
        {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
      </button>
      {open && (
        <nav
          id="menu-site"
          aria-label="Product"
          className="nav-pop absolute inset-x-4 top-full z-50 mt-2 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl border border-line-strong bg-surface p-2 shadow-soft sm:left-auto sm:w-96"
        >
          <p className="kicker px-3 pb-1 pt-2 text-[0.7rem]">{t("products")}</p>
          {PRODUCTS.map((p) => (
            <Link key={p.key} href={p.href} onClick={close} className={cx(row, "flex flex-wrap items-center gap-2")}>
              {p.name} <StatusBadge status={p.status} />
            </Link>
          ))}
          {([[t("byIndustry"), SOLUTIONS.industries], [t("byRole"), SOLUTIONS.roles]] as const).map(([title, items]) => (
            <div key={title}>
              <p className="kicker px-3 pb-1 pt-3 text-[0.7rem]">{title}</p>
              {items.map((s) => (
                <Link key={s.name} href={s.href} onClick={close} className={row}>
                  {s.name}
                </Link>
              ))}
            </div>
          ))}
          <div className="my-2 border-t border-line" />
          <Link href="/developers" onClick={close} className={row}>{t("developers")}</Link>
          <Link href="/pricing" onClick={close} className={row}>{t("pricing")}</Link>
          <PlansLink onClick={close} className={row} />
          <Link href="/roadmap" onClick={close} className={row}>{t("roadmap")}</Link>
          <div className="my-2 border-t border-line" />
          <Link href="/login" onClick={close} className={row}>{t("emailSignIn")}</Link>
        </nav>
      )}
    </div>
  );
}
