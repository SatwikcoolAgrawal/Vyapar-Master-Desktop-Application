import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { routes } from './routes';
import { ToastProvider } from './components/Toast';

const router = createMemoryRouter(routes);

export default function App() {
  return (
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>
  );
}
