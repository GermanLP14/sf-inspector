// Saca las capturas crudas (1280×800) de la app en modo demo, con datos ficticios de Acme Corporation.
// Requiere el servidor del modo demo corriendo: node tools/store/demo/serve.mjs
// Uso: node tools/store/demo/capture.mjs <carpeta-salida> [puerto]
// Después: make-store-assets.mjs (HTML con títulos) y render-store-assets.ps1 (PNG para la tienda).
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch } from "./cdp.mjs";

const out = resolve(process.argv[2] || "store-raw");
const port = Number(process.argv[3]) || 8765;
mkdirSync(out, { recursive: true });
const app = (hash = "", side = true) => `http://localhost:${port}/app/app.html?host=acme.my.salesforce.com${side ? "&side=1" : ""}${hash}`;
// Panel lateral: el ancho y el alto que ocupa dentro del navegador que arma make-store-assets.mjs.
const SIDE = { width: 440, height: 690 };
const wait = (ms) => `await new Promise((r) => setTimeout(r, ${ms}));`;
const row = (re, not) =>
  `[...document.querySelectorAll('#md-scroll tbody tr')].find((t) => ${re}.test(t.textContent)${not ? ` && !${not}.test(t.textContent)` : ""})`;

const SHOTS = {
  // Inicio sin nada abierto (para la marquesina)
  "home-plain": { hash: "", script: wait(800), full: true },
  // 1. Búsqueda global: resultados de muchos tipos a la vez
  "1-home": {
    hash: "",
    script: `const i = document.querySelector('#md-picker input'); i.focus(); i.value = 'invoice';
      i.dispatchEvent(new Event('input', { bubbles: true })); ${wait(3000)}`,
  },
  // 2. Conflictos de un trigger
  "2-conflict": {
    hash: "#m=ApexTrigger",
    script: `${wait(3500)} ${row("/AccountTrigger/", "/Legacy/")}.querySelector('[data-health]').click(); ${wait(1500)}
      document.querySelectorAll('.drawer:not(.hidden)').forEach((d) => d.classList.add('open')); ${wait(400)}`,
  },
  // 3. IDE: Validate con un error de compilación
  "3-ide": {
    hash: "#m=ApexClass",
    width: 600, // el panel se puede ensanchar: con más ancho el editor gana espacio
    script: `${wait(1500)} ${row("/InvoiceService/", "/Test/")}.querySelector('[data-edit-code]').click(); ${wait(3500)}
      document.querySelector('[data-group="ApexClass"]')?.click(); ${wait(300)}
      document.querySelector('[data-act="validate"]').click(); ${wait(2500)}
      document.querySelector('#toasts').innerHTML = ''; ${wait(200)}`,
  },
  // 4. Consola SOQL: resultados y autocompletado de campos
  "4-soql": {
    hash: "",
    script: `document.querySelector('#open-console').click(); ${wait(800)}
      [...document.querySelectorAll('#q-modes button')].find((b) => /data/i.test(b.textContent))?.click(); ${wait(500)}
      const inp = document.querySelector('#q-input');
      const full = "SELECT Name, Account__r.Name, Amount__c, Due_Date__c, Days_Overdue__c, Dunning_Level__c\\nFROM Invoice__c\\nWHERE Status__c = 'Overdue' AND Due_Date__c < LAST_N_DAYS:30\\nORDER BY Amount__c DESC";
      inp.value = full; inp.dispatchEvent(new Event('input', { bubbles: true })); ${wait(300)}
      document.querySelector('#q-run').click(); ${wait(1500)}
      const at = full.indexOf("\\nFROM");
      inp.value = full.slice(0, at) + ", Di" + full.slice(at); inp.focus(); inp.setSelectionRange(at + 4, at + 4);
      inp.dispatchEvent(new Event('input', { bubbles: true })); ${wait(800)}`,
  },
  // 5. Accessed by de un objeto: perfiles, grupos y permission sets con CRUD y usuarios activos
  "5-access": {
    hash: "#m=CustomObject",
    script: `${wait(2500)} ${row("/Invoice__c/", "/Line/")}.querySelector('[data-access]').click(); ${wait(2500)}
      document.querySelector('#access').classList.add('open'); ${wait(400)}`,
  },
};

const only = process.argv[4]?.split(",");
for (const [name, { hash, script, full, width }] of Object.entries(SHOTS)) {
  if (only && !only.includes(name)) continue;
  const page = await launch({ port: 9333, ...(full ? {} : { ...SIDE, width: width || SIDE.width }) });
  try {
    await page.goto(app(hash, !full), 2500);
    await page.eval(script);
    const misses = await page.eval("return window.__demoMisses || []");
    if (misses.length) console.warn(`${name}: pedidos sin datos demo:\n  ` + misses.join("\n  "));
    await page.shot(join(out, `${name}.png`));
    console.log(`${name}.png`);
  } finally {
    await page.close();
    await page.sleep(500);
  }
}
