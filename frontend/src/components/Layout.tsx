import { ThemeToggle, useBackground } from './Appearance';
import Brand from './Brand';
import { useQuery } from '@tanstack/react-query';
import { ProjectsApi } from '../api';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useMatch, useLocation, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  LayoutDashboard,
  MessagesSquare,
  ClipboardCheck,
  CalendarDays,
  UserRound,
  CircleCheck,
  Clock3,
  CirclePause,
  ListChecks,
  FolderKanban,
  Users,
  Tags,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  ChevronRight,
  Search,
} from 'lucide-react';
import { useInbox } from '../lib/useInbox';
import { useLiveUpdates } from '../lib/useLiveUpdates';
import { useAuth } from '../auth/AuthContext';
import ConfirmDialog from './ConfirmDialog';
import NotificationBell from './NotificationBell';
import { Avatar } from './ui';

function navigation(role: string) {
  const employee = role === 'EMPLOYEE';
  return [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/tasks', label: employee ? 'My tasks' : role === 'MANAGER' ? 'Team tasks' : 'All tasks', icon: ListChecks },
    ...(!employee ? [{ to: '/tasks?scope=assigned', label: 'My tasks', icon: UserRound }] : []),
    { to: '/messages', label: 'Messages', icon: MessagesSquare },
    { to: '/projects', label: employee ? 'My projects' : 'Projects', icon: FolderKanban },
    { to: '/tasks?view=calendar', label: 'Calendar', icon: CalendarDays },
    ...(employee ? [
      { to: '/tasks?status=IN_PROGRESS', label: 'In progress', icon: Clock3 },
      { to: '/tasks?status=IN_REVIEW', label: 'Awaiting review', icon: ClipboardCheck },
      { to: '/tasks?status=BLOCKED', label: 'Blocked', icon: CirclePause },
      { to: '/tasks?status=COMPLETED', label: 'Completed', icon: CircleCheck },
    ] : [
      { to: '/reviews', label: 'Pending reviews', icon: ClipboardCheck },
      { to: '/team', label: role === 'ADMIN' ? 'Team management' : 'My team', icon: Users },
      ...(role === 'ADMIN' ? [{ to: '/security', label: 'Security center', icon: ShieldCheck }] : []),
      { to: '/categories', label: 'Categories', icon: Tags },
    ]),
  ];
}

