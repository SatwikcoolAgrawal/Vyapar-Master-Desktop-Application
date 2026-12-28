import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const ToastContext = createContext(null);
let nextId = 0;

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const show = useCallback((message, tone) => {
    const id = ++nextId;
    setToasts((current) => [...current, { id, message, tone }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), tone === 'error' ? 7000 : 3500);
  }, []);

  const api = useMemo(() => ({ success: (message) => show(message, 'success'), error: (error) => show(error.message ?? String(error), 'error') }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2" role="status" aria-live="polite">
        {toasts.map(({ id, message, tone }) => (
          <p key={id} className={`rounded-lg px-4 py-3 text-sm text-white shadow-lg ${tone === 'error' ? 'bg-rose-700' : 'bg-slate-800'}`}>
            {message}
          </p>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
