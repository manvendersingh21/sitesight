import { useId } from 'react';

export function HouseArt({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  const wallId = `wall-${id}`;
  const roofId = `roof-${id}`;
  return (
    <svg className={className} viewBox="0 0 600 500" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={wallId} x1="180" y1="200" x2="350" y2="440" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fffef8" />
          <stop offset="1" stopColor="#e8e9d9" />
        </linearGradient>
        <linearGradient id={roofId} x1="170" y1="80" x2="470" y2="220" gradientUnits="userSpaceOnUse">
          <stop stopColor="#3c795e" />
          <stop offset="1" stopColor="#164c36" />
        </linearGradient>
      </defs>
      <ellipse cx="303" cy="417" rx="218" ry="48" fill="#b7c8ab" opacity=".35" />
      <path d="m112 390 196-99 212 101-198 88Z" fill="#cad6b9" />
      <path d="m144 239 178 86v118l-178-87Z" fill={`url(#${wallId})`} />
      <path d="m322 325 146-76v117l-146 77Z" fill="#d9dfca" />
      <path d="m144 239 34-110 144 73v123Z" fill="#f5f4e7" />
      <path d="m178 129 148-73 177 162-181 107Z" fill={`url(#${roofId})`} />
      <path d="m122 241 49-132 155-76 194 184-17 9L325 56l-142 73-39 124Z" fill="#164f39" />
      <path d="m196 132 144-69M217 153 145 190m95-17L382 97m-120 97 142-76m-120 97 142-76m-120 97 142-76m-120 97 142-76" stroke="#7caa89" strokeWidth="2" opacity=".35" />
      <path d="m396 105 27-13 25 13v75l-25 13-27-26Z" fill="#c5cfb9" />
      <path d="m423 117 25-12v75l-25 13Z" fill="#9eb59b" />
      <path d="m392 104 30-16 30 15-30 16Z" fill="#e9eadb" />
      <path d="m170 265 49 24v54l-49-24Z" fill="#b7d7c4" stroke="#fffef5" strokeWidth="7" />
      <path d="m195 277 0 54m-25-39 49 24" stroke="#fffef5" strokeWidth="4" />
      <path d="m253 305 43 21v102l-43-22Z" fill="#438062" />
      <path d="m261 319 26 13v39l-26-13Z" fill="#bed8bf" />
      <path d="m288 384 0 8" stroke="#f3e2ac" strokeWidth="4" strokeLinecap="round" />
      <path d="m349 329 37-19v50l-37 20Zm59-30 36-19v50l-36 19Z" fill="#97baa2" stroke="#edf0df" strokeWidth="6" />
      <path d="m368 319 0 51m58-61v31" stroke="#edf0df" strokeWidth="3" />
      <path d="m249 408 51 25 15 24-69-34Z" fill="#b9c2ab" />
      <path d="m246 423 69 34v9l-69-33Z" fill="#9da997" />
      <path d="m373 392 42-21 37 18-41 23Z" fill="#f7f7ec" />
      <path d="m373 392 38 20v42l-38-19Z" fill="#c6cec0" />
      <path d="m411 412 41-23v44l-41 21Z" fill="#a4b7a0" />
      <ellipse cx="412" cy="391" rx="20" ry="10" fill="#7a9580" />
      <ellipse cx="412" cy="391" rx="13" ry="6" stroke="#c9d4c2" strokeWidth="2" />
      <path d="m417 420 27-14m-27 21 27-14m-27 21 27-14" stroke="#738f76" strokeWidth="2" />
      <path d="M113 362v-75m-7 28 7 7 12-17" stroke="#7d8e62" strokeWidth="7" strokeLinecap="round" />
      <ellipse cx="112" cy="279" rx="32" ry="48" fill="#749868" />
      <ellipse cx="102" cy="270" rx="21" ry="38" fill="#8aa879" />
      <path d="M493 351v-56" stroke="#7d8e62" strokeWidth="6" />
      <ellipse cx="493" cy="287" rx="24" ry="37" fill="#83a171" />
      <path d="m158 380 64 31m-63-41 61 31" stroke="#7d9c70" strokeWidth="13" strokeLinecap="round" />
      <path d="m327 460 33 16m-7-29 33 16m-7-29 33 16" stroke="#f3f1e4" strokeWidth="10" />
    </svg>
  );
}
