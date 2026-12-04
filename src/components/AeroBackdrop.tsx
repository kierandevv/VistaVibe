const BUBBLES = [
  { left: "5%", size: 48, duration: "19s", delay: "0s" },
  { left: "14%", size: 22, duration: "14s", delay: "3.2s" },
  { left: "26%", size: 72, duration: "24s", delay: "1.4s" },
  { left: "41%", size: 30, duration: "16s", delay: "5.1s" },
  { left: "55%", size: 58, duration: "21s", delay: "2.2s" },
  { left: "69%", size: 24, duration: "13s", delay: "6.4s" },
  { left: "81%", size: 84, duration: "26s", delay: "0.7s" },
  { left: "92%", size: 36, duration: "17s", delay: "4.0s" },
];

export function AeroBackdrop() {
  return (
    <div className="aero-backdrop" aria-hidden="true">
      <div className="aero-sun-flare" />
      <div className="aero-aurora-ribbon" />
      <div className="aero-aurora-ribbon second" />
      <div className="aero-glass-arc" />
      {BUBBLES.map((b, idx) => (
        <span
          key={idx}
          className="aero-bubble"
          style={{
            left: b.left,
            width: `${b.size}px`,
            height: `${b.size}px`,
            animationDuration: b.duration,
            animationDelay: b.delay,
          }}
        />
      ))}
    </div>
  );
}
