import { useId } from 'react';
import { Check } from 'lucide-react';
import type { ResourceCategory } from '../../../types';
import { RESOURCE_CATEGORY_META } from '../../../lib/resourceCategories';

/**
 * Ultra-premium compact category icons replacing the left-end Telegram icon slot.
 * Video, PDF (Notes), and Other are refined vector artworks matching the user's style,
 * paired with custom live Audio equalizer and Test assessment emblems.
 * Gradient IDs are scoped per instance via useId() so Android WebView never drops defs.
 */
function ClapperVideoGlyph({ className = 'w-[22px] h-[22px]' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const bodyId = `rjVidBody-${uid}`;
  const topId = `rjVidTop-${uid}`;
  return (
    <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} aria-hidden="true">
      <defs>
        <linearGradient id={bodyId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FCE7FA" />
          <stop offset="100%" stopColor="#F2B8EE" />
        </linearGradient>
        <linearGradient id={topId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#D974DF" />
          <stop offset="100%" stopColor="#B954C9" />
        </linearGradient>
      </defs>
      <g className="rj-res-clap">
        <path
          d="M5.5 11.2 C5.5 7.7 8 5.8 11.2 5.8 L20.8 5.8 C24 5.8 26.5 7.7 26.5 11.2 Z"
          fill={`url(#${topId})`}
          stroke="#2A1230"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <line x1="11.5" y1="6" x2="14.5" y2="11.1" stroke="#2A1230" strokeWidth="1.45" strokeLinecap="round" />
        <line x1="18.2" y1="6" x2="21.2" y2="11.1" stroke="#2A1230" strokeWidth="1.45" strokeLinecap="round" />
      </g>
      <rect
        x="5.5"
        y="11"
        width="21"
        height="15.2"
        rx="5"
        fill={`url(#${bodyId})`}
        stroke="#2A1230"
        strokeWidth="1.5"
      />
      <g className="rj-res-play">
        <path
          d="M13.5 15.1 C13.5 14.3 14.4 13.8 15.1 14.2 L20.4 17.7 C21.1 18.1 21.1 19.1 20.4 19.5 L15.1 23 C14.4 23.4 13.5 22.9 13.5 22.1 Z"
          fill="#C95DD1"
          stroke="#2A1230"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

function AudioWaveGlyph({ className = 'w-[22px] h-[22px]' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `rjAudGrad-${uid}`;
  return (
    <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
      </defs>
      <path
        d="M6.5 16.5 A9.5 9.5 0 0 1 25.5 16.5"
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <rect x="4.5" y="15.5" width="3.5" height="7" rx="1.75" fill="#38BDF8" />
      <rect x="24" y="15.5" width="3.5" height="7" rx="1.75" fill="#6366F1" />
      <rect x="10.4" y="13" width="2.2" height="10" rx="1.1" fill={`url(#${gradId})`} className="rj-res-wave rj-res-wave-1" />
      <rect x="13.9" y="10.5" width="2.2" height="13.5" rx="1.1" fill={`url(#${gradId})`} className="rj-res-wave rj-res-wave-2" />
      <rect x="17.4" y="12" width="2.2" height="11.5" rx="1.1" fill={`url(#${gradId})`} className="rj-res-wave rj-res-wave-3" />
      <rect x="20.9" y="14.5" width="2.2" height="8" rx="1.1" fill={`url(#${gradId})`} className="rj-res-wave rj-res-wave-4" />
    </svg>
  );
}

function NotepadNotesGlyph({ className = 'w-[22px] h-[22px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} aria-hidden="true">
      <rect x="6" y="7" width="16.5" height="20" rx="2.8" fill="#F8F7FA" stroke="#241326" strokeWidth="1.4" />
      <path d="M6.4 9.8 C6.4 8.2 7.6 7 9.2 7 L19.3 7 C20.9 7 22.1 8.2 22.1 9.8 L22.1 11.4 L6.4 11.4 Z" fill="#823B78" />
      <rect x="8.8" y="4.6" width="1.9" height="4.2" rx="0.95" fill="#F8F7FA" stroke="#241326" strokeWidth="1.1" />
      <rect x="13.3" y="4.6" width="1.9" height="4.2" rx="0.95" fill="#F8F7FA" stroke="#241326" strokeWidth="1.1" />
      <rect x="17.8" y="4.6" width="1.9" height="4.2" rx="0.95" fill="#F8F7FA" stroke="#241326" strokeWidth="1.1" />
      <line x1="9.2" y1="15" x2="17.5" y2="15" stroke="#2A162C" strokeWidth="1.3" strokeLinecap="round" />
      <line x1="9.2" y1="18.2" x2="16.2" y2="18.2" stroke="#2A162C" strokeWidth="1.3" strokeLinecap="round" />
      <line x1="9.2" y1="21.4" x2="14.5" y2="21.4" stroke="#2A162C" strokeWidth="1.3" strokeLinecap="round" />
      <line x1="9.2" y1="24.4" x2="13.2" y2="24.4" stroke="#2A162C" strokeWidth="1.3" strokeLinecap="round" />
      <g className="rj-res-pencil">
        <g transform="translate(21.5 18.5) rotate(-42)">
          <rect x="-7.5" y="-2" width="11" height="4" rx="1" fill="#833D79" stroke="#241326" strokeWidth="1.1" />
          <rect x="3.5" y="-2" width="2.4" height="4" rx="0.9" fill="#C4748E" stroke="#241326" strokeWidth="1" />
          <polygon points="-7.5,-2 -10.8,0 -7.5,2" fill="#E5D8E8" stroke="#241326" strokeWidth="1" strokeLinejoin="round" />
          <polygon points="-9.6,-0.7 -10.8,0 -9.6,0.7" fill="#241326" />
        </g>
      </g>
    </svg>
  );
}

function TestQuizGlyph({ className = 'w-[22px] h-[22px]' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `rjTestBg-${uid}`;
  return (
    <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#0D9488" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="11.5" fill="none" stroke="#10B981" strokeWidth="1.2" opacity="0.35" className="rj-res-test-ring" />
      <rect x="6.5" y="6.5" width="19" height="19" rx="5.5" fill={`url(#${bgId})`} stroke="#064E3B" strokeWidth="1.3" />
      <path
        d="M11 16.4 L14.3 19.6 L21.2 12.6"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="rj-res-test-check"
      />
      <circle cx="24" cy="8" r="2.2" fill="#FBBF24" stroke="#064E3B" strokeWidth="0.9" className="rj-res-test-spark" />
    </svg>
  );
}

function BookStackGlyph({ className = 'w-[22px] h-[22px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} aria-hidden="true">
      <g className="rj-res-books">
        <rect x="11" y="21.2" width="15" height="4.2" rx="1" fill="#F2D7CF" stroke="#362834" strokeWidth="1.1" />
        <rect x="11.5" y="17.2" width="14" height="4" rx="1" fill="#F4EFE1" stroke="#362834" strokeWidth="1.1" />
        <rect x="10.2" y="13.4" width="15.5" height="3.8" rx="1" fill="#9E4770" stroke="#362834" strokeWidth="1.1" />
        <rect x="10.8" y="9.8" width="14.2" height="3.6" rx="1" fill="#5D5A88" stroke="#362834" strokeWidth="1.1" />
        <rect x="9.8" y="5.6" width="16" height="4.2" rx="1.2" fill="#534B54" stroke="#28212A" strokeWidth="1.2" />
        <rect x="16.5" y="6.6" width="8" height="2.2" rx="0.6" fill="#F4EFE1" />
        <g transform="translate(8.8 19.8) rotate(-13)">
          <rect x="-4.5" y="-6.2" width="7.8" height="12.5" rx="1.3" fill="#B84B47" stroke="#2E1B1F" strokeWidth="1.2" />
          <rect x="2.6" y="-5.4" width="2.4" height="11" rx="0.7" fill="#F8E7D2" stroke="#2E1B1F" strokeWidth="1" />
          <line x1="-2.2" y1="-1" x2="-2.2" y2="4.2" stroke="#FCE5DF" strokeWidth="1" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}

const GLYPHS: Record<ResourceCategory, (props: { className?: string }) => JSX.Element> = {
  video: ClapperVideoGlyph,
  audio: AudioWaveGlyph,
  pdf: NotepadNotesGlyph,
  test: TestQuizGlyph,
  other: BookStackGlyph,
};

export function ResourceCategoryGlyph({ category, sizeClass = 'w-[22px] h-[22px]' }: { category: ResourceCategory; sizeClass?: string }) {
  const Glyph = GLYPHS[category];
  return <Glyph className={sizeClass} />;
}

export default function ResourceCategoryIcon({ category, done = false }: { category: ResourceCategory; done?: boolean }) {
  const meta = RESOURCE_CATEGORY_META[category];

  return (
    <span
      className={`relative w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${meta.tileClass} ${
        done ? 'ring-1 ring-secondary/45' : ''
      }`}
    >
      <ResourceCategoryGlyph category={category} />
      {done && (
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-secondary text-secondary-foreground border-2 border-card flex items-center justify-center shadow-sm"
        >
          <Check className="w-2.5 h-2.5" strokeWidth={3} />
        </span>
      )}
    </span>
  );
}
