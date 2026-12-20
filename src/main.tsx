import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configureAmplifyAuth } from './lib/auth';
import { RoleProvider } from './context/RoleContext';
import { ToastProvider } from './context/ToastContext';
import App from './App';
import './index.css';

configureAmplifyAuth();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => count < 1 && ![401, 403].includes((error as { status?: number }).status ?? 0),
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RoleProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </RoleProvider>
    </QueryClientProvider>
  </StrictMode>
);
