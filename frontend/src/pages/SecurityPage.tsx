import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { Monitor, ShieldCheck } from 'lucide-react';
import { api, apiError, TOKEN_KEY } from '../api';
import { useAuth } from '../auth/AuthContext';
import './security.css';

type Session = { id: string; name: string; current: boolean; device: string; ip: string; createdAt: string };
type Overview = {
  currentIp: string;
  events: { id: string; action: string; risk: string; user?: { fullName: string }; device: string;
    ip: string; createdAt: string; target?: string }[];
  blocks: { ip: string; reason: string; expiresAt: string }[];
  totals: { risk: string; _count: number }[];
};
const date = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function AuthenticatorSetup() {
  const { user, logout } = useAuth();
  const [setup, setSetup] = useState<{ uri: string; secret: string }>();
  const [codes, setCodes] = useState<string[]>();
  const [factor, setFactor] = useState('');
  const [value, setValue] = useState('');
  const submit = useMutation({
    mutationFn: async () => {
      if (!setup) {
        setSetup((await api.post('/security/setup', { password: value, factor })).data);
        setFactor('');
      } else {
        const response = await api.post('/security/confirm', { code: value });
        localStorage.removeItem(TOKEN_KEY);
        setSetup(undefined);
        setCodes(response.data.codes);
      }
      setValue('');
    },
  });
  return <main className="security-setup">
    <form className="card security-panel" onSubmit={e => { e.preventDefault(); if (!codes && !submit.isPending) submit.mutate(); }}>
      <ShieldCheck size={32} color="var(--indigo)" />
      {codes ? <>
        <h1>Save your recovery codes</h1>
        <p>Store these privately in a password manager. Each works once. You won’t see them again.</p>
        <div className="security-codes">{codes.map(code => <code key={code}>{code}</code>)}</div>
        <p>All sessions have ended. Wait for the next code in your app before signing in.</p>
        <button type="button" className="btn btn-primary" onClick={() => void logout()}>I saved my codes · Sign in again</button>
      </> : <>
        <h1>Two-factor authentication</h1>
        {!setup && user?.twoFactor ? <p>Verify your identity to replace your authenticator. Your current app and recovery codes stay active until you confirm the new app.</p> :
          !setup ? <p>{user?.role === 'ADMIN' && 'Required for administrators. '}Confirm your password to connect an authenticator app.</p> :
          <>
            <p>Scan this QR code with your authenticator app within 10 minutes, or enter this setup key manually.</p>
            <QRCodeSVG value={setup.uri} size={196} marginSize={4} />
            <code>{setup.secret}</code>
          </>}
        <div className="field" key={setup ? 'otp' : 'password'}>
          <label htmlFor="setup-input">{setup ? 'Six-digit authenticator code' : 'Current password'}</label>
          <input id="setup-input" type={setup ? 'text' : 'password'} autoFocus required
            autoComplete={setup ? 'one-time-code' : 'current-password'} inputMode={setup ? 'numeric' : undefined}
            pattern={setup ? '[0-9]{6}' : undefined} value={value} onChange={e => setValue(e.target.value)} />
        </div>
        {user?.twoFactor && !setup && <div className="field">
          <label htmlFor="current-factor">Current authenticator or recovery code</label>
          <input id="current-factor" autoComplete="one-time-code" maxLength={16} required
            value={factor} onChange={e => setFactor(e.target.value)} />
        </div>}
        {submit.error && <p className="alert alert-error" role="alert">{apiError(submit.error)}</p>}
        <button className="btn btn-primary" disabled={submit.isPending}>{setup ? 'Verify and enable' : 'Connect authenticator'}</button>
        {setup && <button type="button" className="btn" disabled={submit.isPending} onClick={() => {
          setSetup(undefined); setValue(''); submit.reset();
        }}>Start again</button>}
        {user?.role === 'ADMIN' && !user.twoFactor ? <button type="button" disabled={submit.isPending} className="btn" onClick={() => void logout()}>Sign out</button>
          : <Link to="/profile">Cancel</Link>}
      </>}
    </form>
  </main>;
}

