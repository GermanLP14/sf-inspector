// Datos ficticios de "Acme Corporation" para el modo demo. Las consultas se responden por el objeto
// del FROM (DATA para la REST API, TOOLING para la Tooling API); una función recibe la consulta.
// Las rutas reciben (url, método, body) y devuelven la respuesta, o undefined si no les corresponde.
(() => {
  const D = window.__demo;
  const recs = (records) => ({ totalSize: records.length, done: true, records });
  const day = (n, h = 10) => {
    const d = new Date(Date.now() - n * 864e5);
    d.setHours(h, 17, 0, 0);
    return d.toISOString().replace("Z", "+0000");
  };
  const PEOPLE = ["Morgan Lee", "Priya Shah", "Diego Alvarez", "Hannah Becker", "Kenji Watanabe", "Sofia Rossi"];
  let seq = 0;
  const id = (prefix) => prefix + String(++seq).padStart(15 - prefix.length, "0") + "AAA";
  // Campos comunes: id, fecha y autor de la última modificación (deterministas).
  const base = (prefix, i, extra) => ({
    Id: id(prefix),
    NamespacePrefix: null,
    LastModifiedDate: day((i * 3 + 1) % 40, 9 + (i % 8)),
    LastModifiedBy: { Name: PEOPLE[i % PEOPLE.length] },
    ...extra,
  });
  const list = (prefix, rows) => rows.map((r, i) => base(prefix, i, r));

  const trig = (Name, TableEnumOrId, events, extra = {}) => {
    const u = {};
    for (const e of ["BeforeInsert", "AfterInsert", "BeforeUpdate", "AfterUpdate", "BeforeDelete", "AfterDelete", "AfterUndelete"]) u["Usage" + e] = events.includes(e);
    return { Name, TableEnumOrId, Status: "Active", ApiVersion: 62, IsValid: true, ...u, ...extra };
  };

  const TOOLING = {
    ApexClass: list("01p5j", [
      { Name: "InvoiceService", ApiVersion: 62, LengthWithoutComments: 8421, IsValid: true, Status: "Active" },
      { Name: "InvoiceServiceTest", ApiVersion: 62, LengthWithoutComments: 5310, IsValid: true, Status: "Active" },
      { Name: "InvoiceTriggerHandler", ApiVersion: 62, LengthWithoutComments: 3962, IsValid: true, Status: "Active" },
      { Name: "InvoicePdfController", ApiVersion: 59, LengthWithoutComments: 2210, IsValid: true, Status: "Active" },
      { Name: "InvoiceReminderBatch", ApiVersion: 61, LengthWithoutComments: 2875, IsValid: true, Status: "Active" },
      { Name: "AccountService", ApiVersion: 62, LengthWithoutComments: 6120, IsValid: true, Status: "Active" },
      { Name: "OpportunityPricingEngine", ApiVersion: 60, LengthWithoutComments: 11873, IsValid: true, Status: "Active" },
      { Name: "PaymentGatewayClient", ApiVersion: 62, LengthWithoutComments: 4410, IsValid: true, Status: "Active" },
      { Name: "CaseRoutingService", ApiVersion: 58, LengthWithoutComments: 3305, IsValid: true, Status: "Active" },
      { Name: "LeadScoringJob", ApiVersion: 57, LengthWithoutComments: 1980, IsValid: false, Status: "Active" },
    ]),
    ApexTrigger: list("01q5j", [
      trig("InvoiceTrigger", "Invoice__c", ["BeforeInsert", "AfterInsert", "BeforeUpdate", "AfterUpdate"]),
      trig("AccountTrigger", "Account", ["AfterInsert", "AfterUpdate"]),
      trig("AccountTriggerLegacy", "Account", ["AfterInsert", "AfterUpdate"], { ApiVersion: 44 }),
      trig("OpportunityTrigger", "Opportunity", ["BeforeUpdate", "AfterUpdate"]),
      trig("CaseTrigger", "Case", ["BeforeInsert", "AfterInsert"]),
    ]),
    LightningComponentBundle: list("0Rb5j", [
      { DeveloperName: "invoiceSummary", MasterLabel: "Invoice Summary", ApiVersion: 62, IsExposed: true },
      { DeveloperName: "invoiceLineEditor", MasterLabel: "Invoice Line Editor", ApiVersion: 62, IsExposed: true },
      { DeveloperName: "accountHealthCard", MasterLabel: "Account Health Card", ApiVersion: 61, IsExposed: true },
      { DeveloperName: "paymentStatusBadge", MasterLabel: "Payment Status Badge", ApiVersion: 62, IsExposed: false },
    ]),
    AuraDefinitionBundle: list("0Ab5j", [{ DeveloperName: "InvoiceQuickAction", MasterLabel: "InvoiceQuickAction", ApiVersion: 58 }]),
    WorkflowRule: list("01Q5j", [{ Name: "Invoice Overdue Alert", TableEnumOrId: "Invoice__c" }, { Name: "Account Rating Update", TableEnumOrId: "Account" }]),
    GenAiPluginDefinition: list("179W5", [
      { DeveloperName: "Billing_Support", MasterLabel: "Billing Support", Description: "Answers questions about invoices, payments and credit notes." },
    ]),
    GenAiFunctionDefinition: list("17A5j", [
      { DeveloperName: "Get_Invoice_Status", MasterLabel: "Get Invoice Status", Description: "Returns the status and balance of an invoice.", InvocationTarget: "InvoiceService", InvocationTargetType: "apex" },
      { DeveloperName: "Send_Invoice_Copy", MasterLabel: "Send Invoice Copy", Description: "Emails a PDF copy of the invoice to the customer.", InvocationTarget: "Send_Invoice_Copy", InvocationTargetType: "flow" },
    ]),
    CustomField: list("00N5j", [
      { DeveloperName: "Amount", TableEnumOrId: "Invoice__c" },
      { DeveloperName: "Due_Date", TableEnumOrId: "Invoice__c" },
      { DeveloperName: "Status", TableEnumOrId: "Invoice__c" },
      { DeveloperName: "Invoice_Number", TableEnumOrId: "Invoice__c" },
      { DeveloperName: "Last_Invoice_Date", TableEnumOrId: "Account" },
    ]),
    ValidationRule: list("03d5j", [
      { ValidationName: "Invoice_Amount_Positive", Active: true, ErrorMessage: "Invoice amount must be greater than zero.", EntityDefinition: { QualifiedApiName: "Invoice__c" } },
      { ValidationName: "Invoice_Due_After_Issue", Active: true, ErrorMessage: "Due date must be after the issue date.", EntityDefinition: { QualifiedApiName: "Invoice__c" } },
    ]),
    GlobalValueSet: list("0Nt5j", [{ DeveloperName: "Invoice_Status", MasterLabel: "Invoice Status" }]),
    Layout: list("00h5j", [{ Name: "Invoice Layout", TableEnumOrId: "Invoice__c" }]),
    FlexiPage: list("0M05j", [{ DeveloperName: "Invoice_Record_Page", MasterLabel: "Invoice Record Page", Type: "RecordPage", EntityDefinitionId: "Invoice__c" }]),
    ExternalString: list("1015j", [{ Name: "Invoice_Sent", MasterLabel: "Invoice sent", Value: "The invoice was sent to {0}.", Category: "Billing", Language: "en_US" }]),
  };

  const DATA = {
    Organization: [{ Id: D.ORG, Name: "Acme Corporation", OrganizationType: "Enterprise Edition", IsSandbox: true, InstanceName: "USA654S", TrialExpirationDate: null, NamespacePrefix: null }],
    ApexPage: list("0665j", [{ Name: "InvoicePdf", MasterLabel: "Invoice PDF", ApiVersion: 59, ControllerType: "1" }]),
    ApexComponent: [],
    StaticResource: list("0815j", [{ Name: "invoice_logo", ContentType: "image/png", BodyLength: 18342 }]),
    FlowDefinitionView: list("300", [
      { ApiName: "Invoice_Approval", Label: "Invoice Approval", ProcessType: "AutoLaunchedFlow", TriggerType: "RecordAfterSave", RecordTriggerType: "CreateAndUpdate", TriggerObjectOrEventLabel: "Invoice", TriggerObjectOrEventId: "Invoice__c", TriggerOrder: 10, IsActive: true },
      { ApiName: "Send_Invoice_Copy", Label: "Send Invoice Copy", ProcessType: "AutoLaunchedFlow", TriggerType: null, IsActive: true },
      { ApiName: "Account_After_Save", Label: "Account After Save", ProcessType: "AutoLaunchedFlow", TriggerType: "RecordAfterSave", RecordTriggerType: "Update", TriggerObjectOrEventLabel: "Account", TriggerObjectOrEventId: "Account", TriggerOrder: null, IsActive: true },
    ]).map((f) => ({ ...f, DurableId: f.Id, ActiveVersionId: "3015j" + f.Id.slice(5), LatestVersionId: "3015j" + f.Id.slice(5), LastModifiedBy: f.LastModifiedBy.Name })),
    ProcessDefinition: list("04a5j", [{ Name: "Invoice Credit Approval", DeveloperName: "Invoice_Credit_Approval", TableEnumOrId: "Invoice__c", State: "Active" }]),
    AssignmentRule: [],
    BotDefinition: list("0Xx5j", [{ DeveloperName: "Acme_Billing_Agent", MasterLabel: "Acme Billing Agent", AgentType: "EinsteinServiceAgent", Description: "Helps customers with invoices and payments." }]),
    GenAiPromptTemplate: list("0hf5j", [{ DeveloperName: "Invoice_Dispute_Summary", MasterLabel: "Invoice Dispute Summary", Type: "einstein_gpt__recordSummary", Description: "Summarizes an invoice dispute for the agent." }]),
    RecordType: list("0125j", [{ Name: "Credit Note", DeveloperName: "Credit_Note", SobjectType: "Invoice__c", IsActive: true }]),
    DuplicateRule: [],
    EmailTemplate: list("00X5j", [{ Name: "Invoice Reminder", DeveloperName: "Invoice_Reminder", TemplateType: "custom", IsActive: true, UiType: "SFX", FolderName: "Billing" }]),
    Profile: list("00e5j", [
      { Name: "System Administrator", UserType: "Standard" },
      { Name: "Sales User", UserType: "Standard" },
      { Name: "Finance User", UserType: "Standard" },
    ]),
    PermissionSet: list("0PS5j", [
      { Name: "Invoice_Manager", Label: "Invoice Manager", IsCustom: true },
      { Name: "Billing_Apex", Label: "Billing Apex Access", IsCustom: true },
    ]),
    PermissionSetGroup: list("0PG5j", [{ DeveloperName: "Finance_Ops", MasterLabel: "Finance Ops", Status: "Updated" }]),
    CustomPermission: list("0CP5j", [{ DeveloperName: "Approve_Invoice_Credit", MasterLabel: "Approve Invoice Credit" }]),
    NamedCredential: list("0XA5j", [{ DeveloperName: "Payment_Gateway", MasterLabel: "Payment Gateway", Endpoint: "https://api.payments.example.com" }]),
    Report: list("00O5j", [
      { Name: "Overdue Invoices by Account", DeveloperName: "Overdue_Invoices_by_Account", FolderName: "Billing", Format: "Summary" },
      { Name: "Invoices Paid This Quarter", DeveloperName: "Invoices_Paid_This_Quarter", FolderName: "Billing", Format: "Tabular" },
    ]),
    Dashboard: list("01Z5j", [{ Title: "Billing Overview", DeveloperName: "Billing_Overview", FolderName: "Billing" }]),
  };

  const SOBJECTS = [
    ["Account", "Account", false],
    ["Contact", "Contact", false],
    ["Opportunity", "Opportunity", false],
    ["Case", "Case", false],
    ["Invoice__c", "Invoice", true],
    ["Invoice_Line__c", "Invoice Line", true],
    ["Payment__c", "Payment", true],
  ].map(([name, label, custom]) => ({ name, label, labelPlural: label + "s", custom, queryable: true, searchable: true, createable: true, updateable: true, keyPrefix: custom ? "a0" + name.length : "001", layoutable: true, customSetting: false }));

  TOOLING.ApexPage = DATA.ApexPage;
  TOOLING.ApexComponent = DATA.ApexComponent;
  D.TOOLING = TOOLING;
  D.DATA = DATA;
  D.SOBJECTS = SOBJECTS;
  const fromOf = (q) => (q.match(/\bFROM\s+(\w+)/i) || [])[1];

  D.routes = [
    (u) => (u.pathname === "/services/oauth2/userinfo" ? { user_id: D.USER_ID, organization_id: D.ORG, name: "Morgan Lee", preferred_username: "morgan.lee@acme.dev", email: "morgan.lee@acme.dev" } : undefined),
    (u) => (u.pathname.endsWith("/chatter/users/me") ? { id: D.USER_ID, name: "Morgan Lee", username: "morgan.lee@acme.dev" } : undefined),
    (u) => (/^\/services\/data\/v[\d.]+\/?$/.test(u.pathname) ? { sobjects: "/services/data/v62.0/sobjects" } : undefined),
    (u) => (/\/(tooling\/)?sobjects\/?$/.test(u.pathname) ? { encoding: "UTF-8", maxBatchSize: 200, sobjects: SOBJECTS } : undefined),
    (u) => {
      const m = u.pathname.match(/\/services\/data\/v[\d.]+\/(tooling\/)?query\/?$/);
      if (!m) return undefined;
      const q = u.searchParams.get("q") || "";
      for (const [re, fn] of D.special || []) if (re.test(q)) return recs(fn(q));
      const table = m[1] ? TOOLING : DATA;
      const rows = table[fromOf(q)];
      if (rows) return recs(typeof rows === "function" ? rows(q) : rows);
      console.warn("[demo] SOQL sin datos:", q);
      window.__demoMisses.push((m[1] ? "TOOLING " : "SOQL ") + q);
      return recs([]);
    },
  ];
  D.recs = recs;
  D.day = day;
  D.special = [];
})();

