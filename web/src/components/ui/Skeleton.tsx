export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton rounded-none ${className}`} aria-hidden="true" />;
}
