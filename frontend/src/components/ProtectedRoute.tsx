import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Spinner } from './ui';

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
  if (management && user.role === 'EMPLOYEE') return <Navigate to="/" replace />;
  return <Outlet />;
}
