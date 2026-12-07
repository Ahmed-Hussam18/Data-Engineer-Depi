/**
 * About page (presentation only) — platform introduction.
 *
 * Sections: hero (who we are), what we do, mission & vision, data sources,
 * how it works (data flow) and the team. All content is grounded in the
 * repository documentation (README.md, docs/sources.md):
 * - four sources with three collection techniques (REST APIs, web scraping,
 *   an official Excel file);
 * - the CBE/CAPMAS workbook is MANUAL-ONLY by default (task 7.9 decision) —
 *   the page never presents it as automatically downloaded;
 * - update-frequency labels come from the actual Airflow DAG schedules.
 * Team section displays NAMES ONLY (no photos, roles or descriptions, per
 * the project requirements).
 */
import {
  Banknote,
  Coins,
  Eye,
  Globe,
  History,
  Landmark,
  Layers,
  Percent,
  ShoppingCart,
  Target,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";

/* ----------------------------- content data ----------------------------- */

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: TrendingUp,
    title: "Track Essential Commodity Prices",
    text: "Daily shelf prices for a fixed basket of 15 essential staple products.",
  },
  {
    icon: Banknote,
    title: "Monitor Foreign Exchange Rates",
    text: "USD/EGP and other currency rates collected daily from a public API.",
  },
  {
    icon: Coins,
    title: "Monitor Gold Prices",
    text: "Gold prices converted to EGP per gram across 24K, 21K and 18K karats.",
  },
  {
    icon: Percent,
    title: "Analyze Inflation Indicators",
    text: "Official monthly CPI series and annual inflation for Egypt's urban economy.",
  },
  {
    icon: History,
    title: "Explore Historical Economic Trends",
    text: "SCD Type 2 warehouse history preserves every product and price change over time.",
  },
  {
    icon: Layers,
    title: "Compare Economic Data Through Interactive Dashboards",
    text: "Side-by-side charts normalize series to a common base for fair comparison.",
  },
];

const SOURCES: {
  icon: LucideIcon;
  name: string;
  hint: string;
  text: string;
  label: string;
}[] = [
  {
    icon: ShoppingCart,
    name: "Metro Markets",
    hint: "metro-markets.com",
    text: "Prices of 15 essential products in the fixed basket.",
    label: "Automated · Daily",
  },
  {
    icon: Banknote,
    name: "FX & Gold API",
    hint: "fawazahmed0 Currency API",
    text: "Foreign exchange and gold price data.",
    label: "Automated · Daily",
  },
  {
    icon: Landmark,
    name: "CBE / CAPMAS",
    hint: "Official CPI workbook",
    text: "Official consumer price and inflation indicators.",
    label: "Manual file · Monthly",
  },
  {
    icon: Globe,
    name: "World Bank",
    hint: "World Bank Open Data API",
    text: "Annual inflation data for Egypt.",
    label: "Automated · Weekly",
  },
];

/**
 * Pipeline stages for "How It Works" — titles and explanations grounded in
 * README.md. Rendered as an exact three-part structure: numbered marker,
 * title, description (no per-stage icons — the numbered marker is the
 * timeline's visual anchor).
 */
const PIPELINE_STAGES: { title: string; text: string }[] = [
  {
    title: "Data Collection",
    text: "Python connectors fetch REST APIs, web pages and an official Excel file.",
  },
  {
    title: "Data Cleaning",
    text: "Raw values are normalized — numbers, units and Arabic text — and validated.",
  },
  {
    title: "Data Processing",
    text: "Airflow runs the same eight pipeline tasks with quality gates before loading.",
  },
  {
    title: "Data Warehouse",
    text: "A PostgreSQL star schema keeps cleaned facts with SCD Type 2 history.",
  },
  {
    title: "Analytics",
    text: "Serving views compute the basket index, USD/gold analysis and indicator series.",
  },
  {
    title: "Visualization",
    text: "FastAPI and interactive dashboards read only the serving-layer views.",
  },
];

/**
 * Team members — names only, in the confirmed order (Ali Ahmed Farag first).
 */
