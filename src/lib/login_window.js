// src/lib/login_window.js - The nexStudio sign-in window, always small and centred on the browser.
//
// chrome.identity.launchWebAuthFlow lets the browser pick the window size (it may open maximized). Here the extension
// opens its own popup window (480 x 720) with the same sign-in page and watches its tab: when the page sends the
// person back to the extension's redirect address (https://<id>.chromiumapp.org/, a name that does not exist on the
// internet, so the one-time code never leaves the browser), the window is closed and that address is returned, just
// like launchWebAuthFlow does. The state and the PKCE verifier are still checked by StudioLogin.
export const WIDTH = 480;
export const HEIGHT = 720;

/** Placement of a WIDTH x HEIGHT window centred on `around` (a chrome.windows.Window), or {} when unknown. */
export function centred(around, width = WIDTH, height = HEIGHT) {
  if (!around || typeof around.width !== "number" || typeof around.height !== "number") return {};
  return {
    left: Math.max(0, Math.round((around.left || 0) + (around.width - width) / 2)),
    top: Math.max(0, Math.round((around.top || 0) + (around.height - height) / 3)),
  };
}

/** Open `url` in a small popup window; resolves with the redirect address, rejects if the person closes the window. */
export async function openLoginWindow(api, url, redirectUri) {
  const around = await api.windows.getCurrent().catch(() => null);
  const win = await api.windows.create({ url, type: "popup", width: WIDTH, height: HEIGHT, focused: true,
    ...centred(around) });
  const tabId = win.tabs && win.tabs[0] ? win.tabs[0].id : null;
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (settle, value) => {
      if (done) return;
      done = true;
      api.tabs.onUpdated.removeListener(onUpdated);
      api.windows.onRemoved.removeListener(onRemoved);
      settle(value);
    };
    const onUpdated = (id, change, tab) => {
      const address = change.url || (tab && tab.pendingUrl) || "";
      if (id !== tabId || !address.startsWith(redirectUri)) return;
      finish(resolve, address);
      api.windows.remove(win.id).catch(() => {});
    };
    const onRemoved = (id) => {
      if (id === win.id) finish(reject, new Error("a janela de entrada foi fechada antes do fim"));
    };
    api.tabs.onUpdated.addListener(onUpdated);
    api.windows.onRemoved.addListener(onRemoved);
  });
}

/** The `identity` StudioLogin uses: the extension's redirect address and the small sign-in window. */
export function popupIdentity(api = globalThis.chrome) {
  return {
    getRedirectURL: () => api.identity.getRedirectURL(),
    launchWebAuthFlow: ({ url }) => openLoginWindow(api, url, api.identity.getRedirectURL()),
  };
}
