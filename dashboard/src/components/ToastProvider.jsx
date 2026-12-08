'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const ToastContext = createContext(null);

let counter = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const toast = useCallback((message, type = 'success', duration = 4200) => {
    const id = `toast_${++counter}`;
    setToasts((current) => [...current, { id, message, type }]);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => dismiss(id), duration);
    }
    return id;
  }, [dismiss]);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-full max-w-sm flex-col gap-2">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 text-sm shadow-pop animate-slide-in ${
              item.type === 'error'
                ? 'border-rose-200 bg-white text-rose-700'
                : item.type === 'info'
                  ? 'border-brand-200 bg-white text-ink-700'
                  : 'border-emerald-200 bg-white text-emerald-700'
            }`}
            role="status"
          >
            <span className="mt-0.5 text-base leading-none">
              {item.type === 'error' ? '⚠️' : item.type === 'info' ? 'ℹ️' : '✅'}
            </span>
            <p className="flex-1 leading-snug">{item.message}</p>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="rounded-md px-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    return { toast: () => {}, dismiss: () => {} };
  }
  return context;
}
