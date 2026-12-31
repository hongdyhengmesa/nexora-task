import { Sessions } from './SecurityPage';
import Appearance from '../components/Appearance';
import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Camera, History, LockKeyhole, UserRound } from 'lucide-react';
import { apiError, UsersApi, type UserUpdate } from '../api';
import type { NotificationType, User } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Avatar } from '../components/ui';
import { profilePhoto } from '../lib/profilePhoto';

const events: [NotificationType, string][] = [
  ['ASSIGNED', 'New assignments'],
  ['STATUS_CHANGED', 'Task status changes'],
  ['COMMENTED', 'Comments'],
  ['EDIT_GRANTED', 'Edit access granted'],
];
const accents = ['indigo', 'blue', 'teal', 'rose'] as const;

function useSaveProfile() {
  const { user, refresh } = useAuth();
  const client = useQueryClient();
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');
  function reset() {
    setStatus('idle');
    setError('');
  }
  async function submit(changes: UserUpdate, onSuccess?: () => void) {
    setStatus('saving');
    setError('');
    try {
      await UsersApi.update(user!.id, changes);
      await refresh();
      void client.invalidateQueries();
      onSuccess?.();
      setStatus('saved');
    } catch (err) {
      setError(apiError(err, 'Could not save changes'));
      setStatus('idle');
    }
  }
  return { submit, reset, error, isPending: status === 'saving', isSuccess: status === 'saved' };
}

function SaveRow({ save, label, disabled }: {
  save: ReturnType<typeof useSaveProfile>;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="profile-actions">
      {save.error && <span role="alert">{save.error}</span>}
      {save.isSuccess && <span role="status">Changes saved</span>}
      <button className="btn btn-primary" disabled={disabled || save.isPending}>
        {save.isPending ? 'Saving…' : label}
      </button>
    </div>
  );
}

function PersonalDetails({ user }: { user: User }) {
  const save = useSaveProfile();
  const picker = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState(user.avatarUrl);
  const [processing, setProcessing] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [email, setEmail] = useState(user.email);
  const changingEmail = email.trim().toLowerCase() !== user.email;

  async function choosePhoto(file: File) {
    setProcessing(true);
    setPhotoError('');
    try {
      setPhoto(await profilePhoto(file));
    } catch (error) {
      setPhotoError(error instanceof Error && error.name === 'Error'
        ? error.message : 'Unable to read this image. Try a different file.');
    } finally {
      setProcessing(false);
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    void save.submit({
      fullName: String(fields.get('fullName')).trim(),
      phone: String(fields.get('phone')).trim(),
      jobTitle: String(fields.get('jobTitle')).trim() || null,
      ...(photo !== user.avatarUrl && { avatarUrl: photo }),
      ...(changingEmail && { email: email.trim(), currentPassword: String(fields.get('currentPassword')) }),
    });
  }

  return (
    <form className="card" onSubmit={submit} onChange={() => save.reset()}>
      <h2 className="card-header"><UserRound size={18} /> Personal details</h2>
      <fieldset disabled={save.isPending}>
        <div className="profile-photo">
          <Avatar name={user.fullName} src={photo} size={76} />
          <div>
            <input hidden ref={picker} type="file" accept="image/jpeg,image/png,image/webp"
              aria-label="Profile photo" onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void choosePhoto(file);
              }} />
            <button type="button" className="btn btn-ghost btn-sm" disabled={processing}
              onClick={() => picker.current?.click()}><Camera size={15} /> Upload photo</button>
            {photo && <button type="button" className="btn btn-ghost btn-sm" disabled={processing}
              onClick={() => { setPhoto(null); setPhotoError(''); save.reset(); }}>Remove</button>}
            <p className="small muted">JPG, PNG or WebP up to 5 MB</p>
          </div>
        </div>
        {photoError && <p role="alert">{photoError}</p>}
        <div className="form-grid">
          <div className="field">
            <label htmlFor="profile-name">Full name</label>
            <input id="profile-name" name="fullName" autoComplete="name" required minLength={2} defaultValue={user.fullName} />
          </div>
          <div className="field">
            <label htmlFor="profile-email">Email address</label>
            <input id="profile-email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="phone">Phone number</label>
            <input type="tel" id="phone" name="phone" autoComplete="tel" maxLength={32} defaultValue={user.phone ?? ''} placeholder="Add a phone number" />
          </div>
          <div className="field">
            <label htmlFor="jobTitle">Job title</label>
            <input id="jobTitle" name="jobTitle" autoComplete="organization-title" defaultValue={user.jobTitle ?? ''} placeholder="Add a job title" />
          </div>
        </div>
        {changingEmail && <div className="field">
          <label htmlFor="email-password">Confirm your current password to change your sign-in email</label>
          <input type="password" id="email-password" name="currentPassword" autoComplete="current-password" required />
        </div>}
        <div className="profile-work">
          <div>Department<strong>{user.department?.name ?? 'Unassigned'}</strong></div>
          <div>Role<strong>{user.role.toLowerCase()}</strong></div>
        </div>
        <SaveRow save={save} label="Save profile" disabled={processing} />
      </fieldset>
    </form>
  );
}

