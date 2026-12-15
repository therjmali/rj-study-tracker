import { ICON_VIEWBOX, iconShapes, type LauncherIcon } from '@/platform/launcherIcons';

/** One launcher-icon design, drawn from the same data the Android build uses. */
export default function LauncherIconArt({ icon, className }: { icon: LauncherIcon; className?: string }) {
  const { transform, shapes } = iconShapes(icon);
  return (
    <svg viewBox={ICON_VIEWBOX} className={className} role="img" aria-label={`${icon.label} icon`} preserveAspectRatio="xMidYMid slice">
      <rect x="18" y="18" width="72" height="72" fill={icon.bg} />
      <g transform={transform}>
        {shapes.map((s, i) => (
          <path
            key={i} d={s.d} fill={s.fill} fillOpacity={s.fillOpacity}
            stroke={s.stroke} strokeWidth={s.strokeWidth} strokeLinecap="round" strokeLinejoin="round"
          />
        ))}
      </g>
    </svg>
  );
}