function ProjectMenu({ children, onSelect }: { children: ReactNode; onSelect: () => void }) {
  const { data: projects = [] } = useQuery({
    queryKey: ['projects', 'brief'],
    queryFn: ProjectsApi.brief,
  });
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const searchable = projects.length > 5;
  const term = searchable ? search.trim().toLowerCase() : '';
  const matches = term ? projects.filter(project => project.name.toLowerCase().includes(term)) : projects;

  function close() {
    setExpanded(false);
    setSearch('');
  }

  if (!projects.length) return children;
  return (
    <div className="project-menu" onKeyDown={event => {
      if (event.key === 'Escape' && expanded) {
        event.stopPropagation();
        close();
        toggle.current?.focus();
      }
    }}>
      {children}
      <button
        ref={toggle}
        className="project-menu-toggle"
        aria-expanded={expanded}
        aria-controls="project-shortcuts"
        aria-label={expanded ? 'Hide project shortcuts' : 'Show project shortcuts'}
        onClick={() => expanded ? close() : setExpanded(true)}
      >
        <ChevronRight size={16} />
      </button>
      <div id="project-shortcuts" hidden={!expanded}>
        {expanded && <>
          {searchable && (
            <label className="project-lookup">
              <Search size={14} />
              <input type="search" aria-label="Find a project" placeholder="Find a project…"
                value={search} onChange={event => setSearch(event.target.value)} />
            </label>
          )}
          <div className="project-shortcuts">
            {matches.map(project => (
              <NavLink key={project.id} to={`/projects/${project.id}`} title={project.name}
                onClick={() => { close(); onSelect(); }}>
                {project.name}
              </NavLink>
            ))}
            {!matches.length && <span className="small muted" role="status">No matching projects</span>}
          </div>
        </>}
      </div>
    </div>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { data: background } = useBackground(user!.id);
  const navigate = useNavigate();
  const location = useLocation();
  const { data: inbox } = useInbox(true);
  const unread = inbox?.chats.reduce((sum, chat) => sum + chat.unread, 0) ?? 0;
  const projectMatch = useMatch('/projects/:projectId');
  const nav = navigation(user!.role);
  const params = new URLSearchParams(location.search);
  const active = nav.find(item => {
    const [path, query] = item.to.split('?');
    if (!query || path !== location.pathname) return false;
    const [key, value] = query.split('=');
    return params.get(key) === value;
  }) ?? nav.find(item => item.to === location.pathname ||
    (item.to === '/projects' && projectMatch) ||
    (item.to === '/tasks' && location.pathname.startsWith('/tasks/')));
  const match = useMatch('/tasks/:id');
  const connected = useLiveUpdates(match?.params.id);
  const [open, setOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('tf_sidebar_collapsed') === 'true',
  );

  useEffect(() => {
    if (!open && !confirmLogout) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (confirmLogout) setConfirmLogout(false);
      else setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmLogout]);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1025px)');
    const closeDrawer = () => setOpen(false);
    desktop.addEventListener('change', closeDrawer);
    return () => desktop.removeEventListener('change', closeDrawer);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell" data-accent={user?.accent}>
      {background?.image && <div className="workspace-wallpaper" aria-hidden="true"
        style={{ backgroundImage: `url("${background.image}")` }} />}
      <aside id="sidebar" className={`sidebar ${collapsed ? 'sidebar-compact' : ''} ${open ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand">
          <Brand sidebar />
          <button
            className="btn-icon sidebar-close"
            onClick={() => setOpen(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="nav" aria-label="Workspace">
          <div className="sidebar-heading">Workspace</div>
          {nav.map(({ to, label, icon: Icon }) => {
            const link = (
              <Link key={to}
                aria-label={to === '/messages' && unread ? label + ', ' + unread + ' unread' : label}
                title={label}
                to={to}
                state={{ sidebar: true }}
                aria-current={!projectMatch && active?.to === to ? 'page' : undefined}
                className={`nav-link ${active?.to === to ? 'nav-link-active' : ''}`}
                onClick={() => setOpen(false)}
              >
                <Icon size={18} />
                <span className="sidebar-label">{label}</span>
                {to === '/messages' && unread > 0 && <span className="unread-count">{unread}</span>}
              </Link>
            );
            return to === '/projects'
              ? <ProjectMenu key={to} onSelect={() => setOpen(false)}>{link}</ProjectMenu>
              : link;
          })}
        </nav>

        <div className="sidebar-footer">
          <NavLink to="/profile" className="sidebar-user" aria-label="My profile"
            title="My profile" onClick={() => setOpen(false)}>
            <Avatar name={user?.fullName} src={user?.avatarUrl} />
            <div className="sidebar-user-info">
              <div className="sidebar-user-name">{user?.fullName}</div>
              <div className="sidebar-user-role">{user?.role}</div>
            </div>
          </NavLink>
          <button
            className="nav-link"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => setConfirmLogout(true)}
          >
            <LogOut size={18} />
            <span className="sidebar-label">Sign out</span>
          </button>
        </div>
      </aside>

      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <button
            className="btn-icon menu-btn"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-expanded={open}
            aria-controls="sidebar"
          >
            <Menu size={20} />
          </button>
          <button
            className="btn-icon sidebar-toggle"
            aria-controls="sidebar"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => {
              localStorage.setItem('tf_sidebar_collapsed', String(!collapsed));
              setCollapsed(!collapsed);
            }}
          >
            {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
          </button>
          <div className="topbar-title">
            {user?.department?.name ?? 'Workspace'}
          </div>
          <ChevronRight size={15} className="muted" />
          <strong>{location.pathname === '/profile' ? 'My profile' : active?.label}</strong>
          <div className="topbar-right">
            <ThemeToggle />
            <NotificationBell />
            <span className={`role-pill role-${user?.role.toLowerCase()}`}>
              {user?.role}
            </span>
            <NavLink to="/profile" className="profile-link" aria-label="My profile" title="My profile">
              <Avatar name={user?.fullName} src={user?.avatarUrl} size={30} />
            </NavLink>
          </div>
        </header>
        <main className="content">
          <Outlet context={{ connected }} />
        </main>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        title="Sign out?"
        message="You will need to sign in again to access your workspace."
        confirmLabel="Sign out"
        danger
        onConfirm={handleLogout}
        onCancel={() => setConfirmLogout(false)}
      />
    </div>
  );
}
