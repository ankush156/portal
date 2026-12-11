import { NavLink, useNavigate } from 'react-router-dom';

export function Sidebar({ isOpen = false, onClose }) {
  const navigate = useNavigate();

  function handleQuickOpenLastPlan(e) {
    e.preventDefault();
    e.stopPropagation();
    onClose?.();
    const lastId = localStorage.getItem('companion_last_plan');
    if (lastId) {
      navigate(`/companion/plan/${encodeURIComponent(lastId)}`);
    } else {
      navigate('/companion?last=1');
    }
  }

  return (
    <aside id="sidebar-container" className={`sidebar${isOpen ? ' is-open' : ''}`}>
      <div className="sidebar-brand-row">
        <NavLink to="/" className="sidebar-logo" onClick={() => onClose?.()}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" style={{ marginRight: 8 }}>
            <path
              d="M12 3L1 9L12 15L21 10.09V17H23V9L12 3ZM12 12.8L3.4 8.1L12 3.4L20.6 8.1L12 12.8Z"
              fill="#2EBD66"
            />
          </svg>
          Test Portal
        </NavLink>
        <button
          type="button"
          className="sidebar-close-btn"
          aria-label="Close navigation menu"
          onClick={() => onClose?.()}
        >
          &times;
        </button>
      </div>

      <div className="sidebar-section-title">LEARN</div>
      <nav className="sidebar-nav">
        <NavLink to="/" end className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-icon">&#8962;</span> Home
        </NavLink>
        <NavLink to="/bookmarks" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-icon">&#128278;</span> Bookmarks
        </NavLink>
        <NavLink to="/companion" className={({ isActive }) => `nav-item nav-item-split${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-split-main">
            <span className="nav-icon">&#128101;</span> Companion
          </span>
          <button
            type="button"
            className="nav-quick-jump"
            title="Jump directly to your last opened Companion plan"
            onClick={handleQuickOpenLastPlan}
          >
            &#128197;&#8599;
          </button>
        </NavLink>
      </nav>

      <div className="sidebar-section-title">TESTS</div>
      <nav className="sidebar-nav">
        <NavLink to="/revision" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-icon">&#8635;</span> Revision
        </NavLink>
        <NavLink to="/attempted" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-icon">&#10003;</span> Attempted tests
        </NavLink>
        <NavLink to="/previous-year" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-icon">&#128197;</span> Previous year
        </NavLink>
        <NavLink to="/practice" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-icon">&#128214;</span> Practice
        </NavLink>
        <NavLink to="/mock-tests" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-icon">&#128221;</span> Mock Tests
        </NavLink>
        <NavLink to="/hand-pick" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} onClick={() => onClose?.()}>
          <span className="nav-icon">&#9997;</span> Hand Pick
        </NavLink>
      </nav>

      <div className="sidebar-spacer" />

      <nav className="sidebar-nav bottom-nav">
        <a href="#settings" className="nav-item" onClick={(e) => { e.preventDefault(); onClose?.(); }}>
          <span className="nav-icon">&#9881;</span> Settings
        </a>
        <a href="#support" className="nav-item" onClick={(e) => { e.preventDefault(); onClose?.(); }}>
          <span className="nav-icon">&#63;</span> Support
        </a>
      </nav>
    </aside>
  );
}
