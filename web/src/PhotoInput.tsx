import { useRef, useState, type ChangeEvent } from 'react';
import { ImagePlus, LoaderCircle, X } from 'lucide-react';
import type { RequestInput } from './api';
import { usePhotoObjectUrlPreview, useUnmountGenerationBump } from './hooks/useSiteSightEffects';

export const PHOTO_LIMIT = 5 * 1024 * 1024;
const allowed = ['image/jpeg', 'image/png', 'image/webp'];
export function readPhoto(file: File): Promise<NonNullable<RequestInput['photo']>> {
  if (!allowed.includes(file.type)) return Promise.reject(new Error('Choose a JPEG, PNG, or WebP image.'));
  if (!file.size || file.size > PHOTO_LIMIT) return Promise.reject(new Error('Choose a photo no larger than 5 MB.'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      const image_base64 = result.slice(result.indexOf(',') + 1);
      if (!image_base64) reject(new Error('This photo could not be read. Please choose it again.'));
      else resolve({ media_type: file.type, image_base64 });
    };
    reader.onerror = () => reject(new Error('This photo could not be read. Please choose it again.'));
    reader.onabort = () => reject(new Error('Photo selection was interrupted. Please choose it again.'));
    reader.readAsDataURL(file);
  });
}

export function PhotoInput({ onChange, onBusy }: { onChange: (photo: RequestInput['photo']) => void; onBusy: (busy: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const preview = usePhotoObjectUrlPreview(file);
  useUnmountGenerationBump(generation);
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (!selected) return;
    const version = ++generation.current;
    setError(''); setFile(null); onChange(undefined); setBusy(true); onBusy(true);
    try {
      const photo = await readPhoto(selected);
      if (generation.current !== version) return;
      setFile(selected); onChange(photo);
    } catch (cause) {
      if (generation.current !== version) return;
      setError(cause instanceof Error ? cause.message : 'This photo could not be read.');
      if (input.current) input.current.value = '';
    } finally {
      if (generation.current === version) { setBusy(false); onBusy(false); }
    }
  }
  function remove() { generation.current++; setFile(null); onChange(undefined); setError(''); setBusy(false); onBusy(false); if (input.current) input.current.value = ''; }
  return <div><label htmlFor="photo"><ImagePlus size={14} /> Add a photo <span className="optional">(optional)</span></label><input ref={input} id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={choose} aria-describedby="photo-help" /><p id="photo-help" className="photo-help">JPEG, PNG, or WebP · Up to 5 MB. Share a photo of the issue if it helps.</p>{busy && <p role="status" className="photo-help"><LoaderCircle className="spin" size={14} /> Preparing photo…</p>}{error && <p role="alert" className="notice error">{error}</p>}{file && preview && <figure className="photo-preview"><img src={preview} alt="Selected service request attachment" onError={() => { remove(); setError('This image could not be displayed. Please choose a valid JPEG, PNG, or WebP.'); }} /><figcaption><span>{file.name}</span><button type="button" onClick={remove}><X size={13} /> Remove photo</button></figcaption></figure>}</div>;
}
