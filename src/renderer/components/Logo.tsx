import React from 'react';
// CODERA mark: a bracket-shaped "C" with a cyan forward slash — "C" + "</".
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="240 228 552 568" role="img" aria-label="CODERA">
      <defs>
        <linearGradient id="lm-c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3B82F6" /><stop offset="1" stopColor="#1D4ED8" /></linearGradient>
        <linearGradient id="lm-s" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#06B6D4" /><stop offset="1" stopColor="#67E8F9" /></linearGradient>
      </defs>
      <path d="M720 300 H456 L312 444 V580 L456 724 H720" fill="none" stroke="url(#lm-c)" strokeWidth="118" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M588 618 L700 406" fill="none" stroke="url(#lm-s)" strokeWidth="84" strokeLinecap="round" />
    </svg>
  );
}
export function Wordmark() {
  return <span className="word">COD<span>ERA</span></span>;
}
