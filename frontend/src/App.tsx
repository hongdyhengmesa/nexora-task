import { lazy, Suspense } from 'react';
import { Spinner } from './components/ui';
import MessagesPage from './pages/MessagesPage';
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute, { AuthenticatorSetup } from './components/ProtectedRoute';
import Layout from './components/Layout';
import AuthLayout from './components/AuthLayout';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import AcceptInvitePage from './pages/AcceptInvitePage';
import DashboardPage from './pages/DashboardPage';
import TasksPage from './pages/TasksPage';
import TaskDetailPage from './pages/TaskDetailPage';
import ProjectsPage from './pages/ProjectsPage';
import ReviewsPage from './pages/ReviewsPage';
import TeamPage from './pages/TeamPage';
import CategoriesPage from './pages/CategoriesPage';

const SecurityPage = lazy(() => import('./pages/SecurityPage').then(m => ({ default: m.SecurityPage })));
const ProjectPage = lazy(() => import('./pages/ProjectPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));

export default function App() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/signup" element={<SignupPage />} />
      </Route>
      <Route path="/accept-invite" element={<AcceptInvitePage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/two-factor" element={<AuthenticatorSetup />} />
        <Route element={<Layout />}>
          <Route path="/security" element={<Suspense fallback={<Spinner />}><SecurityPage /></Suspense>} />
          <Route path="/" element={<DashboardPage />} />
          <Route path="/profile" element={<Suspense fallback={<Spinner />}><ProfilePage /></Suspense>} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/tasks/:id" element={<TaskDetailPage />} />
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/projects/:projectId" element={<Suspense fallback={<Spinner />}><ProjectPage /></Suspense>} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route element={<ProtectedRoute management />}>
            <Route path="/team" element={<TeamPage />} />
            <Route path="/categories" element={<CategoriesPage />} />
            <Route path="/reviews" element={<ReviewsPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
