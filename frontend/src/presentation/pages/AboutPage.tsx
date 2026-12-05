/**
 * About page (presentation only).
 * Team section displays NAMES ONLY (no photos, roles or descriptions, per
 * the project requirements). The contact section belongs to the project
 * owner, not the whole team.
 */
export function AboutPage() {
  return (
    <>
      <div className="page-header">
        <div>
          <h1>About</h1>
          <p>Egypt Economic Intelligence Platform — Data Engineering graduation project.</p>
        </div>
      </div>

      <div className="about-grid">
        <section className="card" aria-label="Project">
          <div className="card__header">
            <span className="card__title">The project</span>
          </div>
          <p style={{ fontSize: "var(--text-md)", color: "var(--ink-700)" }}>
            An automated data platform that tracks the Egyptian economy: daily
            staple prices from a fixed 15-product Metro basket, dollar and gold
            rates, and official inflation indicators. Four sources flow through
            ingestion connectors into a PostgreSQL warehouse (raw → staging →
            dwh → serving), orchestrated by Airflow with quality checks, and
            served through a read-only REST API and dashboards.
          </p>
        </section>

        <section className="card" aria-label="Data sources">
          <div className="card__header">
            <span className="card__title">Data sources</span>
          </div>
          <ul className="source-list">
            <li>
              <span>FX &amp; gold rates (fawazahmed0 Currency API)</span>
              <span className="badge badge--muted">daily</span>
            </li>
            <li>
              <span>Metro Markets — fixed basket prices</span>
              <span className="badge badge--muted">daily</span>
            </li>
            <li>
              <span>CBE monthly Consumer Price Index (manual file)</span>
              <span className="badge badge--muted">monthly</span>
            </li>
            <li>
              <span>World Bank annual inflation</span>
              <span className="badge badge--muted">annual</span>
            </li>
          </ul>
        </section>

        <section className="card" aria-label="Team">
          <div className="card__header">
            <span className="card__title">Team</span>
          </div>
          <ul className="team-list">
            <li>Ahmed El Sayed</li>
            <li>Ali Ahmed Farag</li>
            <li>Amr Nabil</li>
            <li>Kareem Shehata</li>
            <li>Ahmed</li>
          </ul>
        </section>

        <section className="card" aria-label="Contact">
          <div className="card__header">
            <span className="card__title">Contact</span>
          </div>
          <p style={{ fontSize: "var(--text-sm)", color: "var(--ink-500)" }}>
            Project owner:
          </p>
          <p style={{ margin: "0.3rem 0" }}>
            <a
              href="https://github.com/Ali-Ahmed-Farag"
              target="_blank"
              rel="noreferrer"
            >
              github.com/Ali-Ahmed-Farag
            </a>
          </p>
        </section>
      </div>
    </>
  );
}
