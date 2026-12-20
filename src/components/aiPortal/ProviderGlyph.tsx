import { Bot } from 'lucide-react';

export function ProviderGlyph({ id, className = 'h-4 w-4' }: { id: string; className?: string }) {
  if (id === 'claude') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 2.25a.75.75 0 0 1 .75.75v4.38l3.1-3.1a.75.75 0 1 1 1.06 1.06l-3.1 3.1h4.38a.75.75 0 0 1 0 1.5h-4.38l3.1 3.1a.75.75 0 1 1-1.06 1.06l-3.1-3.1v4.38a.75.75 0 0 1-1.5 0v-4.38l-3.1 3.1a.75.75 0 1 1-1.06-1.06l3.1-3.1H4.81a.75.75 0 0 1 0-1.5h4.38l-3.1-3.1a.75.75 0 1 1 1.06-1.06l3.1 3.1V3a.75.75 0 0 1 .75-.75Z" />
      </svg>
    );
  }
  if (id === 'gemini') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 2c.35 4.95 5.05 9.65 10 10-4.95.35-9.65 5.05-10 10-.35-4.95-5.05-9.65-10-10 4.95-.35 9.65-5.05 10-10Z" />
      </svg>
    );
  }
  return <Bot className={className} aria-hidden="true" />;
}
