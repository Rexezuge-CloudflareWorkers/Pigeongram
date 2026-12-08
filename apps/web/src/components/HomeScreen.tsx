import type { ReactNode } from 'react';
import type { AccessStatus } from '../hooks';
import type { EngineStateDto } from '../types';
import { LandingPage } from './LandingPage';
import { LaunchScreen } from './LaunchScreen';
import { LoginScreen } from './LoginScreen';
import { OfflineScreen } from './OfflineScreen';

/**
The four faces of the home page: the public intro until Cloudflare Access
admits the browser, the offline screen when there is no network to ask, the
Telegram QR login once Access is through but Telegram is not linked, and the
chat list once both are.

The picker lives here rather than in `App.tsx`, which is already at the
god-file limit: these are the app's first screen, and the order they are
picked in is what makes the flow readable. Each face is keyed so a swap
replays one plain crossfade instead of cutting between screens.
*/
interface HomeScreenProps {
  access: AccessStatus;
  state: EngineStateDto | null;
  error: string | null;
  onRetryAccess: () => void;
  onPhone: (phone: string) => Promise<void>;
  onCode: (code: string) => Promise<void>;
  onPassword: (password: string) => Promise<void>;
  onRetry: () => void;
}

export function HomeScreen({ access, state, error, onRetryAccess, onPhone, onCode, onPassword, onRetry }: HomeScreenProps) {
  let face: AccessStatus;
  let content: ReactNode;
  switch (access) {
    case 'checking': {
      face = access;
      content = <LaunchScreen error={error} onRetry={onRetryAccess} />;

      break;
    }
    case 'offline': {
      face = access;
      content = <OfflineScreen onRetry={onRetryAccess} />;

      break;
    }
    case 'anonymous': {
      face = access;
      content = <LandingPage />;

      break;
    }
    default: {
      face = access;
      content = <LoginScreen state={state} error={error} onPhone={onPhone} onCode={onCode} onPassword={onPassword} onRetry={onRetry} />;
    }
  }

  return (
    <div key={face} className="anim-fade h-full">
      {content}
    </div>
  );
}