// ───── "Accessed by": quién da acceso a InvoiceService (perfiles, grupos y permission sets).
(() => {
  const D = window.__demo;
  const P = (Id, o) => ({
    Id, Name: o.name || Id, Label: o.label || o.name || Id, IsOwnedByProfile: !!o.profile, ProfileId: o.profile || null,
    Profile: o.profile ? { Name: o.pname } : null, PermissionSetGroupId: o.psg || null,
    PermissionSetGroup: o.psg ? { MasterLabel: o.glabel, DeveloperName: o.glabel.replace(/ /g, "_") } : null, NamespacePrefix: null,
  });
  const admin = P("0PS5j00000PRF01", { profile: "00e5j00000PRF01", pname: "System Administrator" });
  const finance = P("0PS5j00000PRF02", { profile: "00e5j00000PRF02", pname: "Finance User" });
  const grp = P("0PS5j00000GRP01", { psg: "0PG5j00000GRP01", glabel: "Finance Ops" });
  const billing = P("0PS5j00000PS001", { name: "Billing_Apex", label: "Billing Apex Access" });
  const invMgr = P("0PS5j00000PS002", { name: "Invoice_Manager", label: "Invoice Manager" });
  const integ = P("0PS5j00000PS003", { name: "Payments_Integration", label: "Payments Integration" });
  const counts = { "00e5j00000PRF01": 6, "00e5j00000PRF02": 48, "0PG5j00000GRP01": 17, "0PS5j00000PS001": 9, "0PS5j00000PS002": 12, "0PS5j00000PS003": 1 };
  D.special.push(
    [/FROM SetupEntityAccess/i, () => [admin, finance, grp, billing, invMgr, integ].map((p) => ({ Parent: p, SetupEntityType: "ApexClass" }))],
    [/f, COUNT\(Id\) n/i, (q) => Object.entries(counts).filter(([k]) => q.includes(k)).map(([f, n]) => ({ f, n }))],
    [/FROM ObjectPermissions/i, () => [
      { Parent: admin, PermissionsRead: true, PermissionsCreate: true, PermissionsEdit: true, PermissionsDelete: true, PermissionsViewAllRecords: true, PermissionsModifyAllRecords: true },
      { Parent: finance, PermissionsRead: true, PermissionsCreate: true, PermissionsEdit: true, PermissionsDelete: false, PermissionsViewAllRecords: true },
      { Parent: grp, PermissionsRead: true, PermissionsCreate: true, PermissionsEdit: true },
      { Parent: invMgr, PermissionsRead: true, PermissionsCreate: true, PermissionsEdit: true, PermissionsDelete: true },
      { Parent: integ, PermissionsRead: true, PermissionsEdit: true },
    ]],
    [/FROM PermissionSetTabSetting/i, () => [{ Parent: finance, Visibility: "DefaultOn" }, { Parent: invMgr, Visibility: "Visible" }, { Parent: admin, Visibility: "DefaultOn" }]],
    [/PermissionsViewAllData = true/i, () => [{ ...admin, PermissionsViewAllData: true, PermissionsModifyAllData: true }]],
    [/FROM PermissionSetGroupComponent WHERE PermissionSetGroupId IN/i, () => [{ PermissionSetGroupId: "0PG5j00000GRP01", PermissionSet: { Label: "Invoice Editor" } }]],
  );
})();

