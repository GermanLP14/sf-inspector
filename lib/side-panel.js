// Panel lateral del navegador: OrgGadget abierto al costado de la página de Salesforce.
//
// chrome.sidePanel.open() solo funciona como respuesta directa a un click o a un atajo de
// teclado: si se llama después de un await, Chrome lo rechaza. Por eso openSidePanel es
// síncrona y quien la llama debe tener a mano el id de la ventana o de la pestaña.
//
// Qué org y qué vista mostrar viaja por chrome.storage ("pedido"): el panel lo lee al abrir
// y, si ya estaba abierto, lo recibe con storage.onChanged.

export const SIDE_INTENT_KEY = "sidePanelIntent";
export const SIDE_PANEL_PORT = "orggadget-side-panel"; // el panel abierto se conecta con este nombre
const INTENT_TTL_MS = 15 * 1000; // un pedido más viejo que esto se ignora

export const sidePanelSupported = () => typeof chrome !== "undefined" && typeof chrome.sidePanel?.open === "function";

/**
 * Abre el panel lateral y le pide mostrar una org.
 * where: { windowId } o { tabId } (con tabId se abre el panel global en esa pestaña).
 * intent: { host, open, hash }: host puede ser cualquier dominio de Salesforce de la org;
 * open = soql | ide | schema | analytics; hash = "#m=Flow" / "#d=Account".
 */
export function openSidePanel(where, { host = null, open = null, hash = "" } = {}) {
  const intent = { host, open, hash, windowId: where.windowId ?? null, at: Date.now() };
  const saved = chrome.storage.local.set({ [SIDE_INTENT_KEY]: intent });
  const opened = chrome.sidePanel.open(where.windowId != null ? { windowId: where.windowId } : { tabId: where.tabId });
  return Promise.all([saved, opened]);
}

/** ¿Este pedido es para el panel de esta ventana y todavía vale? */
export function intentIsFor(intent, windowId) {
  if (!intent || Date.now() - (intent.at || 0) > INTENT_TTL_MS) return false;
  return intent.windowId == null || windowId == null || intent.windowId === windowId;
}

/** Lee el pedido pendiente para esta ventana y lo borra. null si no hay. */
export async function takeSideIntent(windowId) {
  let intent = null;
  try {
    intent = (await chrome.storage.local.get(SIDE_INTENT_KEY))[SIDE_INTENT_KEY];
  } catch {
    return null;
  }
  if (!intentIsFor(intent, windowId)) return null;
  await chrome.storage.local.remove(SIDE_INTENT_KEY).catch(() => {});
  return intent;
}
