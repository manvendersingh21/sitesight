import { MessageCircle, Phone } from 'lucide-react';

export function configuredPhone(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return /^\+[1-9]\d{7,14}$/.test(trimmed) ? trimmed : null;
}

export function ContactLinks() {
  const phone = configuredPhone(import.meta.env.VITE_BUSINESS_PHONE);
  if (!phone) return null;
  return (
    <div className="contact-links">
      <a href="/app">
        <Phone size={14} /> Call in App
      </a>
      <a href="/app">
        <MessageCircle size={14} /> Message in App
      </a>
    </div>
  );
}
