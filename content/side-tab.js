// Pestañita flotante en el borde derecho de las páginas de Salesforce (a media altura).
// Al hacer clic abre OrgGadget en el panel lateral del navegador, con la org de esta página;
// si el panel ya está abierto, lo cierra.
// Va dentro de un shadow DOM para que los estilos de Salesforce no la afecten (ni al revés).
(() => {
  if (window.top !== window || document.getElementById("orggadget-side-tab")) return;

  const host = document.createElement("div");
  host.id = "orggadget-side-tab";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
      :host { all: initial; }
      button {
        position: fixed; top: 50%; right: 0; z-index: 2147483646; transform: translateY(-50%);
        width: 22px; height: 46px; padding: 0 0 0 3px; display: grid; place-items: center; cursor: pointer;
        border: 1px solid rgba(255, 255, 255, .35); border-right: 0; border-radius: 12px 0 0 12px;
        background: linear-gradient(160deg, #22d3ee 0%, #6366f1 50%, #c026d3 100%); color: #fff;
        box-shadow: -3px 4px 14px -4px rgba(15, 23, 42, .45); opacity: .82;
        transition: width .18s ease, opacity .18s ease;
      }
      button:hover, button:focus-visible { width: 28px; opacity: 1; outline: none; }
      svg { width: 15px; height: 15px; }
      @media print { button { display: none; } }
    </style>
    <button type="button" title="OrgGadget: abrir o cerrar el panel lateral / open or close the side panel" aria-label="OrgGadget">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
    </button>`;

  root.querySelector("button").addEventListener("click", () => {
    // Sin await: el clic tiene que llegar "fresco" al service worker para que Chrome deje abrir el panel.
    try {
      chrome.runtime.sendMessage({ type: "orggadget:open-side-panel" }).catch(() => {});
    } catch {
      host.remove(); // la extensión se recargó o se desinstaló: esta pestañita ya no sirve
    }
  });

  (document.body || document.documentElement).appendChild(host);
})();
