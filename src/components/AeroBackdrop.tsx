const BUBBLES = [
  { left: "6%", size: 42, duration: "17s", delay: "0s" },
  { left: "16%", size: 22, duration: "13s", delay: "3s" },
  { left: "28%", size: 64, duration: "22s", delay: "1.5s" },
  { left: "44%", size: 28, duration: "15s", delay: "5s" },
  { left: "58%", size: 52, duration: "19s", delay: "2s" },
  { left: "71%", size: 20, duration: "12s", delay: "6.5s" },
  { left: "82%", size: 74, duration: "24s", delay: "0.8s" },
  { left: "92%", size: 34, duration: "16s", delay: "4.2s" },
];

export function AeroBackdrop() {
  return (
    <div className="aero-backdrop" aria-hidden="true">
      <div className="aero-aurora-ribbon" />
      <div className="aero-aurora-ribbon second" />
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
