import React from 'react';
import { CitizenRole, Kingdom } from '../engine/types';

export const ImperialSealSvg: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
    <circle cx="32" cy="32" r="29" fill="#141820" stroke="#C6A45A" strokeWidth="2.5" />
    <circle cx="32" cy="32" r="23" fill="none" stroke="#8294A7" strokeWidth="1" strokeDasharray="3 3" />
    <polygon points="32,10 38,26 54,32 38,38 32,54 26,38 10,32 26,26" fill="#3F2E00" stroke="#C6A45A" strokeWidth="1.5" />
    <circle cx="32" cy="32" r="6" fill="#C6A45A" />
  </svg>
);

export const KingdomCrestSvg: React.FC<{
  emblem: Kingdom['emblem'];
  color: string;
  secondaryColor: string;
  className?: string;
}> = ({ emblem, color, secondaryColor, className = 'w-11 h-11' }) => {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path
        d="M8,6 L40,6 L40,26 C40,36 24,43 24,43 C24,43 8,36 8,26 Z"
        fill={secondaryColor}
        stroke={color}
        strokeWidth="2.5"
      />
      <path d="M12,10 L36,10 L36,25 C36,33 24,39 24,39 C24,39 12,33 12,25 Z" fill="none" stroke={color} strokeOpacity="0.35" strokeWidth="1" />
      {emblem === 'crown' && (
        <path d="M15,28 L17,17 L21,22 L24,15 L27,22 L31,17 L33,28 Z" fill={color} />
      )}
      {emblem === 'tower' && (
        <path d="M18,30 L18,17 L20,17 L20,20 L23,20 L23,17 L25,17 L25,20 L28,20 L28,17 L30,17 L30,30 Z" fill={color} />
      )}
      {emblem === 'eagle' && (
        <path d="M24,14 L27,19 L34,18 L29,24 L31,30 L24,27 L17,30 L19,24 L14,18 L21,19 Z" fill={color} />
      )}
      {emblem === 'tree' && (
        <g fill={color}>
          <circle cx="24" cy="19" r="6" />
          <circle cx="19" cy="22" r="4.5" />
          <circle cx="29" cy="22" r="4.5" />
          <rect x="22.5" y="24" width="3" height="8" />
        </g>
      )}
      {emblem === 'star' && (
        <polygon points="24,13 27,20 35,20 28.5,25 31,32 24,28 17,32 19.5,25 13,20 21,20" fill={color} />
      )}
      {emblem === 'crescent' && (
        <path d="M27,14 A9,9 0 1,0 27,32 A7,7 0 1,1 27,14 Z" fill={color} />
      )}
      {emblem === 'lion' && (
        <path d="M18,28 C16,22 19,16 24,16 C29,16 32,21 30,27 L27,31 L21,31 Z" fill={color} />
      )}
      {emblem === 'anchor' && (
        <path d="M24,14 L24,31 M19,19 L29,19 M16,26 C17,31 31,31 32,26" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
      )}
    </svg>
  );
};

export const CitizenPortraitSvg: React.FC<{
  role: CitizenRole;
  accentColor?: string;
  className?: string;
}> = ({ role, accentColor = '#C6A45A', className = 'w-20 h-20' }) => (
  <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
    <circle cx="40" cy="40" r="38" fill="#141820" stroke={accentColor} strokeWidth="2.5" />
    <circle cx="40" cy="40" r="33" fill="none" stroke="#2C323E" strokeWidth="1" />
    <circle cx="40" cy="30" r="11" fill="#2D3342" stroke={accentColor} strokeWidth="1.5" />
    <path d="M20,66 C22,50 30,45 40,45 C50,45 58,50 60,66" fill="#232936" stroke={accentColor} strokeWidth="1.5" />
    {role === 'General' && <path d="M31,20 L40,13 L49,20" fill="none" stroke={accentColor} strokeWidth="2" />}
    {role === 'Scientist' && <circle cx="40" cy="18" r="3" fill={accentColor} />}
    {role === 'Religious Leader' && <path d="M40,12 L40,21 M36,16 L44,16" stroke={accentColor} strokeWidth="2" />}
  </svg>
);
