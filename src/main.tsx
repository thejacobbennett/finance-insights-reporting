import { createRoot } from 'react-dom/client';

import App from '@/App';
import { AuthProvider } from '@/hooks/AuthContext';
import { profile } from '@/profile';
import { applyTheme } from '@/hooks/useTheme';
import { bootstrapAuth } from '@/services/bootstrap';

import './main.css';

document.title = profile.appName;

// The saved look before the first paint (no flash of the other theme).
applyTheme();

const authService = await bootstrapAuth();

createRoot(document.getElementById('root')!).render(
  <AuthProvider authService={authService}>
    <App />
  </AuthProvider>
);
