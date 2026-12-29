import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { ConfirmModal } from './ui';

export default function UnsavedGuard({ when }) {
  // The app itself redirects with "replace" after a save or a delete, and nothing is lost then.
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    const staysHere = currentLocation.pathname === nextLocation.pathname && !currentLocation.state?.draft;
    return when && historyAction !== 'REPLACE' && !staysHere;
  });

  // Closing or reloading the window. Electron asks the question for these, in main.js.
  useEffect(() => {
    if (!when) return undefined;
    const keepPage = (event) => event.preventDefault();
    window.addEventListener('beforeunload', keepPage);
    return () => window.removeEventListener('beforeunload', keepPage);
  }, [when]);

  if (blocker.state !== 'blocked') return null;
  return (
    <ConfirmModal
      title="Leave without saving?"
      message="What you typed on this page is not saved yet and will be lost."
      confirmLabel="Leave"
      onConfirm={() => blocker.proceed()}
      onClose={() => blocker.reset()}
    />
  );
}
