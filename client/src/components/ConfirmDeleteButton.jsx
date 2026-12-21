import { useState } from 'react';
import { Trash2 } from 'lucide-react';

/**
 * Two-tap delete confirmation button to prevent accidental deletions.
 */
export function ConfirmDeleteButton({ onConfirm, label = '', title = 'Delete' }) {
  const [confirming, setConfirming] = useState(false);

  if (confirming) {
    return (
      <span className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setConfirming(false);
            onConfirm();
          }}
          className="rounded bg-rose-600 px-2 py-1 text-xs font-semibold text-white hover:bg-rose-700"
        >
          Yes
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          No
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setConfirming(true)}
      title={title}
      className={
        label
          ? 'inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50'
          : 'rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600'
      }
    >
      <Trash2 className="h-4 w-4" />
      {label && <span>{label}</span>}
    </button>
  );
}