// ───── Objeto Invoice__c: describe y registros (consola SOQL).
(() => {
  const D = window.__demo;
  const f = (name, label, type, extra = {}) => ({
    name, label, type, length: type === "string" ? 80 : 0, nillable: true, createable: !/^(Id|CreatedDate|LastModifiedDate|Name)$/.test(name) || name === "Name",
    updateable: !/^(Id|CreatedDate|LastModifiedDate)$/.test(name), filterable: true, sortable: true, groupable: true, calculated: false, custom: name.endsWith("__c"),
    referenceTo: [], relationshipName: null, picklistValues: [], inlineHelpText: null, ...extra,
  });
  const pick = (...v) => ({ picklistValues: v.map((x) => ({ value: x, label: x, active: true })) });
  const INVOICE = [
    f("Id", "Record ID", "id"),
    f("Name", "Invoice Number", "string", { nameField: true }),
    f("Account__c", "Account", "reference", { referenceTo: ["Account"], relationshipName: "Account__r" }),
    f("Amount__c", "Amount", "currency"),
    f("Balance_Due__c", "Balance Due", "currency", { calculated: true }),
    f("Status__c", "Status", "picklist", pick("Draft", "Sent", "Paid", "Overdue", "Void")),
    f("Issue_Date__c", "Issue Date", "date"),
    f("Due_Date__c", "Due Date", "date"),
    f("Days_Overdue__c", "Days Overdue", "double", { calculated: true }),
    f("Dunning_Level__c", "Dunning Level", "picklist", pick("None", "1st Reminder", "2nd Reminder", "Final Notice")),
    f("Payment_Terms__c", "Payment Terms", "picklist", pick("Net 15", "Net 30", "Net 60")),
    f("Discount__c", "Discount", "percent"),
    f("Disputed__c", "Disputed", "boolean"),
    f("OwnerId", "Owner ID", "reference", { referenceTo: ["User"], relationshipName: "Owner" }),
    f("CreatedDate", "Created Date", "datetime"),
    f("LastModifiedDate", "Last Modified Date", "datetime"),
  ];
  const describe = (name, label, fields) => ({ name, label, labelPlural: label + "s", custom: name.endsWith("__c"), keyPrefix: "a0F", fields, childRelationships: [], recordTypeInfos: [], queryable: true, createable: true, updateable: true });
  const DESCRIBES = {
    Invoice__c: describe("Invoice__c", "Invoice", INVOICE),
    Account: describe("Account", "Account", [f("Id", "Account ID", "id"), f("Name", "Account Name", "string", { nameField: true }), f("Industry", "Industry", "picklist"), f("AnnualRevenue", "Annual Revenue", "currency"), f("OwnerId", "Owner ID", "reference", { referenceTo: ["User"], relationshipName: "Owner" })]),
  };
  D.DESCRIBES = DESCRIBES;
  D.routes.unshift((u) => {
    const m = u.pathname.match(/\/sobjects\/(\w+)\/describe\/?$/);
    if (!m) return undefined;
    return DESCRIBES[m[1]] || D.json([{ message: "demo: no describe", errorCode: "NOT_FOUND" }], 404);
  });

  const ACC = ["Globex Industries", "Initech Systems", "Umbrella Logistics", "Stark Components", "Wayne Freight", "Hooli Cloud", "Vandelay Imports", "Soylent Foods", "Cyberdyne Robotics", "Wonka Confectionery", "Tyrell Biotech", "Massive Dynamic", "Pied Piper", "Gringotts Holdings"];
  const dd = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const rows = ACC.map((a, i) => {
    const amount = [48250, 37900, 31480, 27315.5, 24990, 21760, 19845, 18200, 15430.75, 12980, 11250, 9875, 8640, 7320][i];
    const late = [92, 74, 66, 61, 55, 48, 45, 41, 38, 36, 34, 33, 31, 31][i];
    return {
      attributes: { type: "Invoice__c", url: `/services/data/v62.0/sobjects/Invoice__c/a0F5j0000${String(100 + i)}AAA` },
      Id: `a0F5j0000000${String(100 + i)}AAA`,
      Name: `INV-${String(24180 + i * 37)}`,
      Account__r: { attributes: { type: "Account" }, Name: a },
      Amount__c: amount,
      Due_Date__c: dd(late),
      Days_Overdue__c: late,
      Dunning_Level__c: late > 60 ? "Final Notice" : late > 40 ? "2nd Reminder" : "1st Reminder",
    };
  });
  D.special.push([/FROM\s+Invoice__c/i, () => rows]);
})();

