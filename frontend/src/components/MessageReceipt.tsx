import { useEffect, useRef } from 'react';
import { Check, CheckCheck, X } from 'lucide-react';
import type { Receipt } from '../lib/useReceipts';
import { formatDateTime } from '../lib/format';
import { Avatar } from './ui';

export function ReceiptButton({ people, compact, onClick }: {
  people: Receipt[]; compact: boolean; onClick: () => void;
}) {
  const seen = people.filter(p => p.seenAt);
  const label = seen.length
    ? 'Seen by ' + seen[0].person.fullName + (seen.length > 1 ? ' +' + (seen.length - 1) : '')
    : people.length ? 'Delivered' : 'Sent';
  return (
    <button type="button" className="chat-receipt" onClick={onClick}
      title={label} aria-label={label + ' · Message details'}>
      {seen.length ? seen.slice(0, 3).map(({ person }) =>
        <Avatar key={person.id} name={person.fullName} src={person.avatarUrl} size={16} />)
        : people.length ? <CheckCheck size={14} /> : <Check size={14} />}
      {!compact && <span className="receipt-label">{label}</span>}
    </button>
  );
}

export function ReceiptDialog({ people, loading, failed, onClose }: {
  people: Receipt[]; loading: boolean; failed: boolean; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="receipt-dialog" aria-labelledby="receipt-title"
      onClose={onClose} onClick={event => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
      <div>
        <div className="modal-header">
          <h2 id="receipt-title">Message details</h2>
          <button className="btn-icon" aria-label="Close" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </div>
        <div className="modal-body">
          {failed ? <p role="alert">Could not refresh message details.</p>
            : loading ? <p>Checking delivery…</p>
            : !people.length && <p>Sent. No one else has received this message yet.</p>}
          {people.map(({ person, deliveredAt, seenAt }) => (
            <div className="receipt-person" key={person.id}>
              <Avatar name={person.fullName} src={person.avatarUrl} size={36} />
              <div>
                <strong>{person.fullName}</strong>
                <p>Delivered · {formatDateTime(deliveredAt)}</p>
                {seenAt && <p className="receipt-seen">Seen · {formatDateTime(seenAt)}</p>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
