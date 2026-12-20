import { Icon } from './Icons';

const WINDOWS_LEFT = [
  [0, 0, 1],
  [1, 0, 0],
  [2, 0, 1],
  [3, 0, 1],
  [0, 1, 0],
  [1, 1, 1],
  [2, 1, 0],
  [3, 1, 0],
  [0, 2, 1],
  [1, 2, 0],
  [2, 2, 1],
  [3, 2, 0],
  [0, 3, 0],
  [1, 3, 1],
  [2, 3, 1],
  [3, 3, 0],
  [0, 4, 1],
  [1, 4, 0],
  [2, 4, 0],
  [3, 4, 1]
];

const WINDOWS_MIDDLE = [
  [0, 0, 0],
  [1, 0, 1],
  [2, 0, 0],
  [3, 0, 0],
  [0, 1, 1],
  [1, 1, 0],
  [2, 1, 1],
  [3, 1, 1],
  [0, 2, 0],
  [1, 2, 1],
  [2, 2, 0],
  [3, 2, 0],
  [0, 3, 1],
  [1, 3, 0],
  [2, 3, 1],
  [3, 3, 0],
  [0, 4, 0],
  [1, 4, 1],
  [2, 4, 1],
  [3, 4, 0],
  [0, 5, 1],
  [1, 5, 0],
  [2, 5, 0],
  [3, 5, 1]
];

const WINDOWS_RIGHT = [
  [0, 0, 1],
  [1, 0, 0],
  [2, 0, 1],
  [0, 1, 0],
  [1, 1, 1],
  [2, 1, 0],
  [0, 2, 1],
  [1, 2, 0],
  [2, 2, 1],
  [0, 3, 0],
  [1, 3, 1],
  [2, 3, 0]
];

function WindowGrid({
  x,
  y,
  gapX = 28,
  gapY = 32,
  cells
}: {
  x: number;
  y: number;
  gapX?: number;
  gapY?: number;
  cells: number[][];
}) {
  return (
    <g>
      {cells.map(([col, row, on], index) => (
        <rect
          key={`${col}-${row}`}
          x={x + col * gapX}
          y={y + row * gapY}
          width={17}
          height={20}
          rx={3}
          className={on ? `win win--on win--d${index % 5}` : 'win win--off'}
        />
      ))}
    </g>
  );
}

