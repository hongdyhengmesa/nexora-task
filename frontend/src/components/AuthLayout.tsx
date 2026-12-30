import { ThemeToggle } from './Appearance';
import Brand from './Brand';
import { Navigate, NavLink, Outlet, useSearchParams } from 'react-router-dom';
import { LogIn, UserPlus } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Spinner } from './ui';

export default function AuthLayout() {
  const [params] = useSearchParams();
  const { user, loading } = useAuth();
  if (loading) return <div className="full-center"><Spinner /></div>;
  if (user) return <Navigate to={params.has('projectInvites') ? '/projects' : '/'} replace />;

  return (
    <div className="login-page login-page-split">
      <div className="login-shell">
        <aside className="login-hero" aria-label="Nexora overview">
          <div className="auth-brand-row"><Brand /><ThemeToggle /></div>
          <div className="login-hero-body">
            <h2>Work together. Move forward.</h2>
            <p>Plan projects, assign tasks, and keep track of deadlines together.</p>
          </div>
        </aside>

        <main className="login-main">
          <div className="login-main-inner">
            <nav className="auth-nav" aria-label="Account access">
              <NavLink to="/login"><LogIn size={16} /> Sign in</NavLink>
              <NavLink to="/signup"><UserPlus size={16} /> Sign up</NavLink>
            </nav>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
