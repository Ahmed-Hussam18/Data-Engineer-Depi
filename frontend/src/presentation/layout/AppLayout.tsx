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
  CartIcon,
  ChartIcon,
  CloseIcon,
  GridIcon,
  HomeIcon,
  InfoIcon,
  SparkleIcon,
  SwapIcon,
} from "../components/Icons";
import { ModeSwitch } from "../components/ModeSwitch";
import { useDataMode } from "../../application/DataModeContext";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: HomeIcon },
  { to: "/prices", label: "Commodity Prices", icon: CartIcon },
  { to: "/indicators", label: "Economic Indicators", icon: ChartIcon },
  { to: "/compare", label: "Compare & Analyze", icon: SwapIcon },
  { to: "/assistant", label: "AI Assistant", icon: SparkleIcon },
  { to: "/about", label: "About", icon: InfoIcon },
] as const;

const BOTTOM_NAV_ITEMS = [
  NAV_ITEMS[0], // Overview
  NAV_ITEMS[1], // Commodity Prices
  NAV_ITEMS[3], // Compare & Analyze
  NAV_ITEMS[4], // AI Assistant
] as const;

/** Brand assets extracted from the approved reference screenshot. */
function logoMark(): string {
  return `${import.meta.env.BASE_URL}assets/brand/logo-mark.png`;
}

function cairoIllustration(): string {
  return `${import.meta.env.BASE_URL}assets/brand/cairo-illustration.png`;
}

export function AppLayout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { mode } = useDataMode();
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

  const activeBadge =
    mode === "demo" ? (
      <span className="badge badge--demo">Demo Mode</span>
    ) : (
      <span className="badge badge--live">Live Mode</span>
    );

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
          <img
            src={logoMark()}
            alt=""
            className="sidebar__brand-mark"
            width="34"
            height="34"
          />
          <span className="sidebar__brand-name">
            Egypt Economic
            <small>Intelligence</small>
          </span>
        </div>
        <nav className="sidebar__nav" aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `sidebar__link ${isActive ? "is-active" : ""}`
              }
              title={label}
            >
              <Icon />
              <span className="sidebar__label">{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar__spacer" />
        <div className="sidebar__mode">
          <ModeSwitch />
        </div>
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
        <span className="topbar__mode">{activeBadge}</span>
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
                    <Icon />
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <ModeSwitch />
          </div>
        </>
      )}
    </div>
  );
}
