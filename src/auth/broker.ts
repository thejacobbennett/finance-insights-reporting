// Entry for auth-broker.html: sign in top-level, hand the token to the embedded app, close.
import { BROKER_MESSAGE, explainSignIn, getMsal, popupToken, silentToken, type FabricToken } from '@/services/insights/msal';

const status = document.getElementById('status')!;
const button = document.getElementById('continue') as HTMLButtonElement;
const loginHint = new URLSearchParams(location.search).get('hint') ?? undefined;

function send(body: { token: FabricToken }) {
  // Same origin only: the token never leaves this app.
  window.opener?.postMessage({ type: BROKER_MESSAGE, ...body }, location.origin);
}

async function start() {
  if (!window.opener) {
    status.textContent = 'Open Insights from the Summit Ridge Financial Insights app.';
    return;
  }
  try {
    await getMsal();
    const token = await silentToken(loginHint);
    if (token) {
      send({ token });
      window.close();
      return;
    }
  } catch {
    /* fall through to interactive sign-in */
  }
  // The sign-in popup must come from a click in this window.
  status.textContent = 'Insights asks Fabric Copilot as you. Continue to sign in with your Summit Ridge account.';
  button.hidden = false;
}

button.addEventListener('click', async () => {
  button.disabled = true;
  status.textContent = 'Waiting for the Microsoft sign-in window…';
  try {
    send({ token: await popupToken(loginHint) });
    window.close();
  } catch (e) {
    // Stay open so the user can retry; closing this window ends the app's request.
    status.textContent = explainSignIn(e, 'sign-in window').message;
    button.disabled = false;
  }
});

void start();
