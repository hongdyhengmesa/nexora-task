import type { ReactNode } from 'react';
import { initials } from '../lib/format';

export function Avatar({
  name,
  src,
  size = 32,
  title,
}: {
  name?: string | null;
  src?: string | null;
  size?: number;
  title?: string;
}) {
  return (
    <span
      className="avatar"
      title={title ?? name ?? ''}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {src ? <img src={src} width={size} height={size} alt="" /> : initials(name)}
    </span>
  );
}

export function AvatarStack({ names }: { names: string[] }) {
  if (names.length === 0) return <span className="muted">Unassigned</span>;
  return (
    <span className="avatar-stack">
      {names.slice(0, 3).map((name, i) => (
        <Avatar key={`${name}-${i}`} name={name} size={26} />
      ))}
      {names.length > 3 && (
        <span className="avatar avatar-more" style={{ width: 26, height: 26 }}>
          +{names.length - 3}
        </span>
      )}
    </span>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}

export function Spinner() {
  return <div className="spinner" aria-label="Loading" />;
}
