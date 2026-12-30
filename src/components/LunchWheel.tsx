export interface LunchItem {
  id: string;
  name: string;
}

export const WHEEL_PALETTE = [
  { fill: '#edf2ea', text: '#2f3a2e' },
  { fill: '#d6e3d1', text: '#2f3a2e' },
  { fill: '#f6f1e4', text: '#2f3a2e' },
  { fill: '#7f9e7a', text: '#ffffff' },
  { fill: '#e4ede8', text: '#2f3a2e' },
  { fill: '#64825f', text: '#ffffff' },
] as const;

export function getSliceStyle(index: number, total: number) {
  if (total <= 1) {
    return WHEEL_PALETTE[1];
  }
  const paletteLength = WHEEL_PALETTE.length;
  let colorIndex = index % paletteLength;
  // Avoid matching the first slice color on the very last slice
  if (index === total - 1 && total > 2 && colorIndex === 0) {
    colorIndex = 2;
  }
  return WHEEL_PALETTE[colorIndex];
}

function truncateLabel(label: string, maxLength: number): string {
  const chars = Array.from(label);
  if (chars.length <= maxLength) {
    return label;
  }
  return `${chars.slice(0, maxLength - 1).join('')}…`;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeSlicePath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return [
    `M ${cx} ${cy}`,
    `L ${start.x.toFixed(3)} ${start.y.toFixed(3)}`,
    `A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x.toFixed(3)} ${end.y.toFixed(3)}`,
    'Z',
  ].join(' ');
}

interface LunchWheelProps {
  items: LunchItem[];
  rotation: number;
  isSpinning: boolean;
  spinDurationMs: number;
}

export function LunchWheel({
  items,
  rotation,
  isSpinning,
  spinDurationMs,
}: LunchWheelProps) {
  const size = 320;
  const center = size / 2;
  const radius = 148;
  const count = items.length;
  const sliceAngle = count > 0 ? 360 / count : 360;

  const fontSize =
    count <= 6 ? 15 : count <= 9 ? 13 : count <= 12 ? 11.5 : count <= 18 ? 9.5 : 8.5;
  const maxChars = count <= 6 ? 6 : count <= 9 ? 5 : count <= 18 ? 4 : 3;
  const labelRadius =
    count === 1 ? 0 : count <= 6 ? 94 : count <= 12 ? 102 : count <= 18 ? 108 : 112;

  return (
    <div className="relative mx-auto flex w-full max-w-[310px] sm:max-w-[330px] items-center justify-center select-none pt-3">
      {/* Top 12 o'clock pointer */}
      <div
        className="pointer-events-none absolute top-0 left-1/2 z-10 -translate-x-1/2 drop-shadow-[0_4px_6px_rgba(66,91,63,0.28)]"
        aria-hidden="true"
      >
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <path
            d="M16 29L5.5 9.5C4.6 7.8 5.8 5.75 7.75 5.75H24.25C26.2 5.75 27.4 7.8 26.5 9.5L16 29Z"
            fill="#4d6949"
            stroke="#fffefa"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Outer soft ring */}
      <div className="relative aspect-square w-full rounded-full bg-[var(--color-cream-soft)] p-2.5 card-soft-shadow">
        <div
          className="h-full w-full rounded-full"
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: isSpinning
              ? `transform ${spinDurationMs}ms cubic-bezier(0.14, 0.85, 0.2, 1)`
              : 'none',
            willChange: 'transform',
          }}
        >
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="h-full w-full rounded-full"
            role="img"
            aria-label={
              count > 0
                ? `午餐隨機轉盤，目前共有 ${count} 項餐點：${items.map((item) => item.name).join('、')}`
                : '午餐隨機轉盤，目前沒有餐點'
            }
          >
            {count === 0 ? (
              <>
                <circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="#f4f2ea"
                  stroke="#c8d4c3"
                  strokeWidth="2"
                  strokeDasharray="7 7"
                />
                <text
                  x={center}
                  y={center - 6}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#5a6658"
                  fontSize="16"
                  fontWeight="600"
                >
                  目前沒有餐點
                </text>
                <text
                  x={center}
                  y={center + 20}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#7b8779"
                  fontSize="13"
                >
                  請先新增口袋名單
                </text>
              </>
            ) : count === 1 ? (
              <>
                <circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill={getSliceStyle(0, 1).fill}
                  stroke="#fffefa"
                  strokeWidth="3"
                />
                <text
                  x={center}
                  y={center - 44}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={getSliceStyle(0, 1).text}
                  fontSize="18"
                  fontWeight="700"
                >
                  {truncateLabel(items[0].name, 8)}
                </text>
              </>
            ) : (
              items.map((item, index) => {
                const startAngle = index * sliceAngle;
                const endAngle = startAngle + sliceAngle;
                const midAngle = startAngle + sliceAngle / 2;
                const style = getSliceStyle(index, count);
                const textPos = polarToCartesian(center, center, labelRadius, midAngle);
                // Keep radial text upright and legible on both sides of the wheel
                const rotateText =
                  midAngle > 180 && midAngle < 360 ? midAngle + 90 : midAngle - 90;

                return (
                  <g key={item.id}>
                    <path
                      d={describeSlicePath(center, center, radius, startAngle, endAngle)}
                      fill={style.fill}
                      stroke="#fffefa"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                    <text
                      x={textPos.x}
                      y={textPos.y}
                      fill={style.text}
                      fontSize={fontSize}
                      fontWeight="600"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      transform={`rotate(${rotateText} ${textPos.x} ${textPos.y})`}
                    >
                      {truncateLabel(item.name, maxChars)}
                    </text>
                  </g>
                );
              })
            )}

            {/* Center hub cap (shown when there are items) */}
            {count > 0 && (
              <g aria-hidden="true">
                <circle
                  cx={center}
                  cy={center}
                  r="24"
                  fill="#fffefa"
                  stroke="#d8e2d3"
                  strokeWidth="2"
                />
                <circle cx={center} cy={center} r="9" fill="#5c7a58" />
              </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
}
