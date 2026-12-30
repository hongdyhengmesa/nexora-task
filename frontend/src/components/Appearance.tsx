import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Monitor, Moon, Palette, Sun, Trash2 } from 'lucide-react';
import { BackgroundApi, apiError } from '../api';

type Mode = 'light' | 'dark' | 'system';
const key = 'nexora.theme';
const system = window.matchMedia('(prefers-color-scheme: dark)');
function readMode(): Mode {
  const value = localStorage.getItem(key);
  return value === 'dark' || value === 'light' ? value : 'system';
}
const Theme = createContext<{ mode: Mode; dark: boolean; choose: (mode: Mode) => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState(readMode);
  const [systemDark, setSystemDark] = useState(system.matches);
  const dark = mode === 'system' ? systemDark : mode === 'dark';
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  useEffect(() => {
    const update = () => setSystemDark(system.matches);
    const sync = () => setMode(readMode());
    system.addEventListener('change', update);
    window.addEventListener('storage', sync);
    return () => {
      system.removeEventListener('change', update);
      window.removeEventListener('storage', sync);
    };
  }, []);
  function choose(value: Mode) {
    localStorage.setItem(key, value);
    setMode(value);
  }
  return <Theme.Provider value={{ mode, dark, choose }}>{children}</Theme.Provider>;
}

export function ThemeToggle() {
  const { dark, choose } = useContext(Theme)!;
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button className="btn-icon theme-toggle" title={label} aria-label={label}
      onClick={() => choose(dark ? 'light' : 'dark')}>
      {dark ? <Sun size={19} /> : <Moon size={19} />}
    </button>
  );
}

export function useBackground(userId: string) {
  return useQuery({
    queryKey: ['background', userId],
    queryFn: BackgroundApi.get,
    staleTime: 5 * 60 * 1000,
    gcTime: 0,
  });
}

async function prepareBackground(file: File) {
  if (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) || file.size > 10 * 1024 ** 2) {
    throw new Error('Choose a JPG, PNG or WebP up to 10 MB.');
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This image could not be read. Try another file.');
  });
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Unable to resize this image.')), 'image/jpeg', 0.82);
    });
  } finally {
    image.close();
  }
}

const modes = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const;

export default function Appearance({ userId }: { userId: string }) {
  const { mode, choose } = useContext(Theme)!;
  const picker = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const background = useBackground(userId);
  const image = background.data?.image;
  const change = useMutation({
    mutationFn: async (file: File | null) => {
      if (!file) return BackgroundApi.remove();
      const jpeg = await prepareBackground(file);
      return BackgroundApi.upload(jpeg);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['background', userId] }),
  });
  return (
    <section className="card appearance">
      <h2 className="card-header"><Palette size={18} /> Appearance</h2>
      <div className="card-body">
        <h3>Theme on this browser</h3>
        <div className="theme-options" role="group" aria-label="Theme">
          {modes.map(({ value, label, icon: Icon }) => (
            <button key={value} aria-pressed={mode === value} onClick={() => choose(value)}>
              <Icon size={18} />{label}
            </button>
          ))}
        </div>
        <h3>Workspace background</h3>
        {image && <img className="background-preview" src={image} alt="Current workspace background" />}
        <input hidden type="file" ref={picker} aria-label="Workspace background" accept="image/jpeg,image/png,image/webp"
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) change.mutate(file);
          }} />
        <div className="background-actions">
          <button className="btn btn-ghost btn-sm" disabled={background.isLoading || change.isPending}
            onClick={() => picker.current?.click()}>
            <ImagePlus size={16} /> {image ? 'Change image' : 'Upload image'}
          </button>
          {image && <button className="btn btn-ghost btn-sm" disabled={change.isPending}
            onClick={() => change.mutate(null)}><Trash2 size={15} /> Remove</button>}
        </div>
        <p className="small muted">JPG, PNG or WebP up to 10 MB. Only you see this background.</p>
        {change.isPending && <p role="status">Saving background…</p>}
        {change.isError ? <p role="alert">{apiError(change.error, change.error.message)}</p>
          : background.isError && <p role="alert">Could not load the background.
            <button className="btn btn-ghost btn-sm" onClick={() => background.refetch()}>Retry</button>
          </p>}
      </div>
    </section>
  );
}
