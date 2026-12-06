import { useCallback, useEffect } from 'react';
import CommunityActivityStream from './community-activity-stream';

// Blog documents reuse the exact same popup component, not a second activity
// feed. This entry deliberately mounts no page/visitor tracker or sign-in UI.
export default function CommunityPopupEmbed() {
  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.margin = '0';
  }, []);
  const notify = useCallback((visible: boolean) => {
    if (window.parent === window) return;
    const box = document.querySelector('[data-testid="community-activity-popups"]')?.getBoundingClientRect();
    window.parent.postMessage({
      type: 'airdrop-community-popup',
      height: visible && box ? Math.min(220, Math.ceil(box.height) + 32) : 0,
    }, window.location.origin);
  }, []);
  return <CommunityActivityStream onVisibilityChange={notify} />;
}
