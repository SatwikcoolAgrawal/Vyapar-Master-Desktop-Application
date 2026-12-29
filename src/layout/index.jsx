import { Component, Suspense, useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import Titlebar from '../components/Titlebar';
import UpdateNotice from '../components/UpdateNotice';
import { ErrorState, Loading } from '../components/ui';
import { useShortcut } from '../components/useShortcut';

class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <ErrorState error={this.state.error} onRetry={() => this.setState({ error: null })} />;
  }
}

export default function Layout() {
  const { pathname } = useLocation();
  const main = useRef(null);
  const navigate = useNavigate();

  useShortcut('n', () => navigate('/form'));

  useLayoutEffect(() => {
    main.current.scrollTop = 0;
  }, [pathname]);

  return (
    <div className="flex h-screen flex-col bg-cover">
      <Titlebar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="mb-2 mr-2 flex min-w-0 flex-1 flex-col gap-2">
          <UpdateNotice />
          <main ref={main} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scroll-pb-40 rounded bg-paper p-[var(--gutter)]">
            <ErrorBoundary key={pathname}>
              <Suspense fallback={<Loading />}>
                {/* Centred, so a very wide screen has the same space on both sides. The chat needs the full height. */}
                <div className="mx-auto max-w-[84rem] has-[>.h-full]:h-full">
                  <Outlet />
                </div>
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      </div>
    </div>
  );
}
