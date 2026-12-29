import { useRef, useState } from 'react';

export function useAction(action, onError) {
  const [state, setState] = useState({ busy: false, error: null });
  // State updates land after a second click, so the lock has to be a ref.
  const running = useRef(false);

  const run = async (...args) => {
    if (running.current) return;
    running.current = true;
    setState({ busy: true, error: null });
    try {
      await action(...args);
      setState({ busy: false, error: null });
    } catch (error) {
      setState({ busy: false, error });
      onError?.(error);
    } finally {
      running.current = false;
    }
  };

  const reset = () => setState({ busy: false, error: null });

  return { ...state, run, reset };
}
