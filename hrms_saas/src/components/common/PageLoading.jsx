import { createContext, useContext, useState } from "react";

const LoadingContext = createContext(false);

// Keep the page's real markup and mask only values which have never loaded.
export function PageLoading({ loading = false, refreshing = false, children }) {
  const [settled, setSettled] = useState(!loading);
  if (!loading && !settled) setSettled(true);
  return (
    <LoadingContext.Provider value={loading && !settled}>
      {loading && <span role="status" className="sr-only">Loading page data…</span>}
      {refreshing && <span role="status" className="fixed right-4 top-[calc(var(--hrms-navbar-height)+0.25rem)] z-30 rounded-full border border-slate-200 bg-white/95 px-3 py-1 text-xs text-slate-500 shadow-sm">Updating…</span>}
      {children}
    </LoadingContext.Provider>
  );
}

export function LoadingValue({ children }) {
  const loading = useContext(LoadingContext);
  return loading ? (
    <span aria-label="Loading" className="hrms-skeleton inline-block align-baseline rounded min-w-10 h-[0.8em]" />
  ) : children;
}

export function LoadingRows({ loading, columns, rows = 5, cellClassName = "px-6 py-4", children }) {
  if (!loading) return children;
  return Array.from({ length: rows }, (_, row) => (
    <tr key={row} aria-hidden="true" className="border-t border-slate-100">
      {Array.from({ length: columns }, (_, column) => (
        <td key={column} className={cellClassName}>
          <span className="hrms-skeleton block h-6 w-full min-w-8 rounded" />
        </td>
      ))}
    </tr>
  ));
}
