import React from "react";

const cx = (...parts) => parts.filter(Boolean).join(" ");

/**
 * Accessible wrapper for any skeleton loading region.
 */
export function SkeletonRegion({ label = "Loading content...", className = "", children }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/**
 * Base shimmer skeleton block supporting light/dark surfaces and reduced-motion.
 */
export function Skeleton({
  className = "",
  rounded = "rounded-lg",
  theme = "light",
  style,
}) {
  return (
    <div
      aria-hidden="true"
      style={style}
      className={cx(
        "hrms-skeleton select-none",
        theme === "dark" && "hrms-skeleton-dark",
        rounded,
        className
      )}
    />
  );
}

export function SkeletonButton({ size = "md", width = "w-28", theme = "light", className = "" }) {
  const heights = {
    sm: "h-8",
    md: "h-10",
    lg: "h-11",
  };
  return (
    <Skeleton
      theme={theme}
      rounded="rounded-xl"
      className={cx(heights[size] || heights.md, width, className)}
    />
  );
}

