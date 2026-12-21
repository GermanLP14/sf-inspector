// Navegador de mentira para las capturas de la tienda: una página estilo Lightning de la org
// ficticia "Acme" a la izquierda y la extensión en el panel lateral a la derecha.
// Sin logos de Salesforce: la org tiene su propia marca (Acme) y los datos son inventados.

const css = `
.bw{position:absolute;background:#fff;border-radius:12px;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif;color:#181818;
  box-shadow:0 40px 90px -24px rgba(0,0,0,.8),0 0 0 1px rgba(255,255,255,.18);display:flex;flex-direction:column;transform-origin:top left}
.bw *{box-sizing:border-box}
.bw-tabs{height:40px;background:#dfe3eb;display:flex;align-items:flex-end;padding:0 10px;gap:6px;flex:none}
.bw-dots{display:flex;gap:7px;align-self:center;margin-right:10px}.bw-dots i{width:12px;height:12px;border-radius:50%;background:#c3c8d2}
.bw-tab{height:32px;padding:0 14px;display:flex;align-items:center;gap:8px;font-size:12.5px;color:#3c4043;border-radius:9px 9px 0 0;width:230px}
.bw-tab.on{background:#fff}.bw-tab .fv{width:16px;height:16px;border-radius:4px;background:#0b5cab;flex:none}
.bw-tab span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bw-bar{height:42px;background:#fff;display:flex;align-items:center;gap:12px;padding:0 12px;border-bottom:1px solid #dadce0;flex:none}
.bw-nav{display:flex;gap:14px;color:#80868b;font-size:16px}
.bw-url{flex:1;height:30px;border-radius:15px;background:#f1f3f4;display:flex;align-items:center;padding:0 14px;font-size:13px;color:#5f6368;gap:8px}
.bw-url b{color:#202124;font-weight:400}
.bw-ext{display:flex;gap:10px;align-items:center}
.bw-ext .og{width:26px;height:26px;border-radius:7px;background:#e8eaf6;display:grid;place-items:center}
.bw-ext .og svg{width:20px;height:20px}
.bw-ext .pz,.bw-ext .av{width:22px;height:22px;border-radius:50%;background:#e3e5e8}
.bw-ext .av{background:#9aa0a6}
.bw-body{flex:1;display:flex;min-height:0}
.bw-page{flex:1;min-width:0;overflow:hidden;position:relative}
.bw-side{flex:none;display:flex;flex-direction:column;border-left:1px solid #c9cdd4;background:#0b1020}
.bw-side-head{height:36px;background:#f1f3f6;display:flex;align-items:center;gap:8px;padding:0 10px;font-size:13px;font-weight:600;color:#202124;border-bottom:1px solid #dadce0;flex:none}
.bw-side-head svg{width:18px;height:18px}.bw-side-head .sp{flex:1}.bw-side-head i{font-style:normal;color:#5f6368;font-weight:400;font-size:15px}
.bw-side img{display:block}

/* ───── Lightning */
.lx{position:absolute;inset:0;background:#f3f3f3;font-size:13px}
.lx-g{height:48px;background:#fff;display:flex;align-items:center;padding:0 14px;gap:14px;border-bottom:1px solid #e5e5e5}
.lx-logo{display:flex;align-items:center;gap:8px;font-weight:800;font-size:16px;color:#1b2a4a;letter-spacing:-.02em;width:150px}
.lx-logo i{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,#f97316,#db2777);display:grid;place-items:center;color:#fff;font-style:normal;font-size:15px}
.lx-search{flex:1;max-width:520px;margin:0 auto;height:32px;border:1px solid #c9c9c9;border-radius:6px;display:flex;align-items:center;padding:0 12px;color:#747474;gap:8px}
.lx-icons{display:flex;gap:12px;align-items:center}.lx-icons i{width:20px;height:20px;border-radius:5px;background:#e9edf2}
.lx-icons .me{width:30px;height:30px;border-radius:50%;background:#7f8de1;color:#fff;font-style:normal;font-size:12px;font-weight:700;display:grid;place-items:center}
.lx-n{height:40px;background:#fff;display:flex;align-items:stretch;padding:0 14px;gap:4px;border-bottom:3px solid #0176d3;box-shadow:0 2px 3px rgba(0,0,0,.06)}
.lx-app{display:flex;align-items:center;gap:10px;font-size:17px;font-weight:400;color:#181818;padding-right:16px}
.lx-waffle{display:grid;grid-template-columns:repeat(3,4px);gap:3px}.lx-waffle i{width:4px;height:4px;border-radius:50%;background:#747474}
.lx-n a{display:flex;align-items:center;padding:0 12px;color:#181818;font-size:13px;border-bottom:3px solid transparent;margin-bottom:-3px}
.lx-n a.on{border-bottom-color:#014486;font-weight:600;background:#f3f6f9}
.lx-main{position:absolute;top:91px;left:0;right:0;bottom:0;padding:12px;background:linear-gradient(#b0d4f5 0,#e6f0fb 120px,#f3f3f3 260px)}
.card{background:#fff;border:1px solid #e5e5e5;border-radius:8px;box-shadow:0 2px 2px rgba(0,0,0,.05)}
.hl{padding:14px 16px}
.hl-top{display:flex;align-items:center;gap:12px}
.tile{width:34px;height:34px;border-radius:6px;display:grid;place-items:center;color:#fff;font-weight:700;font-size:15px;flex:none}
.hl-name small{display:block;font-size:12px;color:#444}.hl-name b{font-size:19px;font-weight:700}
.btns{margin-left:auto;display:flex}.btns span{border:1px solid #c9c9c9;padding:5px 13px;font-size:12.5px;color:#0176d3;background:#fff;margin-left:-1px}
.btns span:first-child{border-radius:6px 0 0 6px}.btns span:last-child{border-radius:0 6px 6px 0}
.hl-f{display:flex;gap:34px;margin-top:14px}.hl-f div{font-size:12px;color:#444}.hl-f b{display:block;color:#181818;font-size:13.5px;font-weight:400;margin-top:2px}
.hl-f a,.lk{color:#0176d3}
.path{display:flex;margin:12px 0;gap:4px}
.path span{flex:1;height:30px;display:grid;place-items:center;font-size:12.5px;background:#ecebea;color:#181818;clip-path:polygon(0 0,calc(100% - 12px) 0,100% 50%,calc(100% - 12px) 100%,0 100%,12px 50%)}
.path span.done{background:#3ba755;color:#fff}.path span.cur{background:#014486;color:#fff;font-weight:600}
.cols{display:flex;gap:12px}
.ch{display:flex;align-items:center;gap:10px;padding:12px 14px;font-weight:700;font-size:14px}
.ch .tile{width:24px;height:24px;font-size:11px;border-radius:5px}
.fg{display:grid;grid-template-columns:1fr 1fr;column-gap:22px;padding:0 14px 10px}
.fg div{border-bottom:1px solid #e5e5e5;padding:6px 0 7px;font-size:12px;color:#444}
.fg b{display:block;font-weight:400;color:#181818;font-size:13px;margin-top:2px;min-height:17px}
.rl{padding:0 14px 12px}.rl div{display:flex;justify-content:space-between;padding:7px 0;border-top:1px solid #eee;font-size:12.5px}
.tb{width:100%;border-collapse:collapse;font-size:12.5px}
.tb th{background:#f3f3f3;text-align:left;font-weight:600;color:#444;padding:8px 10px;border-bottom:1px solid #e5e5e5;white-space:nowrap}
.tb td{padding:8px 10px;border-bottom:1px solid #eee;white-space:nowrap}
.pill{display:inline-block;padding:1px 8px;border-radius:10px;font-size:11.5px;background:#fde7e7;color:#ba0517}
.setup-h{display:flex;align-items:center;gap:12px;padding:14px 16px}
.setup-body{display:flex;gap:12px;position:absolute;top:84px;left:12px;right:12px;bottom:0}
.tree{width:210px;flex:none;padding:10px 0;font-size:12.5px}
.tree input{margin:0 10px 10px;width:calc(100% - 20px);height:28px;border:1px solid #c9c9c9;border-radius:4px;padding:0 8px;font:inherit}
.tree div{padding:5px 14px;color:#181818}.tree .grp{font-weight:700;color:#444;margin-top:6px}.tree .on{background:#e8f4fe;border-left:3px solid #0176d3;padding-left:11px;font-weight:600}
.tree .sub{padding-left:26px}
`;

