import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { spaI18n } from './i18n';
import './styles/tailwind.css';
import { useSuppressNativeContextMenu } from './useSuppressNativeContextMenu';
import { installNativeShellChannel } from './native-shell';

/**
The app plus the document-level behavior that has to cover every screen it can
show — the launch splash and the login page included, not only the signed-in
shell.
*/
function Root() {
  useSuppressNativeContextMenu();
  return <App />;
}

// The shell posts its message port on pageFinished; listen before the async i18n paint.
installNativeShellChannel();

// The kit initializes i18next asynchronously; paint only once the first catalogue is in.
await spaI18n.ready;

createRoot(document.querySelector('#root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
