import { MemoryRouter } from 'react-router-dom';
import Router from './routes';
import { ToastProvider } from './components/Toast';

export default function App() {
  return (
    <ToastProvider>
      <MemoryRouter>
        <Router />
      </MemoryRouter>
    </ToastProvider>
  );
}
