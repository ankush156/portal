export function PlaceholderPage({ title, legacyPath }) {
  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>{title}</h1>
            <p>Scheduled for Phase 2 of the React migration</p>
          </div>
          {legacyPath && (
            <a className="btn btn-primary" href={legacyPath}>
              Open Classic {title} →
            </a>
          )}
        </div>
      </section>
      <div className="empty-state">
        {title} will be migrated to React in Phase 2. Phase 1 covers the persistent Sidebar, Theme Sync, Home, Revision, Previous Year, and Bookmarks.
      </div>
    </div>
  );
}