const TEAM_MEMBERS: string[] = [
  "Ali Ahmed Farag",
  "Ahmed El Sayed",
  "Amr Nabil",
  "Kareem Shehata",
  "Ahmed Hosam",
];

/* ------------------------------ component ------------------------------- */

export function AboutPage() {
  return (
    <div className="about">
      {/* ---------- A. Hero / who we are ---------- */}
      <header className="page-header about-hero">
        <div>
          <p className="about-hero__eyebrow">
            DEPI Data Engineering — Graduation Project
          </p>
          <h1>About the Platform</h1>
          <p className="about-hero__text">
            Egypt Economic Intelligence Platform is a data-driven platform
            designed to collect, process, and analyze Egyptian economic
            indicators, commodity prices, foreign exchange rates, and gold
            prices, providing users with clear insights through interactive
            dashboards.
          </p>
          <ul className="about-hero__facts" aria-label="Platform facts">
            <li>4 data sources</li>
            <li>15-product fixed basket</li>
            <li>Scheduled Airflow pipelines</li>
          </ul>
        </div>
      </header>

      {/* ---------- B. What we do ---------- */}
      <section className="about-section" aria-labelledby="about-what-title">
        <h2 id="about-what-title" className="about-section__title">
          What We Do
        </h2>
        <div className="about-features">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <article key={title} className="about-feature">
              <span className="about-feature__icon" aria-hidden="true">
                <Icon size={20} strokeWidth={2} />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ---------- C. Mission & vision ---------- */}
      <section className="about-section" aria-labelledby="about-mission-title">
        <h2 id="about-mission-title" className="about-section__title">
          Mission &amp; Vision
        </h2>
        <div className="about-pillars">
          <article className="about-pillar">
            <span className="about-pillar__icon" aria-hidden="true">
              <Target size={20} strokeWidth={2} />
            </span>
            <h3>Our Mission</h3>
            <p>
              "To simplify economic data and transform it into clear,
              accessible, and meaningful insights."
            </p>
          </article>
          <article className="about-pillar">
            <span className="about-pillar__icon" aria-hidden="true">
              <Eye size={20} strokeWidth={2} />
            </span>
            <h3>Our Vision</h3>
            <p>
              "To become a unified platform for understanding and monitoring
              Egypt's economic performance through reliable data and
              interactive analytics."
            </p>
          </article>
        </div>
      </section>

      {/* ---------- D. Data sources ---------- */}
      <section className="about-section" aria-labelledby="about-sources-title">
        <h2 id="about-sources-title" className="about-section__title">
          Data Sources
        </h2>
        <div className="about-sources">
          {SOURCES.map(({ icon: Icon, name, hint, text, label }) => (
            <article key={name} className="about-source">
              <span className="about-source__icon" aria-hidden="true">
                <Icon size={20} strokeWidth={2} />
              </span>
              <div className="about-source__body">
                <h3>{name}</h3>
                <span className="about-source__hint">{hint}</span>
                <p>{text}</p>
              </div>
              <span className="badge badge--muted about-source__label">
                {label}
              </span>
            </article>
          ))}
        </div>
        <p className="about-sources__note">
          Metro, FX &amp; Gold and World Bank run as scheduled Airflow
          pipelines. The CBE / CAPMAS workbook is provided manually by default
          — it is not downloaded automatically.
        </p>
      </section>

      {/* ---------- E. How it works ---------- */}
      <section className="about-section" aria-labelledby="about-flow-title">
        <h2 id="about-flow-title" className="about-section__title">
          How It Works
        </h2>
        <ol className="about-flow">
          {PIPELINE_STAGES.map(({ title, text }, index) => (
            <li key={title} className="about-stage">
              {/* exact vertical structure: numbered marker, title, text */}
              <span className="about-stage__num" aria-hidden="true">
                {index + 1}
              </span>
              <h3 className="about-stage__title">{title}</h3>
              <p className="about-stage__text">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ---------- F. Team ---------- */}
      <section className="about-section" aria-labelledby="about-team-title">
        <h2 id="about-team-title" className="about-section__title">
          Our Team
        </h2>
        <ul className="about-team">
          {TEAM_MEMBERS.map((name) => (
            <li key={name} className="about-team__card">
              {name}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
