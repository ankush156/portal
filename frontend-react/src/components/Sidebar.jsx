import { NavLink } from 'react-router-dom';
import {
  Home,
  Bookmark,
  RotateCcw,
  CheckCircle2,
  Calendar,
  BookOpen,
  FileText,
  PenTool,
  GraduationCap,
} from 'lucide-react';

const LEARN_LINKS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/bookmarks', label: 'Bookmarks', icon: Bookmark },
];

const TEST_LINKS = [
  { to: '/revision', label: 'Revision', icon: RotateCcw },
  { to: '/attempted', label: 'Attempted tests', icon: CheckCircle2 },
  { to: '/previous-year', label: 'Previous year', icon: Calendar },
  { to: '/practice', label: 'Practice', icon: BookOpen },
  { to: '/mock-tests', label: 'Mock Tests', icon: FileText },
  { to: '/hand-pick', label: 'Hand Pick', icon: PenTool },
];

export function Sidebar() {
  return (
    <aside className="app-sidebar">
      <NavLink to="/" className="sidebar-brand">
        <GraduationCap size={20} />
        <span>Test Portal</span>
      </NavLink>

      <div className="sidebar-section">Learn</div>
      {LEARN_LINKS.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
        >
          <Icon size={16} />
          <span>{label}</span>
        </NavLink>
      ))}

      <div className="sidebar-section">Tests</div>
      {TEST_LINKS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
        >
          <Icon size={16} />
          <span>{label}</span>
        </NavLink>
      ))}
    </aside>
  );
}
