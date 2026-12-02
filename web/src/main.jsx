import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { SessionProvider } from './session.jsx';
import { ToastProvider } from './ui.jsx';
import { BrandingProvider } from './branding.jsx';
import { startTheme } from './theme.js';
// The game's fonts and season palettes (see theme.js): the dashboards wear the same look as /play/.
import '../../game/src/fonts/fonts.css';
import '../../game/src/hud/themes/haunted.css';
import '../../game/src/hud/themes/glacier.css';
import '../../game/src/hud/themes/meadow.css';
import '../../game/src/hud/themes/volcano.css';
import './styles.css';

startTheme();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <BrandingProvider>
          <SessionProvider>
            <App />
          </SessionProvider>
        </BrandingProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
