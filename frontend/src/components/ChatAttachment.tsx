import { useEffect, useRef, useState } from 'react';
import { Download, Eye, FileText, Image, X } from 'lucide-react';
import { TasksApi } from '../api';
import type { ChatFile } from '../api/types';
import { formatBytes } from '../lib/format';

function useObjectUrl(blob?: Blob) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return blob ? url : undefined;
}

export function SelectedFile({ file, busy, onRemove }: {
  file: File;
  busy: boolean;
  onRemove: () => void;
}) {
  const image = useObjectUrl(['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ? file : undefined);
  return (
    <div className="chat-file draft">
      {image ? <img src={image} alt="" /> : <FileText size={20} />}
      <div><strong>{file.name}</strong><span>{formatBytes(file.size)}</span></div>
      <button type="button" className="btn-icon" disabled={busy} aria-label="Remove file" onClick={onRemove}>
        <X size={16} />
      </button>
    </div>
  );
}

export function ChatAttachment({ taskId, commentId, file }: {
  taskId: string;
  commentId: string;
  file: ChatFile;
}) {
  const [preview, setPreview] = useState<Blob>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const src = useObjectUrl(preview);
  const image = file.mimeType.startsWith('image/');

  useEffect(() => {
    if (src) dialog.current?.showModal();
  }, [src]);

  async function open(view: boolean) {
    setBusy(true);
    setError('');
    try {
      const blob = await TasksApi.chatFile(taskId, commentId);
      if (view) {
        setPreview(blob);
      } else {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = file.fileName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch {
      setError('Unable to load this file. Check your connection and task access.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="chat-file">
        {image ? <Image size={18} /> : <FileText size={18} />}
        <div>
          <strong title={file.fileName}>{file.fileName}</strong>
          <span>{busy ? 'Loading…' : formatBytes(file.fileSize)}</span>
        </div>
        {image && (
          <button className="btn-icon file-preview" disabled={busy} onClick={() => open(true)}
            title="Preview" aria-label="Preview">
            <Eye size={17} /><span>Preview</span>
          </button>
        )}
        <button className="btn-icon" disabled={busy} title="Download file"
          aria-label={'Download ' + file.fileName} onClick={() => open(false)}>
          <Download size={17} />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {src && (
        <dialog ref={dialog} className="chat-preview" aria-label={file.fileName}
          onClose={() => setPreview(undefined)} onClick={e => {
            if (e.target === e.currentTarget) dialog.current?.close();
          }}>
          <div>
            <strong>{file.fileName}</strong>
            <a href={src} download={file.fileName} className="btn-icon" aria-label="Download image"><Download size={18} /></a>
            <button className="btn-icon" aria-label="Close preview" onClick={() => dialog.current?.close()}><X size={18} /></button>
          </div>
          <img src={src} alt={file.fileName} onError={() => {
            dialog.current?.close();
            setError('Image preview unavailable. Download the file to view it.');
          }} />
        </dialog>
      )}
    </>
  );
}