function PasswordForm() {
  const save = useSaveProfile();
  const confirmation = useRef<HTMLInputElement>(null);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const { current, next, confirm } = Object.fromEntries(new FormData(form)) as Record<string, string>;
    confirmation.current?.setCustomValidity(next === confirm ? '' : 'Passwords do not match');
    if (!form.reportValidity()) return;
    void save.submit({ currentPassword: current, password: next }, () => form.reset());
  }
  return (
    <form className="card" onSubmit={submit} onChange={() => save.reset()}>
      <h2 className="card-header"><LockKeyhole size={18} /> Change password</h2>
      <fieldset disabled={save.isPending}>
        <div className="field">
          <label htmlFor="current">Current password</label>
          <input id="current" name="current" type="password" autoComplete="current-password" required />
        </div>
        <div className="form-grid" onInput={() => confirmation.current?.setCustomValidity('')}>
          <div className="field">
            <label htmlFor="next">New password</label>
            <input id="next" name="next" type="password" required minLength={8} placeholder="At least 8 characters" autoComplete="new-password" />
          </div>
          <div className="field">
            <label htmlFor="confirm">Confirm new password</label>
            <input ref={confirmation} id="confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
          </div>
        </div>
        <SaveRow save={save} label="Change password" />
      </fieldset>
    </form>
  );
}

function Preferences({ user }: { user: User }) {
  const save = useSaveProfile();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    void save.submit({
      accent: fields.get('accent') as User['accent'],
      mutedEvents: events.filter(([type]) => !fields.has(type)).map(([type]) => type),
    });
  }
  return (
    <form className="card" onSubmit={submit} onChange={() => save.reset()}>
      <h2 className="card-header"><Bell size={18} /> Preferences</h2>
      <fieldset disabled={save.isPending}>
        <h3>In-app notifications</h3>
        {events.map(([type, label]) => (
          <label key={type} className="profile-event">
            {label}
            <input type="checkbox" name={type} defaultChecked={!user.mutedEvents?.includes(type)} />
          </label>
        ))}
        <h3>Workspace accent</h3>
        <div className="profile-colors">
          {accents.map(color => (
            <label key={color} data-accent={color}>
              <input type="radio" name="accent" value={color} defaultChecked={(user.accent ?? 'indigo') === color} />
              {color}
            </label>
          ))}
        </div>
        <SaveRow save={save} label="Save preferences" />
      </fieldset>
    </form>
  );
}

export default function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="profile-page">
      <header className="page-header">
        <div>
          <h1>My profile</h1>
          <p className="muted">Manage your account and workspace preferences.</p>
        </div>
      </header>
      <div className="profile-grid">
        <div>
          <PersonalDetails user={user} />
          <PasswordForm />
          <Sessions />
        </div>
        <div>
          <Appearance userId={user.id} />
          <Preferences user={user} />
          <section className="card">
            <h2 className="card-header"><History size={18} /> Recent sign-ins</h2>
            <div className="profile-history">
              {!user.signIns?.length && <p className="muted">Your next sign-in will appear here.</p>}
              {user.signIns?.map(date => (
                <time key={date} dateTime={date}>
                  {new Date(date).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                  <span className="muted">{new Date(date).toLocaleTimeString(undefined, { timeStyle: 'medium' })}</span>
                </time>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
