// src/components/Skeleton.tsx
// ─────────────────────────────────────────────────────────────────────────────
// Reusable skeleton loading components with shimmer animation.
// Use these to show placeholder content while data is loading.
//
// Usage:
//   <SkeletonCard />
//   <SkeletonCardHorizontal />
//   <SkeletonText lines={3} />
//   <SkeletonCircle size={40} />
//   <SkeletonTextGroup />
// ─────────────────────────────────────────────────────────────────────────────

import React from 'react';
import './Skeleton.css';

/** Simple rectangle skeleton with shimmer */
export const SkeletonBlock: React.FC<{
  width?: string | number;
  height?: string | number;
  borderRadius?: string;
  className?: string;
}> = ({ width = '100%', height = 20, borderRadius = '8px', className = '' }) => (
  <div
    className={`skeleton-block ${className}`}
    style={{ width, height, borderRadius }}
  />
);

/** Circle skeleton (for avatars, icons) */
export const SkeletonCircle: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 40, className = '' }) => (
  <div
    className={`skeleton-circle ${className}`}
    style={{ width: size, height: size }}
  />
);

/** Text line skeleton */
export const SkeletonText: React.FC<{
  width?: string | number;
  height?: number;
  className?: string;
}> = ({ width = '100%', height = 14, className = '' }) => (
  <div
    className={`skeleton-text ${className}`}
    style={{ width, height }}
  />
);

/** Multiple text lines */
export const SkeletonTextGroup: React.FC<{
  lines?: number;
  className?: string;
}> = ({ lines = 3, className = '' }) => (
  <div className={`skeleton-text-group ${className}`}>
    {Array.from({ length: lines }).map((_, i) => (
      <SkeletonText
        key={i}
        width={i === lines - 1 ? '60%' : '100%'}
      />
    ))}
  </div>
);

/** Destination card skeleton (vertical — like recommended/popular cards) */
export const SkeletonCard: React.FC<{
  height?: number;
  className?: string;
}> = ({ height = 265, className = '' }) => (
  <div className={`skeleton-card ${className}`} style={{ height }}>
    <SkeletonBlock height="55%" borderRadius="0" className="skeleton-card-image" />
    <div className="skeleton-card-body">
      <SkeletonText width="40%" height={10} />
      <SkeletonText width="80%" height={14} />
      <SkeletonText width="60%" height={10} />
      <div className="skeleton-card-meta">
        <SkeletonBlock width={50} height={14} borderRadius="4px" />
        <SkeletonBlock width={40} height={14} borderRadius="4px" />
      </div>
    </div>
  </div>
);

/** Horizontal destination card skeleton (for horizontal scroll) */
export const SkeletonCardHorizontal: React.FC<{
  className?: string;
}> = ({ className = '' }) => (
  <div className={`skeleton-card-horizontal ${className}`}>
    <SkeletonBlock height="152px" borderRadius="16px 16px 0 0" className="skeleton-card-image" />
    <div className="skeleton-card-body">
      <SkeletonText width="50%" height={10} />
      <SkeletonText width="70%" height={14} />
      <SkeletonText width="45%" height={10} />
      <div className="skeleton-card-meta">
        <SkeletonBlock width={50} height={14} borderRadius="4px" />
        <SkeletonBlock width={40} height={14} borderRadius="4px" />
      </div>
    </div>
  </div>
);

/** Home page skeleton — shows skeleton for both recommended and popular */
export const SkeletonHome: React.FC = () => (
  <div className="skeleton-home">
    {/* Recommended section skeleton */}
    <div className="skeleton-section">
      <div className="skeleton-section-header">
        <SkeletonBlock width="60%" height={18} borderRadius="4px" />
        <SkeletonBlock width="20%" height={14} borderRadius="4px" />
      </div>
      <div className="skeleton-horizontal-scroll">
        {Array.from({ length: 3 }).map((_, i) => (
          <SkeletonCardHorizontal key={i} />
        ))}
      </div>
    </div>

    {/* Popular section skeleton */}
    <div className="skeleton-section">
      <div className="skeleton-section-header">
        <SkeletonBlock width="55%" height={18} borderRadius="4px" />
        <SkeletonBlock width="20%" height={14} borderRadius="4px" />
      </div>
      <div className="skeleton-popular-grid">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonCard key={i} height={220} />
        ))}
      </div>
    </div>
  </div>
);

export default SkeletonCard;
