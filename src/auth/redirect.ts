// Entry for auth-redirect.html: hand the sign-in response to the window that opened this popup.
import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge';

broadcastResponseToMainFrame().catch((e: unknown) => {
  document.body.textContent = `Sign-in could not complete: ${e instanceof Error ? e.message : String(e)}`;
});