export function Sessions({ all = false }: { all?: boolean }) {
  const { user, logout } = useAuth();
  const cache = useQueryClient();
  const list = useQuery({
    queryKey: ['security', 'sessions', user?.id, all],
    queryFn: async () => (await api.get<Session[]>('/security/sessions', { params: { scope: all ? 'all' : 'mine' } })).data,
    refetchInterval: 30000,
  });
  const revoke = useMutation({
    mutationFn: async (id?: string) => {
      await api.delete('/security/sessions' + (id ? '/' + id : ''));
      if (!id) {
        localStorage.removeItem(TOKEN_KEY);
        await logout();
      } else await cache.invalidateQueries({ queryKey: ['security'] });
    },
  });
  return <section className="card security-panel">
    <h2><Monitor size={18} /> Active sessions</h2>
    {!all && (user?.twoFactor ? <p>Two-factor authentication is enabled. <Link to="/two-factor">Replace authenticator</Link></p> : <Link to="/two-factor">Set up two-factor authentication</Link>)}
    {(list.error || revoke.error) && <p role="alert">{apiError(list.error || revoke.error)}</p>}
    {list.isLoading && <p>Loading sessions…</p>}
    {list.data?.map(s => <div className="security-row" key={s.id}>
      <div><strong>{all && s.name + ' · '}{s.device}</strong>
        <p>{s.ip} · {date(s.createdAt)}</p></div>
      {s.current ? <span className="security-tag">This device</span> :
        <button className="btn" disabled={revoke.isPending} onClick={() => {
          if (confirm('Sign ' + s.name + ' out of this session?')) revoke.mutate(s.id);
        }}>Revoke</button>}
    </div>)}
    {!all && <button className="btn" disabled={revoke.isPending} onClick={() => {
      if (confirm('Sign out of every session, including this one?')) revoke.mutate(undefined);
    }}>Sign out everywhere</button>}
  </section>;
}

export function SecurityPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState('Activity');
  const [days, setDays] = useState('1');
  const [risk, setRisk] = useState('');
  const overview = useQuery({
    queryKey: ['security', 'overview', user?.id, days, risk],
    enabled: user?.role === 'ADMIN',
    queryFn: async () => (await api.get<Overview>('/security/overview', { params: { days, risk } })).data,
    refetchInterval: 30000,
  });
  const change = useMutation({
    mutationFn: (args: { ip: string; blocked: boolean }) =>
      api.post('/security/' + (args.blocked ? 'unblock' : 'blocks'), { ip: args.ip }),
    onSuccess: () => { void overview.refetch(); },
  });
  if (user?.role !== 'ADMIN') return <Navigate to="/" replace />;
  const { data } = overview;
  const action = (ip: string, blocked: boolean) => <button className="btn" disabled={change.isPending}
    onClick={() => {
      if (confirm(blocked ? 'Unblock ' + ip + '?' : 'Block ' + ip + ' for 24 hours? Everyone sharing this address will lose API access.')) {
        change.mutate({ ip, blocked });
      }
    }}>{blocked ? 'Unblock' : 'Block IP'}</button>;
  const total = (level?: string) => data?.totals.reduce((n, item) => n + (!level || item.risk === level ? item._count : 0), 0);
  return <div className="security-page">
    <header className="page-header">
      <div><h1>Security center</h1><p className="muted">Review account activity and manage access.</p></div>
      <select aria-label="Time range" value={days} onChange={e => setDays(e.target.value)}>
        <option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
      </select>
    </header>
    <div className="security-metrics">
      {['Events', 'High risk', 'Active IP blocks'].map((label, i) => <div className="card" key={label}>
        {label}<strong>{[total(), total('high'), data?.blocks.length][i] ?? '—'}</strong>
      </div>)}
    </div>
    <div className="security-tabs">{['Activity', 'Sessions', 'IP blocks'].map(name =>
      <button key={name} className={'btn' + (tab === name ? ' btn-primary' : '')}
        aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}</div>
    {(overview.error || change.error) && <p role="alert">{apiError(overview.error || change.error)}</p>}
    {tab === 'Sessions' ? <Sessions all /> : <section className="card security-panel">
      {overview.isLoading && <p>Loading activity…</p>}
      {tab === 'Activity' ? <>
        <div className="security-tabs">
          <h2>Latest 100 events</h2>
          <select aria-label="Risk level" value={risk} onChange={e => setRisk(e.target.value)}>
            <option value="">All risks</option><option value="high">High</option>
            <option value="warning">Warning</option><option value="normal">Normal</option>
          </select>
        </div>
        {data?.events.length === 0 && <p>No matching events.</p>}
        {data?.events.map(e => <div className="security-row" key={e.id}>
          <div><span className={'security-tag ' + e.risk}>{e.risk}</span> <strong>{e.action}</strong>
            <p>{e.user?.fullName || 'System'} · {date(e.createdAt)}{e.target && ' · ' + e.target}</p>
            <p>{e.device} · {e.ip}</p></div>
          {e.ip !== data.currentIp && e.ip !== 'unknown' && (data.blocks.some(b => b.ip === e.ip) ? <span>Blocked</span> : action(e.ip, false))}
        </div>)}
      </> : <>
        <h2>Blocked addresses</h2>
        <p>20 failed sign-ins from one address in 10 minutes trigger a 15-minute block. Manual blocks last 24 hours.</p>
        {data?.blocks.length === 0 && <p>No active blocks.</p>}
        {data?.blocks.map(b => <div className="security-row" key={b.ip}>
          <div><strong>{b.ip}</strong><p>{b.reason} · Until {date(b.expiresAt)}</p></div>{action(b.ip, true)}
        </div>)}
      </>}
    </section>}
  </div>;
}
