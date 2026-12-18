import React from "react";

interface RunDockLogoProps {
  className?: string;
}

export const RunDockLogo: React.FC<RunDockLogoProps> = ({ className = "h-5 w-5" }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="rd-bg" x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#1E2E4A" />
        <stop offset="100%" stopColor="#090E1A" />
      </linearGradient>
      <linearGradient id="rd-play" x1="23" y1="12" x2="45" y2="38" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#BAE6FD" />
        <stop offset="50%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#0284C7" />
      </linearGradient>
    </defs>
    <rect
      x="2"
      y="2"
      width="60"
      height="60"
      rx="14"
      fill="url(#rd-bg)"
      stroke="rgba(226, 232, 240, 0.22)"
      strokeWidth="1.5"
    />
    <path
      d="M23.5 16.5C23.5 14.4 25.8 13.1 27.6 14.2L44.2 24.1C46 25.2 46 27.8 44.2 28.9L27.6 38.8C25.8 39.9 23.5 38.6 23.5 36.5V16.5Z"
      fill="url(#rd-play)"
    />
    <rect
      x="13"
      y="45"
      width="38"
      height="9"
      rx="4.5"
      fill="rgba(30, 44, 68, 0.92)"
      stroke="rgba(203, 213, 225, 0.24)"
      strokeWidth="1"
    />
    <rect x="18.5" y="48.1" width="6.5" height="2.8" rx="1.4" fill="#34D399" />
    <rect x="28.75" y="48.1" width="6.5" height="2.8" rx="1.4" fill="#38BDF8" />
    <rect x="39" y="48.1" width="6.5" height="2.8" rx="1.4" fill="#818CF8" />
  </svg>
);