export function SwitchboardArt() {
  return (
    <div className="art-frame" aria-hidden="true">
      <svg className="art-svg" viewBox="0 0 640 460" role="presentation">
        <defs>
          <radialGradient id="kh-moon-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--art-moon)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--art-moon)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="kh-building-a" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--art-b1-top)" />
            <stop offset="100%" stopColor="var(--art-b1)" />
          </linearGradient>
          <linearGradient id="kh-building-b" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--art-b2-top)" />
            <stop offset="100%" stopColor="var(--art-b2)" />
          </linearGradient>
          <linearGradient id="kh-building-c" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--art-b3-top)" />
            <stop offset="100%" stopColor="var(--art-b3)" />
          </linearGradient>
        </defs>

        <circle cx="556" cy="74" r="74" fill="url(#kh-moon-glow)" />
        <circle cx="556" cy="74" r="27" className="art-moon" />
        <circle cx="548" cy="66" r="5" className="art-moon-crater" />
        <circle cx="566" cy="82" r="3.4" className="art-moon-crater" />
        <circle cx="562" cy="62" r="2.2" className="art-moon-crater" />

        <g className="art-stars">
          <circle cx="88" cy="64" r="2" className="star star--1" />
          <circle cx="184" cy="42" r="1.6" className="star star--2" />
          <circle cx="262" cy="76" r="2.2" className="star star--3" />
          <circle cx="352" cy="40" r="1.5" className="star star--4" />
          <circle cx="438" cy="86" r="1.8" className="star star--2" />
          <circle cx="616" cy="152" r="1.8" className="star star--1" />
          <circle cx="34" cy="142" r="1.6" className="star star--3" />
          <circle cx="318" cy="98" r="1.3" className="star star--4" />
        </g>

        <g className="art-signal">
          <path d="M156 246c0-38 26-64 60-64" className="signal-line signal-line--1" />
          <path d="M170 246c0-26 18-44 42-44" className="signal-line signal-line--2" />
          <circle cx="160" cy="244" r="5" className="signal-dot" />
          <circle cx="160" cy="244" r="11" className="signal-ring signal-ring--1" />
          <circle cx="160" cy="244" r="11" className="signal-ring signal-ring--2" />
        </g>

        <g className="art-buildings">
          <rect x="56" y="196" width="150" height="230" rx="12" fill="url(#kh-building-a)" />
          <rect x="68" y="184" width="44" height="14" rx="4" fill="var(--art-b1-top)" />
          <rect x="50" y="420" width="162" height="8" rx="4" fill="var(--art-b1)" />
          <WindowGrid x={72} y={216} cells={WINDOWS_LEFT} />
          <rect x="112" y="392" width="36" height="32" rx="3" className="art-door" />

          <rect x="220" y="128" width="176" height="298" rx="14" fill="url(#kh-building-b)" />
          <rect x="236" y="112" width="60" height="18" rx="6" fill="var(--art-b2-top)" />
          <rect x="214" y="420" width="188" height="8" rx="4" fill="var(--art-b2)" />
          <WindowGrid x={242} y={160} gapX={32} cells={WINDOWS_MIDDLE} />
          <rect x="292" y="390" width="38" height="34" rx="3" className="art-door" />
          <path d="M280 148h56" className="art-awning" />

          <rect x="410" y="216" width="146" height="210" rx="12" fill="url(#kh-building-c)" />
          <rect x="422" y="204" width="40" height="14" rx="4" fill="var(--art-b3-top)" />
          <rect x="404" y="420" width="158" height="8" rx="4" fill="var(--art-b3)" />
          <WindowGrid x={430} y={238} gapX={38} gapY={34} cells={WINDOWS_RIGHT} />
          <rect x="472" y="390" width="34" height="34" rx="3" className="art-door" />
        </g>

        <g className="art-street">
          <line x1="20" y1="426" x2="620" y2="426" className="art-ground" />
          <rect x="590" y="316" width="5" height="110" rx="2.5" className="art-lamp-pole" />
          <path d="M592 318c0-14-14-14-22-8" className="art-lamp-arm" fill="none" />
          <circle cx="566" cy="314" r="7" className="art-lamp-bulb" />
          <circle cx="566" cy="314" r="24" className="art-lamp-glow" />
        </g>

        <g className="art-cables">
          <path d="M160 248C160 320 240 336 300 356" className="cable cable--1" fill="none" />
          <path d="M268 262C268 316 292 334 318 356" className="cable cable--2" fill="none" />
          <path d="M462 300C462 332 400 340 368 356" className="cable cable--3" fill="none" />
        </g>

        <g className="art-desk">
          <rect x="232" y="348" width="208" height="76" rx="16" className="desk-body" />
          <rect x="248" y="360" width="118" height="34" rx="8" className="desk-panel" />
          {Array.from({ length: 12 }).map((_, index) => (
            <circle
              key={index}
              cx={260 + (index % 6) * 18}
              cy={371 + Math.floor(index / 6) * 14}
              r={3}
              className={index === 2 || index === 7 || index === 9 ? 'jack jack--on' : 'jack'}
            />
          ))}
          <rect x="256" y="404" width="52" height="8" rx="4" className="desk-bar" />
          <rect x="316" y="404" width="30" height="8" rx="4" className="desk-bar desk-bar--faint" />
          <g className="desk-handset">
            <path d="M380 362c16 0 26 10 26 24v14c0 12-8 18-18 18" fill="none" className="handset-cord" />
            <rect x="388" y="358" width="42" height="14" rx="7" className="handset-piece" />
            <rect x="376" y="368" width="16" height="34" rx="7" className="handset-piece" />
            <rect x="412" y="368" width="16" height="26" rx="7" className="handset-piece" />
          </g>
          <circle cx="243" cy="388" r="4" className="led led--1" />
          <circle cx="430" cy="412" r="3" className="led led--2" />
        </g>
      </svg>

      <div className="float-card float-card--a">
        <span className="float-icon float-icon--accent">
          <Icon name="phone" size={15} />
        </span>
        <div>
          <p className="float-kicker">Incoming · 9:42 p.m.</p>
          <p className="float-title">14 Alder Street, 2B</p>
        </div>
      </div>
      <div className="float-card float-card--b">
        <span className="float-icon float-icon--ok">
          <Icon name="wrench" size={15} />
        </span>
        <div>
          <p className="float-kicker">Work order booked</p>
          <p className="float-title">WO-2045 · Harbor Plumbing</p>
        </div>
      </div>
      <div className="float-card float-card--c">
        <span className="float-icon float-icon--danger">
          <Icon name="alert" size={15} />
        </span>
        <div>
          <p className="float-kicker">Emergency scan</p>
          <p className="float-title">Gas alarm · 0 model calls</p>
        </div>
      </div>
    </div>
  );
}
