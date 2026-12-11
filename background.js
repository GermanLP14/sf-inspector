// Service worker: atajos de teclado para abrir el explorador sobre la org de la pestaña actual,
// en una pestaña nueva (Alt+Shift+O) o en el panel lateral (Alt+Shift+L), y la pestañita
// flotante de las páginas de Salesforce.
import { getSessionForHost, isSalesforceHost } from "./lib/session.js";
import { openSidePanel, sidePanelSupported } from "./lib/side-panel.js";

chrome.commands.onCommand.addListener(async (command, commandTab) => {
  if (command === "open-side-panel") {
    // Sin await antes de abrir: Chrome solo deja abrir el panel en respuesta directa al atajo.
    if (!sidePanelSupported() || commandTab?.windowId == null) return;
    let host = null;
    try {
      const { hostname } = new URL(commandTab.url || "");
      if (isSalesforceHost(hostname)) host = hostname; // el panel resuelve la sesión de esa org
    } catch {
      host = null;
    }
    openSidePanel({ windowId: commandTab.windowId }, { host }).catch(() => {});
    return;
  }
  if (command !== "open-explorer") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = null;
  try {
    const { hostname } = new URL(tab?.url || "");
    if (isSalesforceHost(hostname)) host = (await getSessionForHost(hostname))?.host || null;
  } catch {
    host = null;
  }
  chrome.tabs.create({
    url: chrome.runtime.getURL(`app/app.html${host ? `?host=${encodeURIComponent(host)}` : ""}`),
    index: tab ? tab.index + 1 : undefined,
  });
});

// Pestañita flotante de las páginas de Salesforce (content/side-tab.js): abre el panel lateral.
// Se abre sin await, todavía dentro del clic que originó el mensaje; si Chrome no lo permite,
// se abre OrgGadget en una pestaña nueva como alternativa.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "orggadget:open-side-panel" || !sender.tab) return;
  let host = null;
  try {
    const { hostname } = new URL(sender.tab.url || sender.url || "");
    if (isSalesforceHost(hostname)) host = hostname;
  } catch {
    host = null;
  }
  const fallback = async () => {
    const session = host ? await getSessionForHost(host) : null;
    chrome.tabs.create({
      url: chrome.runtime.getURL(`app/app.html${session ? `?host=${encodeURIComponent(session.host)}` : ""}`),
      index: sender.tab.index + 1,
      windowId: sender.tab.windowId,
    });
  };
  if (!sidePanelSupported()) return void fallback();
  openSidePanel({ windowId: sender.tab.windowId }, { host }).catch(fallback);
});

// Limpieza: borra lo que guardaba el login con credenciales (función retirada), incluidas las
// contraseñas cifradas y su clave, para que no quede nada de eso en el navegador.
chrome.storage.local.remove(["vault", "pendingLogin", "swReloadAt"]).catch(() => {});
try {
  indexedDB.deleteDatabase("orglens-vault");
} catch {
  /* sin IndexedDB: no hay nada que borrar */
}
chrome.action.setBadgeText({ text: "" }).catch(() => {});
