import { useEffect, useState } from 'react';

/**
Whether the page is in the foreground, for the bridge socket's lifecycle.
The Android shell sends its own pause/resume visibility over the native
channel; this is the browser fallback outside the shell.
*/
export function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const onChange = (): void => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
}
