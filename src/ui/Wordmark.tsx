import { useSvgId } from './svgId';

/** The Cairn mark: four balanced stones, lit from the upper left. */
export function CairnMark({ size = 36 }: { size?: number }) {
  const uid = useSvgId('mark');
  const g = (n: string) => `${uid}-${n}`;
  const stones: { d: string; fill: string; shadow?: string }[] = [
    {
      d: 'M5.4 33.4c0-3.4 6.3-5.7 14.3-5.7 8.6 0 15 2.2 15 5.4 0 3.1-6.4 5.3-14.6 5.3-8.4 0-14.7-1.7-14.7-5z',
      fill: g('slate'),
    },
    {
      d: 'M8.6 25.3c.2-2.9 5-4.8 10.6-4.8 6.2 0 11 1.8 10.8 4.6-.2 2.6-4.8 4.2-10.6 4.2-6.3 0-11-1.5-10.8-4z',
      fill: g('sand'),
      shadow: 'M9.6 28.4c3 1.4 7 1.9 10.6 1.8 4-.1 7.6-.8 9.2-2.1',
    },
    {
      d: 'M13.2 17.9c0-2.4 3.4-4 7.8-4 4.4 0 7.7 1.5 7.7 3.8 0 2.2-3.3 3.7-7.7 3.7-4.5 0-7.8-1.3-7.8-3.5z',
      fill: g('slate'),
      shadow: 'M14 20.4c2 1 4.6 1.4 7.2 1.4 2.8 0 5.4-.6 6.8-1.6',
    },
    {
      d: 'M15.6 11.3c0-2 2-3.6 4.8-3.6 2.6 0 4.5 1.4 4.5 3.4 0 1.9-2 3.1-4.6 3.1-2.8 0-4.7-1-4.7-2.9z',
      fill: g('sand'),
      shadow: 'M16.2 13.2c1.3.8 2.6 1.1 4 1.1 1.5 0 3-.4 4-1.1',
    },
  ];
  return (
    <svg className="cairn-mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={g('slate')} cx="34%" cy="22%" r="85%">
          <stop offset="0" stopColor="#e9e4da" />
          <stop offset="0.38" stopColor="#8f8b84" />
          <stop offset="1" stopColor="#2b2a29" />
        </radialGradient>
        <radialGradient id={g('sand')} cx="34%" cy="22%" r="85%">
          <stop offset="0" stopColor="#ffe8bd" />
          <stop offset="0.4" stopColor="#c08b4c" />
          <stop offset="1" stopColor="#3f2a17" />
        </radialGradient>
        <radialGradient id={g('glow')} cx="50%" cy="60%" r="50%">
          <stop offset="0" stopColor="#f3b45a" stopOpacity="0.35" />
          <stop offset="1" stopColor="#f3b45a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="20" cy="24" rx="19" ry="16" fill={`url(#${g('glow')})`} />
      {stones.map((s, i) => (
        <g key={i}>
          <path d={s.d} fill={`url(#${s.fill})`} stroke="#0d0d0d" strokeOpacity="0.55" strokeWidth="0.6" />
          {s.shadow && <path d={s.shadow} fill="none" stroke="#000" strokeOpacity="0.35" strokeWidth="0.9" strokeLinecap="round" />}
        </g>
      ))}
    </svg>
  );
}

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? 'wordmark wordmark--compact' : 'wordmark'}>
      <CairnMark size={compact ? 28 : 38} />
      <div className="wordmark__text">
        <span className="wordmark__name">CAIRN</span>
        {!compact && <span className="wordmark__tag">landscape studio</span>}
      </div>
    </div>
  );
}
