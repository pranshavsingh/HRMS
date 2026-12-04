export default function PageError({ message, onRetry }) {
  if (!message) return null;
  return (
    <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
      <span>{message}</span>
      <button type="button" onClick={onRetry} className="rounded-xl border border-rose-200 bg-white px-4 py-2 font-semibold hover:bg-rose-100">Retry</button>
    </div>
  );
}