// ───── IDE: código de InvoiceService y una compilación que falla en una línea concreta.
(() => {
  const D = window.__demo;
  const BODY = `/**
 * Billing logic for Invoice__c: balances, dunning and payment allocation.
 * Called from InvoiceTriggerHandler and the Billing Support agent.
 */
public with sharing class InvoiceService {

    public static final Integer FINAL_NOTICE_DAYS = 60;

    public class InvoiceStatus {
        @InvocableVariable public String invoiceNumber;
        @InvocableVariable public Decimal balanceDue;
        @InvocableVariable public String dunningLevel;
    }

    @InvocableMethod(label='Get Invoice Status' category='Billing')
    public static List<InvoiceStatus> getStatus(List<Id> invoiceIds) {
        List<InvoiceStatus> result = new List<InvoiceStatus>();
        for (Invoice__c inv : [
            SELECT Name, Amount__c, Days_Overdue__c,
                   (SELECT Amount__c FROM Payments__r)
            FROM Invoice__c
            WHERE Id IN :invoiceIds
            WITH USER_MODE
        ]) {
            InvoiceStatus s = new InvoiceStatus();
            s.invoiceNumber = inv.Name;
            s.balanceDue = inv.Amount__c - sumPayments(invoce.Payments__r);
            s.dunningLevel = dunningLevel(inv.Days_Overdue__c);
            result.add(s);
        }
        return result;
    }

    @TestVisible
    private static Decimal sumPayments(List<Payment__c> payments) {
        Decimal total = 0;
        for (Payment__c p : payments) {
            total += p.Amount__c == null ? 0 : p.Amount__c;
        }
        return total;
    }

    private static String dunningLevel(Decimal daysOverdue) {
        if (daysOverdue == null || daysOverdue <= 0) return 'None';
        if (daysOverdue > FINAL_NOTICE_DAYS) return 'Final Notice';
        return daysOverdue > 40 ? '2nd Reminder' : '1st Reminder';
    }
}
`;
  D.APEX_BODY = BODY;
  const cls = D.TOOLING.ApexClass[0];
  D.special.push([/FROM ApexClass WHERE Id =/i, () => [{ ...cls, Body: BODY }]]);
  let n = 0;
  D.routes.unshift((u, method) => {
    const m = u.pathname.match(/\/tooling\/sobjects\/(\w+)\/?([\w]*)$/);
    if (!m) return undefined;
    if (method === "POST") return { id: `${m[1].slice(0, 3)}DEMO${++n}`, success: true, errors: [] };
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (method === "GET" && m[1] === "ContainerAsyncRequest")
      return {
        Id: m[2], State: "Failed", ErrorMsg: null,
        DeployDetails: { componentFailures: [{ fullName: "InvoiceService", componentType: "ApexClass", lineNumber: 27, columnNumber: 56, problem: "Variable does not exist: invoce", problemType: "Error" }] },
      };
    return undefined;
  });
})();
