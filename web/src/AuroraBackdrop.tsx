import type { CSSProperties } from 'react';
import { Gift, Snowflake, TreePine } from 'lucide-react';
import { HouseArt } from './HouseArt';

const SNOWFLAKES = Array.from({ length: 36 }, (_, index) => ({
  left: `${((index * 61.8034) % 100).toFixed(2)}%`,
  size: `${(3 + ((index * 0.73) % 1) * 4.5).toFixed(1)}px`,
  duration: `${(14 + ((index * 0.37) % 1) * 16).toFixed(1)}s`,
  delay: `${(-((index * 0.91) % 1) * 30).toFixed(1)}s`,
  sway: `${(8 + ((index * 0.29) % 1) * 18).toFixed(0)}px`,
}));

export function AuroraBackdrop({
  intensity,
  icons = intensity === 'full',
  house = false,
}: {
  intensity: 'full' | 'calm';
  icons?: boolean;
  house?: boolean;
}) {
  return (
    <div className={`ss-aurora ${intensity}`} aria-hidden="true">
      <span className="ss-aurora-blob emerald" />
      <span className="ss-aurora-blob sky" />
      <span className="ss-aurora-blob violet" />
      <span className="ss-aurora-blob amber" />
      <span className="ss-aurora-blob coral" />
      <span className="ss-aurora-stripes" />
      <span className="ss-snow">
        {SNOWFLAKES.map((flake, index) => (
          <i
            key={index}
            style={
              {
                left: flake.left,
                width: flake.size,
                height: flake.size,
                animationDuration: flake.duration,
                animationDelay: flake.delay,
                '--sway': flake.sway,
              } as CSSProperties
            }
          />
        ))}
      </span>
      {house && <HouseArt className="ss-aurora-house" />}
      {house && (
        <span className="ss-santa-sleigh" role="img" aria-label="Santa's sleigh">
          🦌🦌🛷🎅
        </span>
      )}
      {icons && (
        <>
          <span className="ss-aurora-icon bolt">
            <Snowflake size={22} />
          </span>
          <span className="ss-aurora-icon drop">
            <Gift size={22} />
          </span>
          <span className="ss-aurora-icon flame">
            <TreePine size={22} />
          </span>
        </>
      )}
    </div>
  );
}
