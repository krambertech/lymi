const STARS = Array.from({ length: 12 }, (_, index) => {
  const angle = (index * Math.PI) / 6;
  return { x: 220 + 122 * Math.sin(angle), y: 150 - 122 * Math.cos(angle) };
});

const STAR = Array.from({ length: 10 }, (_, index) => {
  const angle = (index * Math.PI) / 5;
  const radius = index % 2 ? 5.7 : 15;
  return `${(radius * Math.sin(angle)).toFixed(2)},${(-radius * Math.cos(angle)).toFixed(2)}`;
}).join(" ");

export function EuropeFigure() {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto h-[300px] w-[440px] overflow-hidden rounded-xl bg-[#003399] edge"
    >
      <svg viewBox="0 0 440 300" className="absolute inset-0 size-full" aria-hidden="true">
        {STARS.map(({ x, y }) => (
          <polygon
            key={`${x}-${y}`}
            points={STAR}
            transform={`translate(${x} ${y})`}
            fill="#ffcc00"
          />
        ))}
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <img
          src="/phone/icon.png"
          alt=""
          width={116}
          height={116}
          className="relative! size-29 rounded-[26px]"
        />
      </div>
    </div>
  );
}
