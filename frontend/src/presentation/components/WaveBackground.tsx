/**
 * Animated background wave (presentation only).
 *
 * Pure SVG + CSS: three independent path layers translated horizontally
 * with transform: translateX() over ~36s cycles. No JavaScript animation,
 * no filters.
 *
 * The SVG is 200% wide (viewBox 2880 = two 1440-unit periods). Each layer
 * is a single path covering both periods, with matching start/end y at the
 * period boundary, so the translateX(-50%) keyframe loops seamlessly.
 *
 * Accessibility & layering:
 * - pointer-events: none (cannot block clicks or scrolling)
 * - z-index 0, content sits above it (see layout.css .content)
 * - prefers-reduced-motion disables the animation (layout.css)
 * - aria-hidden: purely decorative
 * - colors #BFE3C8 / #9ED3AA / #7FC18F at ~60% opacity fading into #E3EAE5
 */
export function WaveBackground() {
  return (
    <div className="wave" aria-hidden="true">
      <svg
        viewBox="0 0 2880 150"
        preserveAspectRatio="none"
        role="presentation"
        focusable="false"
      >
        {/* back layer — lightest tone */}
        <path
          className="wave__layer wave__layer--1"
          fill="#BFE3C8"
          opacity="0.6"
          d="M0,90 C180,62 360,50 540,64 C720,78 900,102 1080,100
             C1260,98 1350,86 1440,90 C1620,62 1800,50 1980,64
             C2160,78 2340,102 2520,100 C2700,98 2790,86 2880,90
             L2880,150 L0,150 Z"
        />
        {/* middle layer */}
        <path
          className="wave__layer wave__layer--2"
          fill="#9ED3AA"
          opacity="0.6"
          d="M0,112 C240,88 480,80 720,96 C960,112 1200,124 1440,112
             C1680,88 1920,80 2160,96 C2400,112 2640,124 2880,112
             L2880,150 L0,150 Z"
        />
        {/* front layer — deepest tone */}
        <path
          className="wave__layer wave__layer--3"
          fill="#7FC18F"
          opacity="0.6"
          d="M0,130 C240,112 480,104 720,116 C960,128 1200,130 1440,130
             C1680,112 1920,104 2160,116 C2400,128 2640,130 2880,130
             L2880,150 L0,150 Z"
        />
      </svg>
    </div>
  );
}
