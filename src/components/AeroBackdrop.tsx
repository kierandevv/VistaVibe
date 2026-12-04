const BUBBLES = [
  { left: "5%", size: 52, duration: "20s", delay: "0s" },
  { left: "15%", size: 24, duration: "15s", delay: "3.2s" },
  { left: "27%", size: 74, duration: "25s", delay: "1.4s" },
  { left: "42%", size: 32, duration: "17s", delay: "5.1s" },
  { left: "56%", size: 60, duration: "22s", delay: "2.2s" },
  { left: "70%", size: 26, duration: "14s", delay: "6.4s" },
  { left: "82%", size: 82, duration: "26s", delay: "0.7s" },
  { left: "93%", size: 38, duration: "18s", delay: "4.0s" },
];

export function AeroBackdrop() {
  return (
    <div className="aero-backdrop" aria-hidden="true">
      <div className="aero-sun-flare" />
      <div className="aero-aurora-ribbon" />
      <div className="aero-aurora-ribbon second" />
      <div className="aero-glass-arc" />

      {/* Sunlit Frutiger Aero Landscape Horizon (prominent in Aero Sky theme) */}
      <div className="aero-sky-landscape">
        <div className="aero-cloud c1" />
        <div className="aero-cloud c2" />
        <div className="aero-cloud c3" />
        <div className="aero-water-horizon" />
        <div className="aero-meadow-hill left" />
        <div className="aero-meadow-hill right" />
      </div>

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
