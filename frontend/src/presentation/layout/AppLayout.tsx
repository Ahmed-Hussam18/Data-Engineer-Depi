/**
 * Application shell layout — rebuilt to match the approved reference
 * screenshot (design-reference/overview-reference.png).
 *
 * - Desktop (>1024px): white sidebar — logo mark + wordmark, six pill
 *   navigation items with a light-green active state, the Cairo cityscape
 *   anchored to the sidebar bottom — and the content area over a soft
 *   pale-green canvas (subtle header glow, no animated waves).
 * - Tablet (768–1024px): compact icon-only sidebar, same visual language.
 * - Mobile (<768px): sticky top bar (logo mark + mode badge) and a bottom
 *   navigation bar with EXACTLY 5 items: Overview, Commodity Prices,
 *   Compare & Analyze, AI Assistant, More. "More" opens a drawer listing
 *   all six pages.
 */
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import {
  ChartColumn,
  House,
  Info,
  Layers,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { CloseIcon, GridIcon } from "../components/Icons";
import { ModeSwitch } from "../components/ModeSwitch";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: House, tone: "green" },
  { to: "/indicators", label: "Economic Indicators", icon: ChartColumn, tone: "blue" },
  { to: "/prices", label: "Commodity Prices", icon: TrendingUp, tone: "amber" },
  { to: "/compare", label: "Comparative Analysis", icon: Layers, tone: "violet" },
  { to: "/assistant", label: "AI Assistant", icon: Sparkles, tone: "purple" },
  { to: "/about", label: "About", icon: Info, tone: "teal" },
] as const;

// Mobile bottom navigation keeps its existing pattern (Overview, Commodity
// Prices, Comparative Analysis, AI Assistant, More) — selected by route so
// the desktop sidebar order never changes the mobile layout.
type NavItem = (typeof NAV_ITEMS)[number];
const BOTTOM_NAV_ROUTES = ["/", "/prices", "/compare", "/assistant"] as const;
const BOTTOM_NAV_ITEMS: readonly NavItem[] = BOTTOM_NAV_ROUTES.map(
  (to) => NAV_ITEMS.find((item) => item.to === to)!,
);

/** Brand assets: crisp logo mark + reference-extracted illustration. */
function logoMark(): string {
  return `${import.meta.env.BASE_URL}assets/brand/logo-mark.svg`;
}

/** Full approved logo artwork (emblem + wordmark, 3:1) for the sidebar. */
function brandLogo(): string {
  return `${import.meta.env.BASE_URL}assets/brand/egypt-economic-intelligence-logo.png`;
}

function cairoIllustration(): string {
  return `${import.meta.env.BASE_URL}assets/brand/cairo-illustration.png`;
}

export function AppLayout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();

  // close the drawer on navigation
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // lock background scroll while the drawer is open
  useEffect(() => {
    document.body.style.overflow = drawerOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  return (
    <div className="app-shell">
      {/* soft pale-green canvas (subtle header glow, no animated waves) */}
      <div className="page-canvas" aria-hidden="true" />

      {/* ---------------- desktop / tablet sidebar ---------------- */}
      <aside className="sidebar">
        <div className="sidebar__logo">
          <img src={logoMark()} alt="" width="38" height="38" />
        </div>
        <div className="sidebar__brand">
          {/* clip wrapper: visually removes the source image's own blank
              white margins (measured 140/110/149/134 px in the 2172x724
              source) without touching the asset — the complete artwork
              stays visible */}
          <div className="sidebar__brand-logo-clip">
            <img
              src={brandLogo()}
              alt="Egypt Economic Intelligence Platform"
              className="sidebar__brand-logo"
            />
          </div>
        </div>
        <nav className="sidebar__nav" aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon, tone }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `sidebar__link ${isActive ? "is-active" : ""}`
              }
              title={label}
            >
              <span className={`nav-ico nav-ico--${tone}`}>
                <Icon size={16} strokeWidth={2} />
              </span>
              <span className="sidebar__label">{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar__spacer" />
        <img
          className="sidebar__illustration"
          src={cairoIllustration()}
          alt="Illustration of Cairo Tower, the pyramids and the Cairo skyline"
        />
      </aside>

      {/* ---------------- mobile top bar ---------------- */}
      <header className="topbar">
        <img src={logoMark()} alt="" className="topbar__logo" width="30" height="30" />
        <span className="topbar__title">Egypt Economic Intelligence</span>
        <span className="topbar__mode">
          <ModeSwitch />
        </span>
      </header>

      {/* ---------------- content ---------------- */}
      <div className="app-main">
        <main className="content">
          <Outlet />
        </main>
      </div>

      {/* ---------------- mobile bottom navigation ---------------- */}
      <nav className="bottom-nav" aria-label="Bottom navigation">
        {BOTTOM_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              `bottom-nav__item ${isActive ? "is-active" : ""}`
            }
          >
            <Icon />
            <span className="bottom-nav__label">{label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className="bottom-nav__item"
          aria-expanded={drawerOpen}
          aria-haspopup="dialog"
          onClick={() => setDrawerOpen((open) => !open)}
        >
          {drawerOpen ? <CloseIcon /> : <GridIcon />}
          <span>More</span>
        </button>
      </nav>

      {/* ---------------- "More" drawer (mobile) ---------------- */}
      {drawerOpen && (
        <>
          <div
            className="drawer-backdrop"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <div className="drawer" role="dialog" aria-label="All pages">
            <div className="drawer__grip" aria-hidden="true" />
            <div className="drawer__header">
              <h2>All pages</h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
                style={{ minHeight: 44, minWidth: 44 }}
              >
                <CloseIcon />
              </button>
            </div>
            <ul className="drawer__list">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={to === "/"}
                    className={({ isActive }) =>
                      `drawer__link ${isActive ? "is-active" : ""}`
                    }
                  >
                    <Icon size={18} strokeWidth={2} />
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <div className="drawer__mode">
              <ModeSwitch />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
