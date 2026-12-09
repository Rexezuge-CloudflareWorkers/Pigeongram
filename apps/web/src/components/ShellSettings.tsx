import type { SettingsSection } from '../routes';
import type { MeDto } from '../types';
import type { Contrast, Seed } from './useDynamicColor';
import { Presence } from './Presence';
import { SettingsScreen } from './SettingsScreen';

/**
The settings overlay behind its presence gate, kept beside the shell rather
than inside it so the shell stays under the god-file cap. Settings layers
over the shell: the chat list and the thread behind it stay mounted (and
loaded) while it is up. The shell owns the route and the identity, this
component owns only the mount-and-exit shape around the screen.
*/
interface ShellSettingsProps {
  open: boolean;
  section: SettingsSection | null;
  me: MeDto | null;
  onMeChange: (me: MeDto) => void;
  theme: 'dark' | 'light';
  onSetTheme: (theme: 'dark' | 'light') => void;
  seed: Seed;
  onSetSeed: (seed: Seed) => void;
  contrast: Contrast;
  onSetContrast: (contrast: Contrast) => void;
  onOpenSection: (section: SettingsSection, options?: { replace?: boolean }) => void;
  onClose: () => void;
  onError: (message: string) => void;
  onNotice: (text: string) => void;
}

export function ShellSettings({
  open,
  section,
  me,
  onMeChange,
  theme,
  onSetTheme,
  seed,
  onSetSeed,
  contrast,
  onSetContrast,
  onOpenSection,
  onClose,
  onError,
  onNotice,
}: ShellSettingsProps) {
  return (
    <Presence visible={open}>
      {open ? (
        <SettingsScreen
          section={section}
          me={me}
          onMeChange={onMeChange}
          theme={theme}
          onSetTheme={onSetTheme}
          seed={seed}
          onSetSeed={onSetSeed}
          contrast={contrast}
          onSetContrast={onSetContrast}
          onOpenSection={onOpenSection}
          onClose={onClose}
          onError={onError}
          onNotice={onNotice}
        />
      ) : null}
    </Presence>
  );
}
