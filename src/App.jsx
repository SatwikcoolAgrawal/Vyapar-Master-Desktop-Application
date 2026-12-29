import { useEffect } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { routes } from './routes';
import { ToastProvider } from './components/Toast';
import { applyTextSize } from './lib/textSize';

const router = createMemoryRouter(routes);

export default function App() {
  useEffect(() => {
    // Without the settings the app still opens, in the normal size.
    window.UserAPI.settings.get().then(({ textSize }) => applyTextSize(textSize), () => {});
  }, []);

  return (
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>
  );
}