const LOGO = `<div class="lx-logo"><i>A</i>Acme</div>`;
const globalHeader = `<div class="lx-g">${LOGO}<div class="lx-search">⌕&nbsp; Search...</div>
  <div class="lx-icons"><i></i><i></i><i></i><i></i><i></i><span class="me">ML</span></div></div>`;
const navBar = (app, tabs, on) =>
  `<div class="lx-n"><div class="lx-app"><span class="lx-waffle">${"<i></i>".repeat(9)}</span>${app}</div>
  ${tabs.map((t) => `<a class="${t === on ? "on" : ""}">${t}</a>`).join("")}</div>`;
const BILLING = ["Home", "Accounts", "Invoices", "Payments", "Contacts", "Reports", "Dashboards"];
const field = (l, v) => `<div>${l}<b>${v}</b></div>`;

const PAGES = {
  // Registro de factura
  invoice: {
    tab: "INV-24180 | Invoice | Salesforce",
    url: "acme.lightning.force.com/lightning/r/Invoice__c/a0F5j0000000100AAA/view",
    html: `${globalHeader}${navBar("Billing", BILLING, "Invoices")}
    <div class="lx-main">
      <div class="card hl"><div class="hl-top"><span class="tile" style="background:#e3843c">IN</span>
        <div class="hl-name"><small>Invoice</small><b>INV-24180</b></div>
        <div class="btns"><span>Follow</span><span>Edit</span><span>Send Reminder</span><span>▾</span></div></div>
        <div class="hl-f">${field("Account", '<a>Globex Industries</a>')}${field("Amount", "$48,250.00")}${field("Due Date", "10/28/2026")}${field("Days Overdue", "50")}${field("Owner", '<a>Morgan Lee</a>')}</div></div>
      <div class="path"><span class="done">Draft</span><span class="done">Sent</span><span class="cur">Overdue</span><span>Disputed</span><span>Paid</span></div>
      <div class="cols">
        <div class="card" style="flex:1.6"><div class="ch">Details</div><div class="fg">
          ${field("Invoice Number", "INV-24180")}${field("Status", "Overdue")}${field("Account", '<a class="lk">Globex Industries</a>')}${field("Dunning Level", "2 - Second notice")}
          ${field("Issue Date", "9/28/2026")}${field("Amount", "$48,250.00")}${field("Due Date", "10/28/2026")}${field("Balance Due", "$48,250.00")}
          ${field("Payment Terms", "Net 30")}${field("Currency", "USD")}${field("Billing Contact", '<a class="lk">Dana Whitfield</a>')}${field("Disputed", "☐")}
          ${field("Created By", '<a class="lk">Morgan Lee</a>, 9/28/2026')}${field("Last Modified By", '<a class="lk">Integration User</a>, 12/16/2026')}</div></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:12px">
          <div class="card"><div class="ch"><span class="tile" style="background:#3ba755">$</span>Payments (0)</div></div>
          <div class="card"><div class="ch"><span class="tile" style="background:#7f8de1">≡</span>Invoice Lines (4)</div><div class="rl">
            <div><span class="lk">Implementation services</span><span>$30,000.00</span></div>
            <div><span class="lk">Platform licenses (25)</span><span>$12,500.00</span></div>
            <div><span class="lk">Premier support</span><span>$4,500.00</span></div>
            <div><span class="lk">Training day</span><span>$1,250.00</span></div></div></div>
          <div class="card"><div class="ch"><span class="tile" style="background:#06a59a">✉</span>Activity</div><div class="rl">
            <div><span>Reminder sent to Dana Whitfield</span><span style="color:#747474">Dec 12</span></div>
            <div><span>Call: payment plan follow-up</span><span style="color:#747474">Dec 03</span></div></div></div>
        </div></div>
    </div>`,
  },
  // Registro de cuenta
  account: {
    tab: "Globex Industries | Account | Salesforce",
    url: "acme.lightning.force.com/lightning/r/Account/0015j00000GLBX01AAA/view",
    html: `${globalHeader}${navBar("Billing", BILLING, "Accounts")}
    <div class="lx-main">
      <div class="card hl"><div class="hl-top"><span class="tile" style="background:#5867e8">AC</span>
        <div class="hl-name"><small>Account</small><b>Globex Industries</b></div>
        <div class="btns"><span>Follow</span><span>New Contact</span><span>Edit</span><span>▾</span></div></div>
        <div class="hl-f">${field("Type", "Customer - Direct")}${field("Phone", "(415) 555-0142")}${field("Website", '<a>globex.example</a>')}${field("Account Owner", '<a>Morgan Lee</a>')}${field("Industry", "Manufacturing")}</div></div>
      <div class="cols" style="margin-top:12px">
        <div class="card" style="flex:1.6"><div class="ch">Details</div><div class="fg">
          ${field("Account Name", "Globex Industries")}${field("Account Number", "AC-100482")}${field("Parent Account", "")}${field("Rating", "Hot")}
          ${field("Annual Revenue", "$120,000,000")}${field("Employees", "2,400")}${field("Billing Address", "500 Market St<br>San Francisco, CA 94105")}${field("Shipping Address", "500 Market St<br>San Francisco, CA 94105")}
          ${field("Credit Status", "On Hold")}${field("Open Invoices", "3")}${field("Overdue Balance", "$61,730.00")}${field("SLA", "Gold")}
          ${field("Created By", '<a class="lk">Morgan Lee</a>, 2/14/2024')}${field("Last Modified By", '<a class="lk">Integration User</a>, 12/16/2026')}</div></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:12px">
          <div class="card"><div class="ch"><span class="tile" style="background:#e3843c">IN</span>Invoices (3)</div><div class="rl">
            <div><span class="lk">INV-24180</span><span>$48,250.00</span></div>
            <div><span class="lk">INV-24217</span><span>$9,980.00</span></div>
            <div><span class="lk">INV-24302</span><span>$3,500.00</span></div></div></div>
          <div class="card"><div class="ch"><span class="tile" style="background:#a094ed">CO</span>Contacts (2)</div><div class="rl">
            <div><span class="lk">Dana Whitfield</span><span>Accounts Payable</span></div>
            <div><span class="lk">Ravi Kapoor</span><span>CFO</span></div></div></div>
          <div class="card"><div class="ch"><span class="tile" style="background:#ff5d2d">OP</span>Opportunities (1)</div><div class="rl">
            <div><span class="lk">Globex - Renewal 2027</span><span>Negotiation</span></div></div></div>
        </div></div>
    </div>`,
  },
  // Vista de lista de facturas
  invoices: {
    tab: "Overdue Invoices | Invoices | Salesforce",
    url: "acme.lightning.force.com/lightning/o/Invoice__c/list?filterName=Overdue_Invoices",
    html: `${globalHeader}${navBar("Billing", BILLING, "Invoices")}
    <div class="lx-main"><div class="card" style="position:absolute;inset:12px 12px 0">
      <div class="hl-top" style="padding:14px 16px"><span class="tile" style="background:#e3843c">IN</span>
        <div class="hl-name"><small>Invoices</small><b>Overdue Invoices ▾</b></div>
        <div class="btns"><span>New</span><span>Send Reminders</span><span>▾</span></div></div>
      <div style="padding:0 16px 10px;font-size:12px;color:#444">14 items • Sorted by Amount • Filtered by Status, Due Date • Updated a few seconds ago</div>
      <table class="tb"><tr><th>Invoice</th><th>Account</th><th>Amount ↓</th><th>Due Date</th><th>Days Overdue</th><th>Dunning Level</th><th>Status</th></tr>
      ${[
        ["INV-24180", "Globex Industries", "$48,250.00", "10/28/2026", 50, "2 - Second notice"],
        ["INV-24217", "Initech Systems", "$36,900.00", "11/02/2026", 45, "2 - Second notice"],
        ["INV-24095", "Umbrella Logistics", "$27,410.00", "10/12/2026", 66, "3 - Final notice"],
        ["INV-24233", "Stark Components", "$22,800.00", "11/05/2026", 42, "1 - Reminder"],
        ["INV-24141", "Wayne Freight", "$19,375.50", "10/20/2026", 58, "2 - Second notice"],
        ["INV-24260", "Hooli Cloud", "$15,120.00", "11/09/2026", 38, "1 - Reminder"],
        ["INV-24118", "Vandelay Imports", "$12,640.00", "10/16/2026", 62, "3 - Final notice"],
        ["INV-24279", "Soylent Foods", "$9,980.00", "11/12/2026", 35, "1 - Reminder"],
        ["INV-24302", "Globex Industries", "$3,500.00", "11/14/2026", 33, "1 - Reminder"],
        ["INV-24311", "Cyberdyne Robotics", "$2,950.00", "11/15/2026", 32, "1 - Reminder"],
        ["INV-24320", "Pied Piper", "$1,875.00", "11/16/2026", 31, "1 - Reminder"],
      ]
        .map((r) => `<tr><td class="lk">${r[0]}</td><td class="lk">${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td><td>${r[5]}</td><td><span class="pill">Overdue</span></td></tr>`)
        .join("")}</table></div></div>`,
  },
  // Setup → Apex Classes
  apex: {
    tab: "Apex Classes | Salesforce",
    url: "acme.lightning.force.com/lightning/setup/ApexClasses/home",
    html: `${globalHeader}${navBar("Setup", ["Home", "Object Manager"], "Home")}
    <div class="lx-main">
      <div class="setup-h"><span class="tile" style="background:#7f8de1">⚙</span><div class="hl-name"><small>Setup</small><b>Apex Classes</b></div></div>
      <div class="setup-body">
        <div class="card tree"><input value="apex"><div class="grp">▾ Custom Code</div><div class="sub on">Apex Classes</div><div class="sub">Apex Hammer Test Results</div><div class="sub">Apex Settings</div><div class="sub">Apex Test Execution</div><div class="sub">Apex Test History</div><div class="sub">Apex Triggers</div><div class="grp">▾ Environments</div><div class="sub">Apex Jobs</div><div class="sub">Apex Flex Queue</div></div>
        <div class="card" style="flex:1;min-width:0;padding:12px 0">
          <div style="padding:0 14px 10px;font-size:12.5px;color:#444">Apex Code: <b>4.2%</b> of 6,000,000 characters used &nbsp;·&nbsp; <span class="lk">Developer Console</span> | <span class="lk">New</span> | <span class="lk">Generate from WSDL</span></div>
          <table class="tb"><tr><th>Action</th><th>Name</th><th>Api Version</th><th>Status</th><th>Size</th><th>Last Modified By</th></tr>
          ${[
            ["InvoicePdfController", 62, "1,840"], ["InvoiceReminderBatch", 62, "3,912"], ["InvoiceService", 62, "2,604"], ["InvoiceServiceTest", 62, "4,118"],
            ["PaymentAllocationService", 61, "5,377"], ["PaymentGatewayCallout", 61, "2,950"], ["AccountTriggerHandler", 60, "6,210"], ["DunningScheduler", 62, "1,102"],
            ["CreditHoldService", 59, "2,480"], ["TaxCalculator", 58, "3,045"], ["CurrencyUtils", 57, "980"],
          ]
            .map((r) => `<tr><td class="lk">Edit | Del | Security</td><td class="lk">${r[0]}</td><td>${r[1]}.0</td><td>Active</td><td>${r[2]}</td><td class="lk">Morgan Lee</td></tr>`)
            .join("")}</table></div></div>
    </div>`,
  },
  // Setup → Object Manager → Invoice
  object: {
    tab: "Invoice | Object Manager | Salesforce",
    url: "acme.lightning.force.com/lightning/setup/ObjectManager/Invoice__c/Details/view",
    html: `${globalHeader}${navBar("Setup", ["Home", "Object Manager"], "Object Manager")}
    <div class="lx-main">
      <div class="setup-h"><span class="tile" style="background:#e3843c">IN</span><div class="hl-name"><small>Setup &gt; Object Manager</small><b>Invoice</b></div></div>
      <div class="setup-body">
        <div class="card tree"><div class="on">Details</div><div>Fields &amp; Relationships</div><div>Page Layouts</div><div>Lightning Record Pages</div><div>Buttons, Links, and Actions</div><div>Compact Layouts</div><div>Field Sets</div><div>Object Limits</div><div>Record Types</div><div>Related Lookup Filters</div><div>Search Layouts</div><div>Triggers</div><div>Flow Triggers</div><div>Validation Rules</div></div>
        <div class="card" style="flex:1;min-width:0">
          <div class="ch">Details <div class="btns" style="font-weight:400"><span>Edit</span><span>Delete</span></div></div>
          <div class="fg" style="grid-template-columns:1fr 1fr">
            ${field("Description", "Customer invoices issued by Billing")}${field("Enable Reports", "✔")}
            ${field("API Name", "Invoice__c")}${field("Track Activities", "✔")}
            ${field("Custom", "✔")}${field("Track Field History", "✔")}
            ${field("Singular Label", "Invoice")}${field("Deployment Status", "Deployed")}
            ${field("Plural Label", "Invoices")}${field("Help Settings", "Standard salesforce.com Help Window")}
            ${field("Record Name", "Invoice Number (Auto Number)")}${field("Sharing Model", "Private")}
            ${field("Created By", '<a class="lk">Morgan Lee</a>, 2/14/2024')}${field("Modified By", '<a class="lk">Morgan Lee</a>, 12/16/2026')}
          </div></div></div>
    </div>`,
  },
};

/**
 * Ventana de navegador con la página `kind` y el panel lateral con la captura `panelSrc`.
 * Se dibuja en tamaño lógico (`width` × `height`) y se escala a `scale` para que entre en la imagen.
 */
export function browserWindow({ kind, panelSrc, panelWidth, panelHeight, width, iconSvg, left, top, scale }) {
  const p = PAGES[kind];
  const icon = (n) => iconSvg.replace("<svg ", `<svg width="${n}" height="${n}" `);
  return `<style>${css}</style>
  <div class="bw" style="left:${left}px;top:${top}px;width:${width}px;transform:scale(${scale})">
    <div class="bw-tabs"><span class="bw-dots"><i></i><i></i><i></i></span>
      <div class="bw-tab on"><span class="fv"></span><span>${p.tab}</span></div>
      <div class="bw-tab"><span class="fv" style="background:#9aa0a6"></span><span>Acme Billing — Release notes</span></div></div>
    <div class="bw-bar"><span class="bw-nav">‹ › ⟳</span><div class="bw-url"><svg width="12" height="12" viewBox="0 0 12 12"><rect x="2" y="5" width="8" height="6" rx="1.5" fill="#5f6368"/><path d="M4 5V3.5a2 2 0 0 1 4 0V5" stroke="#5f6368" stroke-width="1.4" fill="none"/></svg> <b>${p.url}</b></div>
      <div class="bw-ext"><span class="og">${icon(20)}</span><span class="pz"></span><span class="av"></span></div></div>
    <div class="bw-body" style="height:${panelHeight + 36}px">
      <div class="bw-page"><div class="lx">${p.html}</div></div>
      <div class="bw-side" style="width:${panelWidth}px">
        <div class="bw-side-head">${icon(18)}OrgGadget<span class="sp"></span><i>⋮</i><i>✕</i></div>
        <img src="${panelSrc}" width="${panelWidth}" height="${panelHeight}"></div>
    </div>
  </div>`;
}
