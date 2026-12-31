import { lazy, Suspense } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Spinner } from './ui';

const Setup = lazy(() => import('../pages/SecurityPage').then(m => ({ default: m.AuthenticatorSetup })));

export function AuthenticatorSetup() {
  return <Suspense fallback={<Spinner />}><Setup /></Suspense>;
}

export default function ProtectedRoute({ management = false }: { management?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="full-center">
        <Spinner />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'ADMIN' && !user.twoFactor) return <AuthenticatorSetup />;
  if (management && user.role === 'EMPLOYEE') return <Navigate to="/" replace />;
  return <Outlet />;
}
