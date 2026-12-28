import { Component, Suspense, useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import Titlebar from '../components/Titlebar';
import { ErrorState, Loading } from '../components/ui';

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

  useLayoutEffect(() => {
    main.current.scrollTop = 0;
  }, [pathname]);

  return (
    <div className="flex h-screen flex-col">
      <Titlebar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main ref={main} className="min-w-0 flex-1 overflow-y-auto p-6">
          <ErrorBoundary key={pathname}>
            <Suspense fallback={<Loading />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
