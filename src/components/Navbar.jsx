import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import logoImg from '../assets/Money Flow 360 Logo.png';
import { useAuth } from '../context/AuthContext.jsx';

const PUBLIC_AUTH_ROUTES = new Set(['/', '/login', '/register', '/forgot-password']);

function isPublicAuthRoute(pathname) {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return (
    PUBLIC_AUTH_ROUTES.has(normalized) ||
    normalized === '/reset-password' ||
    normalized.startsWith('/reset-password/')
  );
}

const NAV_ITEMS = [
  { label: 'Home', to: '/dashboard' },
  { label: 'Plan Paycheck', to: '/plan-paycheck' },
  { label: 'Budget', to: '/budget' },
  { label: 'Bills', to: '/bills' },
  { label: 'Goals', to: '/goals' },
];

function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, logout } = useAuth();
  const showAuthenticatedNav = isAuthenticated && !isPublicAuthRoute(location.pathname);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  useEffect(() => {
    setIsMenuOpen(false);
  }, [location.pathname, showAuthenticatedNav]);

  const handleLogout = () => {
    setIsMenuOpen(false);
    logout();
    navigate('/', { replace: true });
  };

  return (
    <header className="site-navbar">
      <div className="navbar-inner">
        <Link className="navbar-brand" to={showAuthenticatedNav ? '/dashboard' : '/'}>
          <img
            src={logoImg}
            alt="MoneyFlow 360 By Leah Blue"
            className="navbar-brand-img"
          />
        </Link>

        {showAuthenticatedNav && (
          <>
            <button
              type="button"
              className="navbar-menu-toggle"
              aria-expanded={isMenuOpen}
              aria-controls="primary-navigation-menu"
              aria-label={isMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setIsMenuOpen((prev) => !prev)}
            >
              <span className="navbar-menu-toggle-icon" aria-hidden="true">
                {isMenuOpen ? '✕' : '☰'}
              </span>
              <span className="navbar-menu-toggle-label">{isMenuOpen ? 'Close' : 'Menu'}</span>
            </button>

            <div
              id="primary-navigation-menu"
              className={`navbar-menu ${isMenuOpen ? 'is-open' : ''}`}
            >
              <nav className="navbar-links" aria-label="Main navigation">
                {NAV_ITEMS.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setIsMenuOpen(false)}
                    className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
                  >
                    {item.label}
                  </NavLink>
                ))}
              </nav>

              <div className="navbar-actions">
                <button
                  type="button"
                  className="btn-secondary nav-action-btn"
                  onClick={handleLogout}
                >
                  Sign Out
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </header>
  );
}

export default Navbar;

