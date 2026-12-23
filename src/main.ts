import type { Session, User } from "@supabase/supabase-js";
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "./supabase";
import "./style.css";

type Role = "admin" | "employee";
type View = "overview" | "team" | "schedules" | "reports" | "whatsapp" | "profile" | "timesheet" | "adjustments" | "platform";
type PunchType = "entry" | "break_start" | "break_end" | "exit" | "overtime_start" | "overtime_end";
type Company = {
  id: string;
  name: string;
  timezone: string;
  status: "active" | "suspended";
  suspended_at: string | null;
  suspension_reason: string | null;
  selfie_capture_enabled: boolean;
};
type PlatformCompany = {
  company_id: string;
  company_name: string;
  created_at: string;
  status: "active" | "suspended";
  suspended_at: string | null;
  suspension_reason: string | null;
  member_count: number;
};
type PlatformConfig = { base_url: string; token_configured: boolean };
type MetaWhatsAppConfig = {
  configured: boolean;
  phone_number_id: string;
  waba_id: string;
  graph_api_version: string;
  access_token_configured: boolean;
  app_secret_configured: boolean;
  webhook_verify_token_configured: boolean;
  active_provider: "meta" | "uazapi";
  waba_subscribed_at: string | null;
  webhook_url: string;
};
type MetaWhatsAppTemplate = {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
};

function isMetaWhatsAppTemplate(value: unknown): value is MetaWhatsAppTemplate {
  if (!value || typeof value !== "object") return false;
  const template = value as Record<string, unknown>;
  return ["id", "name", "status", "category", "language"].every((key) => typeof template[key] === "string");
}
type UazapiInstance = {
  instance_exists: boolean;
  instance_name: string | null;
  webhook_configured: boolean;
  connected: boolean;
  phone_number: string | null;
  profile_name: string;
  qrcode: string;
  paircode: string;
  status: string;
};
type WhatsappLinkStatus = {
  linked: boolean;
  phone_number: string | null;
  whatsapp_number: string | null;
  instance_ready: boolean;
  instance_connected: boolean;
};
type Membership = {
  id: string;
  company_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  status: "active" | "invited" | "suspended";
  schedule_id: string | null;
  badge_photo_path: string | null;
  badgePhotoUrl?: string;
};
type EmployeeProfile = {
  company_id: string;
  member_id: string;
  updated_at: string;
  [field: string]: unknown;
};
type EmployeeCompensation = {
  company_id: string;
  member_id: string;
  updated_at: string;
  [field: string]: unknown;
};
type Schedule = {
  id: string;
  company_id: string;
  name: string;
  start_time: string;
  end_time: string;
  shift_duration_minutes: number;
  break_duration_minutes: number;
  working_days: number[];
  cycle_work_days: number | null;
  cycle_rest_days: number | null;
  cycle_start_date: string | null;
  is_active: boolean;
};
type PunchEvent = {
  id: string;
  company_id: string;
  member_id: string;
  event_type: PunchType;
  source: string;
  happened_at: string;
  work_date: string;
  latitude: number | null;
  longitude: number | null;
  accuracy_meters: number | null;
  location_status: "captured" | "denied" | "unavailable" | "timeout" | "not_requested";
  selfieUrl?: string;
};
type TimesheetPunchEvent = PunchEvent & {
  original_event_type: PunchType | null;
  original_happened_at: string | null;
  correction_id: string | null;
  correction_reason: string | null;
};
type PunchCorrection = {
  id: string;
  company_id: string;
  member_id: string;
  work_date: string;
  punch_event_id: string | null;
  original_event_type: PunchType | null;
  original_happened_at: string | null;
  proposed_event_type: PunchType;
  proposed_happened_at: string;
  reason: string;
  status: "pending" | "accepted" | "rejected";
  proposed_by: string;
  created_at: string;
  decided_at: string | null;
  employee_response: string | null;
};
type TimesheetSignature = {
  id: string;
  member_id: string;
  month_start: string;
  content_hash: string;
  signed_at: string;
  signed_by: string;
  signature_method: "legacy_simple" | "authenticated_acceptance";
  capture_ip: string | null;
  user_agent: string | null;
  location_status: "captured" | "denied" | "unavailable" | "not_requested" | "legacy";
  latitude: number | null;
  longitude: number | null;
  accuracy_meters: number | null;
  consent_version: string | null;
};
type AttendanceAdjustmentType =
  | "absence_justified"
  | "absence_unjustified"
  | "absence_agreed"
  | "paid_leave"
  | "overtime"
  | "bank_credit"
  | "bank_debit"
  | "system_failure"
  | "other";
type AttendanceAdjustment = {
  id: string;
  company_id: string;
  member_id: string;
  work_date: string;
  adjustment_type: AttendanceAdjustmentType;
  minutes: number;
  reason: string;
  status: "pending" | "accepted" | "rejected";
  proposed_by: string;
  created_at: string;
  decided_at: string | null;
  employee_response: string | null;
};
type PunchDayAssessment = {
  dateKey: string;
  events: TimesheetPunchEvent[];
  workedMinutes: number;
  overtimeMinutes: number;
  status: string;
  expectedWorkDay: boolean | null;
  anomalies: string[];
};
type AppState = {
  session: Session | null;
  user: User | null;
  authView: "login" | "signup" | "forgot";
  resetRequired: boolean;
  needsInitialPassword: boolean;
  view: View;
  company: Company | null;
  memberships: Membership[];
  selectedMembership: Membership | null;
  profileMemberId: string | null;
  members: Membership[];
  employeeProfiles: EmployeeProfile[];
  employeeCompensation: EmployeeCompensation[];
  schedules: Schedule[];
  editingScheduleId: string | null;
  events: PunchEvent[];
  isPlatformSuperadmin: boolean;
  platformCompanies: PlatformCompany[];
  platformConfig: PlatformConfig;
  metaWhatsAppConfig: MetaWhatsAppConfig;
  metaWhatsAppTemplates: MetaWhatsAppTemplate[];
  metaWhatsAppBusy: boolean;
  uazapiInstance: UazapiInstance;
  uazapiBusy: boolean;
  platformLoading: boolean;
  whatsappLinkStatus: WhatsappLinkStatus | null;
  whatsappLinkCode: { code: string; expires_at: string } | null;
  whatsappLinkBusy: boolean;
  timesheetMonth: string;
  timesheetMemberId: string;
  timesheetEvents: TimesheetPunchEvent[];
  timesheetCorrections: PunchCorrection[];
  attendanceAdjustments: AttendanceAdjustment[];
  timesheetSignatures: TimesheetSignature[];
  timesheetFingerprint: string;
  timesheetLoading: boolean;
  timesheetError: string;
  loading: boolean;
  feedback: string;
  feedbackType: "error" | "success" | "";
  theme: "light" | "dark";
  menuOpen: boolean;
  selfiePunchType: PunchType | null;
  selfieStream: MediaStream | null;
  selfieBlob: Blob | null;
  selfiePreviewUrl: string;
};

type Route =
  | { kind: "auth"; view: "login" | "signup" | "forgot" | "reset-password" }
  | { kind: "onboarding" }
  | { kind: "view"; view: View; profileMemberId?: string }
  | { kind: "root" };

const state: AppState = {
  session: null,
  user: null,
  authView: "login",
  resetRequired: false,
  needsInitialPassword: false,
  view: "overview",
  company: null,
  memberships: [],
  selectedMembership: null,
  profileMemberId: null,
  members: [],
  employeeProfiles: [],
  employeeCompensation: [],
  schedules: [],
  editingScheduleId: null,
  events: [],
  isPlatformSuperadmin: false,
  platformCompanies: [],
  platformConfig: { base_url: "", token_configured: false },
  metaWhatsAppConfig: {
    configured: false,
    phone_number_id: "",
    waba_id: "",
    graph_api_version: "v27.0",
    access_token_configured: false,
    app_secret_configured: false,
    webhook_verify_token_configured: false,
    active_provider: "uazapi",
    waba_subscribed_at: null,
    webhook_url: "",
  },
  metaWhatsAppTemplates: [],
  metaWhatsAppBusy: false,
  uazapiInstance: {
    instance_exists: false,
    instance_name: null,
    webhook_configured: false,
    connected: false,
    phone_number: null,
    profile_name: "",
    qrcode: "",
    paircode: "",
    status: "disconnected",
  },
  uazapiBusy: false,
  platformLoading: false,
  whatsappLinkStatus: null,
  whatsappLinkCode: null,
  whatsappLinkBusy: false,
  timesheetMonth: "",
  timesheetMemberId: "",
  timesheetEvents: [],
  timesheetCorrections: [],
  attendanceAdjustments: [],
  timesheetSignatures: [],
  timesheetFingerprint: "",
  timesheetLoading: false,
  timesheetError: "",
  loading: true,
  feedback: "",
  feedbackType: "",
  theme: localStorage.getItem("gisp-theme") === "dark" ? "dark" : "light",
  menuOpen: false,
  selfiePunchType: null,
  selfieStream: null,
  selfieBlob: null,
  selfiePreviewUrl: "",
};

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("App root element is missing");
const root = app;

const viewPaths: Record<View, string> = {
  overview: "/painel",
  team: "/colaboradores",
  schedules: "/jornadas",
  reports: "/relatorios",
  whatsapp: "/ponto-whatsapp",
  profile: "/perfil",
  timesheet: "/espelho-de-ponto",
  adjustments: "/ajustes-de-ponto",
  platform: "/administracao-global",
};

const legacyPathAliases: Record<string, string> = {
  "/login": "/entrar",
  "/signup": "/cadastro",
  "/forgot-password": "/recuperar-senha",
  "/reset-password": "/redefinir-senha",
  "/onboarding": "/criar-empresa",
  "/dashboard": "/painel",
  "/company-dashboard": "/painel-empresa",
  "/employees": "/colaboradores",
  "/team": "/colaboradores",
  "/schedules": "/jornadas",
  "/reports": "/relatorios",
  "/whatsapp": "/ponto-whatsapp",
  "/profile": "/perfil",
  "/timesheet": "/espelho-de-ponto",
  "/attendance-adjustments": "/ajustes-de-ponto",
  "/platform": "/administracao-global",
  "/admin-global": "/administracao-global",
};

function routeFromPath(pathname: string): Route {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/entrar" || path === "/login") return { kind: "auth", view: "login" };
  if (path === "/signup" || path === "/cadastro") return { kind: "auth", view: "signup" };
  if (path === "/recuperar-senha" || path === "/forgot-password") return { kind: "auth", view: "forgot" };
  if (path === "/redefinir-senha" || path === "/reset-password") return { kind: "auth", view: "reset-password" };
  if (path === "/criar-empresa" || path === "/onboarding") return { kind: "onboarding" };
  const profileMatch = path.match(/^\/(?:colaboradores|employees|team)\/([0-9a-f-]{36})$/i);
  if (profileMatch) return { kind: "view", view: "profile", profileMemberId: profileMatch[1] };
  const routes: Record<string, View> = {
    "/painel": "overview",
    "/dashboard": "overview",
    "/painel-empresa": "overview",
    "/company-dashboard": "overview",
    "/administracao-global": "platform",
    "/colaboradores": "team",
    "/employees": "team",
    "/team": "team",
    "/jornadas": "schedules",
    "/schedules": "schedules",
    "/relatorios": "reports",
    "/reports": "reports",
    "/ponto-whatsapp": "whatsapp",
    "/whatsapp": "whatsapp",
    "/perfil": "profile",
    "/profile": "profile",
    "/espelho-de-ponto": "timesheet",
    "/timesheet": "timesheet",
    "/ajustes-de-ponto": "adjustments",
    "/attendance-adjustments": "adjustments",
    "/platform": "platform",
  };
  return routes[path] ? { kind: "view", view: routes[path] } : { kind: "root" };
}

function routePathForView(view: View): string {
  const companyContext = state.isPlatformSuperadmin
    ? new URLSearchParams(window.location.search).get("empresa")
    : null;
  const path = view === "profile" && state.profileMemberId
    ? `/colaboradores/${encodeURIComponent(state.profileMemberId)}`
    : viewPaths[view];
  if (view === "platform") return path;
  if (companyContext && state.selectedMembership) {
    const separator = path.includes("?") ? "&" : "?";
    return `${path}${separator}empresa=${encodeURIComponent(state.selectedMembership.company_id)}`;
  }
  return path;
}

function companyDashboardPath(companyId = state.selectedMembership?.company_id): string {
  return state.isPlatformSuperadmin && companyId
    ? `/painel?empresa=${encodeURIComponent(companyId)}`
    : "/painel";
}

function canonicalizeCompanyDashboardPath(): boolean {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path !== "/painel-empresa") return false;
  setBrowserRoute(companyDashboardPath(state.selectedMembership?.company_id), true);
  return true;
}

function canonicalizeLegacyPath(route: Route): void {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const profileMatch = route.kind === "view" && route.view === "profile"
    ? path.match(/^\/(?:employees|team)\/([0-9a-f-]{36})$/i)
    : null;
  const canonicalPath = legacyPathAliases[path]
    ?? (profileMatch ? `/colaboradores/${encodeURIComponent(profileMatch[1])}` : null);
  if (canonicalPath) {
    setBrowserRoute(`${canonicalPath}${window.location.search}${window.location.hash}`, true);
  }
}

function setBrowserRoute(path: string, replace = false): void {
  const target = new URL(path, window.location.origin);
  const relativePath = `${target.pathname}${target.search}${target.hash}`;
  const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (relativePath === currentPath) return;
  if (replace) window.history.replaceState(null, "", relativePath);
  else window.history.pushState(null, "", relativePath);
}

function applyLocationToState(): Route {
  const route = routeFromPath(window.location.pathname);
  if (route.kind === "auth") {
    if (route.view === "reset-password") {
      state.resetRequired = Boolean(state.session);
    } else {
      state.authView = route.view;
      state.resetRequired = false;
    }
  } else if (route.kind === "onboarding") {
    state.view = "overview";
  } else if (route.kind === "view") {
    state.view = route.view;
    state.profileMemberId = route.profileMemberId ?? null;
  } else {
    state.view = "overview";
  }
  return route;
}

function loginRedirectPath(): string {
  const candidate = new URLSearchParams(window.location.search).get("next");
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) return "/painel";
  const target = new URL(candidate, window.location.origin);
  const targetPath = target.pathname.replace(/\/+$/, "") || "/";
  const route = routeFromPath(targetPath);
  if (route.kind !== "view" && route.kind !== "onboarding") return "/painel";
  const path = legacyPathAliases[targetPath]
    ?? (route.kind === "view" && route.view === "profile" && route.profileMemberId
      ? `/colaboradores/${encodeURIComponent(route.profileMemberId)}`
      : targetPath);
  return `${path}${target.search}${target.hash}`;
}

function isPlatformDashboard(): boolean {
  return state.isPlatformSuperadmin && state.view === "platform";
}

function canManageOccurrences(): boolean {
  return Boolean(state.selectedMembership)
    && (state.selectedMembership?.role === "admin" || state.isPlatformSuperadmin);
}

function protectAutofill(): void {
  for (const form of root.querySelectorAll<HTMLFormElement>("form[data-form]")) {
    const formType = form.dataset.form;
    const credentialForm = formType === "login" || formType === "signup" || formType === "forgot" || formType === "reset-password";
    if (!credentialForm) form.autocomplete = "off";
  }
  for (const input of root.querySelectorAll<HTMLInputElement>("input")) {
    const formType = input.closest<HTMLFormElement>("form[data-form]")?.dataset.form;
    if (!["login", "signup", "forgot", "reset-password"].includes(formType ?? "")) {
      input.autocomplete = "off";
    }
  }
}

function navigateToView(view: View, replace = false): void {
  state.view = view;
  setBrowserRoute(routePathForView(view), replace);
}

const icon = {
  grid: '<svg viewBox="0 0 24 24" fill="none"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6" stroke="currentColor" stroke-width="1.7"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6" stroke="currentColor" stroke-width="1.7"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6" stroke="currentColor" stroke-width="1.7"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6" stroke="currentColor" stroke-width="1.7"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none"><path d="M16 20v-1.7a3.3 3.3 0 0 0-3.3-3.3H6.3A3.3 3.3 0 0 0 3 18.3V20M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM16 4.2a3.5 3.5 0 0 1 0 6.8M21 20v-1.7a3.3 3.3 0 0 0-2.5-3.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7"/><path d="M12 7v5l3 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 19.5h16M6.5 16V10m5 6V5m5 11v-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="6.5" cy="8" r="1" fill="currentColor"/><circle cx="11.5" cy="3" r="1" fill="currentColor"/><circle cx="16.5" cy="10" r="1" fill="currentColor"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none"><path d="M20 11.5a7.5 7.5 0 0 1-11.2 6.5L4 19l1.1-4.4A7.5 7.5 0 1 1 20 11.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 8.5c.3 2.5 1.5 3.7 4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none"><path d="M20.2 15.2A8.4 8.4 0 0 1 8.8 3.8 8.5 8.5 0 1 0 20.2 15.2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.7"/><path d="M12 2.5v2m0 15v2m9.5-9.5h-2m-15 0h-2m16.2-6.7-1.4 1.4m-10.6 10.6-1.4 1.4m13.4 0-1.4-1.4M6.7 6.7 5.3 5.3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.2 4.2L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="none"><path d="M8 5v14m8-14v14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none"><path d="m8 5 11 7-11 7V5Z" fill="currentColor"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none"><path d="M10 17l5-5-5-5m5 5H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none"><circle cx="10.8" cy="10.8" r="6.3" stroke="currentColor" stroke-width="1.7"/><path d="m15.5 15.5 4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  profile: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="3.5" stroke="currentColor" stroke-width="1.7"/><path d="M5 20a7 7 0 0 1 14 0M18 5.5h2.5m-1.25-1.25v2.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3 19 6v5.5c0 4.5-2.8 7.7-7 9.5-4.2-1.8-7-5-7-9.5V6l7-3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m9 12 2 2 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 8.5v4.5m0 3.2h.01M10.3 4.4 3.4 16.5a2 2 0 0 0 1.7 3h13.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

const navItems: { id: View; label: string; symbol: keyof typeof icon }[] = [
  { id: "overview", label: "Visão geral", symbol: "grid" },
  { id: "team", label: "Colaboradores", symbol: "users" },
  { id: "schedules", label: "Jornadas", symbol: "clock" },
  { id: "reports", label: "Relatórios", symbol: "chart" },
  { id: "timesheet", label: "Espelho de ponto", symbol: "clock" },
  { id: "adjustments", label: "Ocorrências", symbol: "chart" },
  { id: "whatsapp", label: "Ponto via WhatsApp", symbol: "phone" },
  { id: "profile", label: "Meu perfil", symbol: "profile" },
];

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

function renderPasswordReset(): void {
  root.innerHTML = `<main class="auth-screen"><section class="auth-card">
    ${brand()}<h1>${state.needsInitialPassword ? "Crie sua senha" : "Defina sua nova senha"}</h1><p class="subtitle">Escolha uma senha com pelo menos 8 caracteres.</p>
    <form class="form-stack" data-form="reset-password" autocomplete="on">
      <div class="field"><label for="new-password">Nova senha</label><input class="input" id="new-password" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
      ${authFeedback()}<button class="button primary" type="submit">Salvar nova senha</button>
    </form>
  </section></main>`;
  protectAutofill();
}

function setTheme(theme: "light" | "dark"): void {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content =
    theme === "light" ? "#f6f7fb" : "#151722";
  localStorage.setItem("gisp-theme", theme);
}

function localDateKey(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function startOfLocalDay(dateKey: string, timezone: string): Date {
  const desired = new Date(`${dateKey}T00:00:00.000Z`).getTime();
  let guess = desired;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const represented = Date.UTC(
      Number(values.year), Number(values.month) - 1, Number(values.day),
      Number(values.hour), Number(values.minute), Number(values.second),
    );
    const correction = represented - guess;
    guess -= correction;
    if (correction === 0) break;
  }
  return new Date(guess);
}

function dayRange(timezone: string, lookbackDays = 0): [string, string] {
  const todayKey = localDateKey(new Date(), timezone);
  const startDay = new Date(`${todayKey}T00:00:00.000Z`);
  startDay.setUTCDate(startDay.getUTCDate() - lookbackDays);
  const startKey = startDay.toISOString().slice(0, 10);
  const tomorrow = new Date(`${todayKey}T00:00:00.000Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowKey = tomorrow.toISOString().slice(0, 10);
  return [
    startOfLocalDay(startKey, timezone).toISOString(),
    startOfLocalDay(tomorrowKey, timezone).toISOString(),
  ];
}

function monthRange(monthKey: string, timezone: string): [string, string] | null {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  const firstDay = `${match[1]}-${match[2]}-01`;
  const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  return [
    startOfLocalDay(firstDay, timezone).toISOString(),
    startOfLocalDay(nextMonth, timezone).toISOString(),
  ];
}

function dateLabel(timezone = "America/Sao_Paulo"): string {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long", day: "numeric", month: "long", timeZone: timezone,
  }).format(new Date());
}

function timeLabel(value: string | Date, timezone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit", minute: "2-digit", timeZone: timezone,
  }).format(typeof value === "string" ? new Date(value) : value);
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase();
}

function avatarMarkup(name: string, photoUrl?: string, extraClass = ""): string {
  const classes = ["avatar", extraClass].filter(Boolean).join(" ");
  const content = photoUrl
    ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy">`
    : escapeHtml(initials(name));
  return `<span class="${classes}">${content}</span>`;
}

function displayError(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  const known: Record<string, string> = {
    invalid_company_name: "Informe o nome da empresa (entre 2 e 120 caracteres).",
    invalid_timezone: "O fuso horário informado não é válido.",
    first_punch_must_be_entry: "A primeira marcação do dia precisa ser a entrada.",
    invalid_punch_transition: "Essa marcação não corresponde à próxima etapa da jornada.",
    workday_already_closed: "A jornada de hoje já foi encerrada.",
    active_membership_required: "Seu acesso à empresa não está ativo.",
    platform_superadmin_required: "Esta ação é exclusiva do superadministrador global.",
    company_suspension_reason_required: "Informe um motivo de suspensão com pelo menos 5 caracteres.",
    company_not_found: "A empresa não foi encontrada.",
    company_suspended: "A empresa está suspensa; o registro de ponto está bloqueado.",
    schedule_not_active: "Esta jornada está arquivada. Reative-a antes de vinculá-la a um colaborador.",
    invalid_punch_correction: "Informe o tipo e o horário válidos para a correção.",
    punch_correction_reason_required: "Descreva o motivo da correção com pelo menos 5 caracteres.",
    punch_correction_already_pending: "Já existe uma solicitação pendente para esta marcação.",
    punch_event_not_found: "A marcação selecionada não foi encontrada.",
    company_admin_required: "Somente um administrador ativo da empresa pode propor correções.",
    pending_punch_correction_not_found: "A solicitação não está mais pendente ou não pertence à sua conta.",
    invalid_punch_correction_decision: "Escolha aceitar ou rejeitar a solicitação.",
    punch_correction_response_too_long: "A resposta à solicitação excede o limite de 500 caracteres.",
    only_the_employee_can_sign_their_timesheet: "Somente o próprio colaborador pode aceitar o espelho.",
    timesheet_month_not_closed: "O aceite só fica disponível após o encerramento do mês.",
    timesheet_has_pending_corrections: "Resolva as solicitações de correção antes de aceitar o espelho.",
    timesheet_changed_refresh_before_signing: "O espelho mudou. Atualize os dados e revise a nova versão antes de aceitar.",
    invalid_member_name: "Informe o nome completo com pelo menos 2 caracteres.",
    member_name_update_denied: "Somente a administração ativa pode corrigir o nome deste colaborador.",
  };
  if (error.message && known[error.message]) return known[error.message];
  if (error.code === "23505") return "Este e-mail já está cadastrado nesta empresa.";
  if (error.code === "23503") return "Não foi possível concluir: o vínculo relacionado não existe.";
  return fallback;
}

function feedback(message: string, type: "error" | "success" = "success"): void {
  state.feedback = message;
  state.feedbackType = type;
  render();
}

function clearFeedback(): void {
  state.feedback = "";
  state.feedbackType = "";
}

function loadingView(message = "Carregando seus dados..."): string {
  return `<div class="loading-screen"><div><div class="spinner"></div>${escapeHtml(message)}</div></div>`;
}

function brand(): string {
  return `<div class="brand"><div class="brand-mark">G</div><div class="brand-name">GISP <span>Dot</span></div></div>`;
}

function renderConfigError(): void {
  root.innerHTML = `<main class="auth-screen"><section class="auth-card">
    ${brand()}<h1>Configuração necessária</h1>
    <p class="subtitle">O GISP Dot precisa das credenciais públicas do projeto Supabase para conectar login e banco de dados.</p>
    <div class="alert error">Configure <strong>VITE_SUPABASE_URL</strong> e <strong>VITE_SUPABASE_ANON_KEY</strong> no arquivo local <code>.env</code> e no ambiente de build do Cloudflare Pages. Não use chaves secret/service-role no navegador.</div>
    <p class="auth-foot">Consulte o README para aplicar as migrações e concluir a configuração.</p>
  </section></main>`;
}

function authFeedback(): string {
  return state.feedback
    ? `<div class="alert ${state.feedbackType}">${escapeHtml(state.feedback)}</div>`
    : "";
}

function renderAuth(): void {
  const signup = state.authView === "signup";
  const forgot = state.authView === "forgot";
  root.innerHTML = `<main class="auth-screen"><section class="auth-card">
    ${brand()}
    <h1>${signup ? "Crie sua conta" : forgot ? "Redefinir senha" : "Bem-vindo de volta"}</h1>
    <p class="subtitle">${signup
      ? "Cadastre sua conta para criar a empresa e configurar o GISP Dot."
      : forgot ? "Enviaremos um link para o e-mail cadastrado."
        : "Entre para registrar sua jornada ou gerenciar sua equipe."}</p>
    <form class="form-stack" data-form="${signup ? "signup" : forgot ? "forgot" : "login"}" autocomplete="on">
      ${signup ? `<div class="field"><label for="full_name">Seu nome</label><input class="input" id="full_name" name="full_name" autocomplete="name" minlength="2" maxlength="120" required></div>` : ""}
      <div class="field"><label for="email">E-mail</label><input class="input" id="email" name="email" type="email" autocomplete="${signup || forgot ? "email" : "username"}" required></div>
      ${forgot ? "" : `<div class="field"><label for="password">Senha</label><input class="input" id="password" name="password" type="password" autocomplete="${signup ? "new-password" : "current-password"}" minlength="${signup ? 8 : 1}" required></div>`}
      ${authFeedback()}
      <button class="button primary" type="submit">${signup ? "Criar conta" : forgot ? "Enviar link de recuperação" : "Entrar"}</button>
    </form>
    <div class="auth-foot">${forgot
      ? `<button type="button" data-auth-view="login">Voltar para o login</button>`
      : signup
        ? `Já tem uma conta? <a href="/entrar">Entrar</a>`
        : `<a href="/cadastro">Criar conta</a> · <button type="button" data-auth-view="forgot">Esqueci minha senha</button>`}</div>
  </section></main>`;
  protectAutofill();
}

function renderOnboarding(): void {
  root.innerHTML = `<main class="auth-screen"><section class="auth-card">
    ${brand()}<div class="eyebrow">Primeira configuração</div><h1>Crie sua empresa</h1>
    <p class="subtitle">Sua conta será a administradora. Depois, convide colaboradores para acessar a organização.</p>
    <form class="form-stack" data-form="create-company" autocomplete="off">
      <div class="field"><label for="company_name">Nome da empresa</label><input class="input" id="company_name" name="company_name" autocomplete="organization" minlength="2" maxlength="120" required></div>
      <div class="field"><label for="timezone">Fuso horário</label><select class="select" id="timezone" name="timezone"><option value="America/Sao_Paulo">Brasília — America/Sao_Paulo</option><option value="America/Manaus">Manaus — America/Manaus</option><option value="America/Belem">Belém — America/Belem</option><option value="America/Rio_Branco">Rio Branco — America/Rio_Branco</option></select></div>
      ${authFeedback()}
      <button class="button primary" type="submit">Criar empresa</button>
    </form>
    <div class="auth-foot"><button type="button" data-action="signout">Sair da conta</button></div>
  </section></main>`;
  protectAutofill();
}

function navButton(item: { id: View; label: string; symbol: keyof typeof icon }): string {
  return `<button class="nav-link ${state.view === item.id ? "active" : ""}" type="button" data-view="${item.id}">${icon[item.symbol]}<span>${item.label}</span></button>`;
}

function renderShell(content: string): void {
  const membership = state.selectedMembership;
  const isAdmin = membership?.role === "admin";
  const title = navItems.find((item) => item.id === state.view)?.label ?? "Visão geral";
  const companyNavItems = isAdmin
    ? navItems
    : navItems.filter((item) => ["overview", "timesheet", "whatsapp", "profile"].includes(item.id)
      || (item.id === "adjustments" && canManageOccurrences()));
  const companyOptions = state.memberships.length > 1
    ? `<select class="select company-select" aria-label="Selecionar empresa" data-action="switch-company">${state.memberships.map((item) => {
      const company = (item as Membership & { company?: Company }).company;
      return `<option value="${escapeHtml(item.company_id)}" ${item.company_id === state.company?.id ? "selected" : ""}>${escapeHtml(company?.name ?? item.company_id)}</option>`;
    }).join("")}</select>`
    : `<span class="breadcrumb">${escapeHtml(state.company?.name ?? (state.isPlatformSuperadmin ? "GISP Dot" : ""))}</span>`;
  root.innerHTML = `<div class="app-shell">
    <aside class="sidebar ${state.menuOpen ? "open" : ""}" id="sidebar">
      ${brand()}
      <p class="nav-label">${isAdmin || (!membership && state.isPlatformSuperadmin) ? "Menu principal" : "Meu espaço"}</p>
      <nav class="nav-list" aria-label="Navegação principal">
        ${companyNavItems.map(navButton).join("")}
        ${state.isPlatformSuperadmin ? navButton({ id: "platform", label: "Administração global", symbol: "shield" }) : ""}
      </nav>
      <div class="sidebar-spacer"></div>
      <div class="sidebar-bottom"><div class="sidebar-divider"></div>
        <div class="profile-row">${avatarMarkup(membership?.full_name ?? "GISP Dot", membership?.badgePhotoUrl)}<div class="user-info"><strong>${escapeHtml(membership?.full_name ?? (state.isPlatformSuperadmin ? "Superadmin" : ""))}</strong><small>${state.isPlatformSuperadmin && !membership ? "Superadmin" : isAdmin ? "Administradora" : "Colaboradora"}</small></div>
          <button type="button" class="icon-button" title="Sair da conta" aria-label="Sair da conta" data-action="signout">${icon.logout}</button>
        </div>
      </div>
    </aside>
    <button class="mobile-overlay ${state.menuOpen ? "show" : ""}" type="button" aria-label="Fechar menu" data-action="close-menu"></button>
    <div class="workspace">
      <header class="topbar"><div class="topbar-left"><button class="icon-button menu-toggle" type="button" aria-label="Abrir menu" data-action="open-menu"><svg viewBox="0 0 24 24" fill="none"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
        <div class="breadcrumb">${companyOptions} <span aria-hidden="true">/</span> <strong>${escapeHtml(title)}</strong></div></div>
        <div class="top-actions"><span class="top-date">${escapeHtml(dateLabel(state.company?.timezone))}</span><button class="icon-button" type="button" aria-label="${state.theme === "light" ? "Ativar tema escuro" : "Ativar tema claro"}" title="Alternar tema" data-action="theme">${state.theme === "light" ? icon.moon : icon.sun}</button></div>
      </header>
      <main>${state.feedback ? `<div class="alert ${state.feedbackType}" style="margin-bottom:16px">${escapeHtml(state.feedback)}</div>` : ""}${content}</main>
    </div>
    ${selfieCaptureModal()}
  </div>`;
  protectAutofill();
}

function heading(title: string, subtitle: string, action = ""): string {
  return `<div class="page-heading"><div><div class="eyebrow">${state.selectedMembership?.role === "admin" ? "Área administrativa" : "Área do colaborador"}</div><h1>${title}</h1><p class="subtitle">${subtitle}</p></div>${action}</div>`;
}

function metric(label: string, value: string, note: string, symbol: keyof typeof icon, color = ""): string {
  return `<article class="card"><div class="metric-top"><span class="metric-label">${escapeHtml(label)}</span><span class="metric-icon ${color}">${icon[symbol]}</span></div><div class="metric-value">${value}</div><div class="metric-note">${note}</div></article>`;
}

function eventName(type: PunchType): string {
  return ({
    entry: "Entrada registrada",
    break_start: "Intervalo iniciado",
    break_end: "Retorno do intervalo",
    exit: "Jornada encerrada",
    overtime_start: "Início das horas extras",
    overtime_end: "Saída das horas extras",
  })[type];
}

function scheduleEndLabel(schedule: Schedule): string {
  const startsAt = schedule.start_time.slice(0, 5);
  const endsAt = schedule.end_time.slice(0, 5);
  const startMinutes = Number(startsAt.slice(0, 2)) * 60 + Number(startsAt.slice(3, 5));
  const endsNextDay = startMinutes + schedule.shift_duration_minutes >= 1440;
  return `${startsAt} — ${endsAt}${endsNextDay ? " (+1 dia)" : ""}`;
}

function schedulePatternLabel(schedule: Schedule): string {
  if (schedule.cycle_work_days && schedule.cycle_rest_days && schedule.cycle_start_date) {
    return `Ciclo ${schedule.cycle_work_days}x${schedule.cycle_rest_days} desde ${schedule.cycle_start_date}`;
  }
  return schedule.working_days.map((day) => ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][day]).join(", ");
}

function endTimeForDuration(startTime: string, durationMinutes: number): string {
  const [hours, minutes] = startTime.slice(0, 5).split(":").map(Number);
  const endMinutes = (hours * 60 + minutes + durationMinutes) % 1440;
  return `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`;
}

function selfieCaptureModal(): string {
  const punchType = state.selfiePunchType;
  if (!punchType) return "";
  return `<div class="modal-backdrop" role="presentation">
    <section class="selfie-modal card" role="dialog" aria-modal="true" aria-labelledby="selfie-modal-title">
      <div class="card-heading"><div><h2 id="selfie-modal-title">Selfie opcional</h2><p>A foto é privada e fica vinculada a esta marcação por até 90 dias.</p></div><button class="icon-button" type="button" aria-label="Fechar" data-action="cancel-selfie-capture">×</button></div>
      <p class="selfie-consent-note">A imagem não será usada para reconhecimento facial. Você pode registrar o ponto sem tirar uma foto.</p>
      <p class="selfie-error" id="selfie-error" role="status" aria-live="polite"></p>
      <div class="selfie-preview"><video id="selfie-video" autoplay muted playsinline hidden></video><img id="selfie-image-preview" alt="Prévia da selfie" ${state.selfiePreviewUrl ? `src="${escapeHtml(state.selfiePreviewUrl)}"` : "hidden"}></div>
      <div class="selfie-actions">
        <button class="button" type="button" data-action="start-selfie-camera">Abrir câmera</button>
        <button class="button" type="button" data-action="capture-selfie" hidden>Capturar foto</button>
        <button class="button" type="button" data-action="retry-selfie" ${state.selfieBlob ? "" : "hidden"}>Tirar outra</button>
        <button class="button primary" type="button" data-action="submit-selfie-punch">Registrar ${escapeHtml(eventName(punchType).toLowerCase())}${state.selfieBlob ? " com selfie" : " sem selfie"}</button>
      </div>
    </section>
  </div>`;
}

function pill(status: string, color: "green" | "orange" | "red" | "gray"): string {
  return `<span class="pill ${color}">${escapeHtml(status)}</span>`;
}

function scheduleFor(member: Membership): Schedule | undefined {
  return state.schedules.find((schedule) => schedule.id === member.schedule_id);
}

function memberStatus(member: Membership): { text: string; color: "green" | "orange" | "red" | "gray" } {
  if (member.status === "invited") return { text: "Convite enviado", color: "orange" };
  if (member.status === "suspended") return { text: "Suspenso", color: "red" };
  const latest = state.events.filter((event) => event.member_id === member.id).at(-1);
  if (!latest || latest.event_type === "exit" || latest.event_type === "overtime_end") return { text: "Sem registro", color: "gray" };
  if (latest.event_type === "break_start") return { text: "Em intervalo", color: "orange" };
  if (latest.event_type === "overtime_start") return { text: "Em hora extra", color: "green" };
  return { text: "Em expediente", color: "green" };
}

function locationReference(event: PunchEvent): string {
  if (
    event.location_status === "captured"
    && Number.isFinite(event.latitude)
    && Number.isFinite(event.longitude)
  ) {
    const latitude = event.latitude!.toFixed(5);
    const longitude = event.longitude!.toFixed(5);
    const accuracy = event.accuracy_meters === null ? "" : ` · precisão ±${Math.round(event.accuracy_meters)} m`;
    const mapUrl = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
    return `<a class="location-link" href="${mapUrl}" target="_blank" rel="noopener noreferrer">Abrir mapa${escapeHtml(accuracy)}</a>`;
  }
  const statuses = {
    denied: "Sem localização · permissão negada",
    unavailable: "Sem localização · GPS indisponível",
    timeout: "Sem localização · GPS expirou",
    not_requested: "Sem localização",
    captured: "Localização incompleta",
  };
  return `<span class="location-missing">${statuses[event.location_status]}</span>`;
}

async function loadPunchSelfieUrls(events: PunchEvent[]): Promise<void> {
  if (!supabase || events.length === 0) return;
  const { data: selfies, error } = await supabase.from("punch_selfies")
    .select("punch_event_id,object_name")
    .in("punch_event_id", events.map((event) => event.id));
  if (error) {
    console.error("Could not load punch selfie metadata", error);
    return;
  }
  if (!selfies?.length) return;
  const { data: signedUrls, error: signedUrlError } = await supabase.storage
    .from("punch-selfies")
    .createSignedUrls(selfies.map((selfie) => selfie.object_name), 600);
  if (signedUrlError) {
    console.error("Could not create signed punch selfie URLs", signedUrlError);
    return;
  }
  const urlsByPath = new Map(signedUrls.map((item) => [item.path, item.signedUrl]));
  const eventById = new Map(events.map((event) => [event.id, event]));
  for (const selfie of selfies) {
    const event = eventById.get(selfie.punch_event_id);
    const url = urlsByPath.get(selfie.object_name);
    if (event && url) event.selfieUrl = url;
  }
}

function selfieLink(event: PunchEvent): string {
  return event.selfieUrl
    ? ` · <a class="selfie-link" href="${escapeHtml(event.selfieUrl)}" target="_blank" rel="noopener noreferrer">Ver selfie</a>`
    : "";
}

function eventsTable(events: PunchEvent[], members: Membership[], timezone: string, includeMember: boolean): string {
  if (!events.length) return `<div class="empty-state">Nenhuma marcação registrada hoje.</div>`;
  const rows = [...events].reverse().map((event) => {
    const member = members.find((item) => item.id === event.member_id);
    return `<tr>${includeMember ? `<td><div class="person-cell">${avatarMarkup(member?.full_name ?? "Colaborador", member?.badgePhotoUrl)}<div><strong>${escapeHtml(member?.full_name ?? "Colaborador")}</strong><small>${escapeHtml(member?.email ?? "")}</small></div></div></td>` : ""}
      <td>${escapeHtml(eventName(event.event_type))}</td><td>${escapeHtml(timeLabel(event.happened_at, timezone))}</td><td><div>${escapeHtml(event.source === "whatsapp" ? "WhatsApp" : "Web")}</div>${locationReference(event)}${selfieLink(event)}</td></tr>`;
  }).join("");
  return `<div class="table-wrap"><table><thead><tr>${includeMember ? "<th>COLABORADOR</th>" : ""}<th>MARCAÇÃO</th><th>HORÁRIO</th><th>ORIGEM / LOCALIZAÇÃO</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function stateAfter(events: PunchEvent[]): PunchType | null {
  return events.at(-1)?.event_type ?? null;
}

function workedMinutes(events: PunchEvent[]): number {
  return Math.floor(workIntervals(events).reduce((sum, interval) => sum + interval.minutes, 0));
}

type WorkInterval = { start: number; end: number; startType: PunchType; minutes: number };

function workIntervals(events: PunchEvent[]): WorkInterval[] {
  const intervals: WorkInterval[] = [];
  let started: { at: number; type: PunchType } | null = null;
  for (const event of [...events].sort((a, b) => a.happened_at.localeCompare(b.happened_at))) {
    const time = new Date(event.happened_at).getTime();
    if (event.event_type === "entry" || event.event_type === "break_end" || event.event_type === "overtime_start") {
      started = { at: time, type: event.event_type };
    } else if (
      (event.event_type === "break_start" || event.event_type === "exit" || event.event_type === "overtime_end")
      && started
    ) {
      intervals.push({
        start: started.at,
        end: time,
        startType: started.type,
        minutes: Math.max(0, time - started.at) / 60_000,
      });
      started = null;
    }
  }
  if (started && stateAfter(events) !== "break_start") {
    const end = Date.now();
    intervals.push({
      start: started.at,
      end,
      startType: started.type,
      minutes: Math.max(0, end - started.at) / 60_000,
    });
  }
  return intervals;
}

function localDateTimeToUtc(dateKey: string, time: string, timezone: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = time.slice(0, 5).split(":").map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const represented = Date.UTC(
      Number(values.year), Number(values.month) - 1, Number(values.day),
      Number(values.hour), Number(values.minute),
    );
    const correction = represented - target;
    guess -= correction;
    if (!correction) break;
  }
  return new Date(guess);
}

function isScheduledWorkDate(dateKey: string, schedule: Schedule): boolean {
  if (schedule.cycle_work_days && schedule.cycle_rest_days && schedule.cycle_start_date) {
    const date = Date.parse(`${dateKey}T00:00:00Z`);
    const cycleStart = Date.parse(`${schedule.cycle_start_date}T00:00:00Z`);
    const offset = Math.floor((date - cycleStart) / 86_400_000);
    if (offset < 0) return false;
    return offset % (schedule.cycle_work_days + schedule.cycle_rest_days) < schedule.cycle_work_days;
  }
  const weekday = new Date(`${dateKey}T12:00:00Z`).getUTCDay();
  return schedule.working_days.includes(weekday);
}

function overtimeMinutes(events: PunchEvent[], schedule: Schedule | undefined, dateKey: string, timezone: string): number {
  const intervals = workIntervals(events);
  const explicitMinutes = intervals
    .filter((interval) => interval.startType === "overtime_start")
    .reduce((sum, interval) => sum + interval.minutes, 0);
  if (!schedule) return Math.floor(explicitMinutes);
  const scheduledStart = localDateTimeToUtc(dateKey, schedule.start_time, timezone).getTime();
  const scheduledEnd = scheduledStart + schedule.shift_duration_minutes * 60_000;
  const continuousMinutes = intervals
    .filter((interval) => interval.startType !== "overtime_start" && interval.end > scheduledEnd)
    .reduce((sum, interval) => sum + Math.max(0, interval.end - Math.max(interval.start, scheduledEnd)) / 60_000, 0);
  return Math.floor(explicitMinutes + continuousMinutes);
}

function durationLabel(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function adminOverview(): string {
  const active = state.members.filter((member) => member.status === "active");
  const invited = state.members.filter((member) => member.status === "invited").length;
  const todayKey = localDateKey(new Date(), state.company!.timezone);
  const todayEvents = state.events.filter((event) => event.work_date === todayKey);
  const working = active.filter((member) => {
    const status = memberStatus(member).text;
    return status === "Em expediente" || status === "Em intervalo" || status === "Em hora extra";
  }).length;
  const lateEvents = todayEvents.length;
  const rows = active.map((member) => {
    const status = memberStatus(member);
    const memberEvents = state.events.filter((event) => event.member_id === member.id);
    const workDate = memberEvents.at(-1)?.work_date;
    const personalEvents = memberEvents.filter((event) => event.work_date === workDate);
    const entry = personalEvents.find((event) => event.event_type === "entry");
    const schedule = scheduleFor(member);
    return `<tr><td><div class="person-cell">${avatarMarkup(member.full_name, member.badgePhotoUrl)}<div><strong>${escapeHtml(member.full_name)}</strong><small>${escapeHtml(schedule?.name ?? member.email)}</small></div></div></td>
      <td>${entry ? escapeHtml(timeLabel(entry.happened_at, state.company!.timezone)) : "—"}</td><td>${escapeHtml(durationLabel(workedMinutes(personalEvents)))}</td><td>${pill(status.text, status.color)}</td></tr>`;
  }).join("");
  return `${heading(`Olá, ${escapeHtml(state.selectedMembership?.full_name.split(" ")[0] ?? "")} 👋`, `Resumo real da equipe para ${escapeHtml(dateLabel(state.company!.timezone))}.`, `<button class="button primary" type="button" data-view="team">${icon.plus}<span>Convidar colaborador</span></button>`)}
    <div class="grid metrics">
      ${metric("Colaboradores ativos", String(active.length), `${invited} convite(s) aguardando`, "users", "green")}
      ${metric("Em expediente", String(working), "Inclui turnos que atravessam a meia-noite", "clock")}
      ${metric("Marcações hoje", String(lateEvents), "Registros persistidos no sistema", "check", "green")}
      ${metric("Jornadas cadastradas", String(state.schedules.filter((schedule) => schedule.is_active).length), "Horários ativos da empresa", "chart", "orange")}
    </div>
    <div class="grid content-grid">
      <section class="card table-card"><div class="table-heading"><div><h2>Equipe hoje</h2><p>Estado calculado pelo turno operacional, inclusive após meia-noite</p></div><button class="button subtle" type="button" data-view="team">Ver equipe</button></div>
        <div class="table-wrap"><table><thead><tr><th>COLABORADOR</th><th>ENTRADA</th><th>HORAS TRABALHADAS</th><th>STATUS</th></tr></thead><tbody>${rows || `<tr><td colspan="4"><div class="empty-state">Ainda não há colaboradores cadastrados.</div></td></tr>`}</tbody></table></div>
      </section>
      <section class="card"><div class="card-heading"><div><h2>Marcações recentes</h2><p>Registros do turno iniciado hoje</p></div></div>${eventsTable(todayEvents.slice(-6), state.members, state.company!.timezone, true)}</section>
    </div>`;
}

function punchControls(events: PunchEvent[]): string {
  const last = stateAfter(events);
  const punchButton = (type: PunchType, label: string, symbol: string, primary = false) =>
    `<button class="button ${primary ? "primary" : ""}" type="button" ${state.company?.selfie_capture_enabled ? `data-request-selfie="${type}"` : `data-punch="${type}"`}>${symbol}${label}</button>`;
  if (!last) return punchButton("entry", "Registrar entrada", icon.play, true);
  if (last === "entry") return `${punchButton("break_start", "Iniciar intervalo", icon.pause)}${punchButton("exit", "Encerrar jornada", icon.check, true)}`;
  if (last === "break_start") return punchButton("break_end", "Voltar do intervalo", icon.play, true);
  if (last === "break_end") return `${punchButton("break_start", "Iniciar intervalo", icon.pause)}${punchButton("exit", "Encerrar jornada", icon.check, true)}`;
  if (last === "exit") {
    return `${punchButton("overtime_start", "Iniciar horas extras", icon.play)}${punchButton("entry", "Iniciar nova jornada", icon.play, true)}`;
  }
  if (last === "overtime_start") return punchButton("overtime_end", "Encerrar horas extras", icon.check, true);
  if (last === "overtime_end") return punchButton("entry", "Iniciar nova jornada", icon.play, true);
  return `<button class="button subtle" type="button" disabled>${icon.check}Jornada encerrada</button>`;
}

function employeeOverview(): string {
  const membership = state.selectedMembership!;
  const memberEvents = state.events.filter((event) => event.member_id === membership.id);
  const currentWorkDate = memberEvents.at(-1)?.work_date;
  const events = memberEvents.filter((event) => event.work_date === currentWorkDate);
  const last = stateAfter(events);
  const schedule = scheduleFor(membership);
  const statusText = last === "entry" || last === "break_end"
    ? "Jornada em andamento"
    : last === "break_start" ? "Em intervalo"
      : last === "overtime_start" ? "Em horas extras"
        : last === "exit" || last === "overtime_end" ? "Jornada encerrada"
          : "Aguardando registro";
  const total = workedMinutes(events);
  return `${heading(`Olá, ${escapeHtml(membership.full_name.split(" ")[0])} 👋`, `Sua jornada para ${escapeHtml(dateLabel(state.company!.timezone))}.`)}
    <div class="grid employee-grid">
      <section class="card clock-card"><div class="card-heading"><div><h2>Meu ponto</h2><p>Marcação vinculada à sua conta</p></div><span class="clock-card-icon" aria-hidden="true">${icon.clock}</span></div>
        <div class="clock-live" id="clock-live">${escapeHtml(timeLabel(new Date(), state.company!.timezone))}</div><div class="clock-date">${escapeHtml(dateLabel(state.company!.timezone))}</div>
        <div class="clock-status ${last === "entry" || last === "break_end" ? "on" : ""}"><span class="status-light"></span>${escapeHtml(statusText)}</div>
        <div class="clock-controls">${punchControls(events)}</div>
        <p class="location-notice">O GISP Dot solicita sua localização somente ao registrar o ponto. Se ela não estiver disponível ou você negar a permissão, a marcação será registrada sem coordenadas.${state.company?.selfie_capture_enabled ? " A selfie é opcional; você pode registrar sem foto." : ""}</p>
      </section>
      <section class="card"><div class="card-heading"><div><h2>Resumo de hoje</h2><p>Calculado pelas suas marcações</p></div><span class="metric-icon">${icon.chart}</span></div>
        <div class="summary-list"><div class="summary-line"><span>Jornada prevista</span><strong>${schedule ? escapeHtml(scheduleEndLabel(schedule)) : "Não vinculada"}</strong></div>
          <div class="summary-line"><span>Horas trabalhadas</span><strong>${escapeHtml(durationLabel(total))}</strong></div>
          <div class="summary-line"><span>Horas extras para revisão</span><strong>${escapeHtml(durationLabel(overtimeMinutes(events, schedule, currentWorkDate ?? localDateKey(new Date(), state.company!.timezone), state.company!.timezone)))}</strong></div>
          <div class="summary-line"><span>Intervalo previsto</span><strong>${schedule ? `${schedule.break_duration_minutes} min` : "—"}</strong></div>
        <div class="summary-line"><span>Marcações no turno</span><strong>${events.length}</strong></div></div>
      </section>
      <section class="card"><div class="card-heading"><div><h2>Marcações de hoje</h2><p>Histórico sincronizado com a empresa</p></div>${pill(`${events.length} ${events.length === 1 ? "registro" : "registros"}`, "gray")}</div>
        ${events.length ? `<div class="timeline">${[...events].reverse().map((event) => `<div class="timeline-item"><span class="timeline-dot"></span><div><strong>${escapeHtml(eventName(event.event_type))}</strong><small>${escapeHtml(event.source === "whatsapp" ? "WhatsApp" : "Registrado pelo sistema")} · ${locationReference(event)}${selfieLink(event)}</small></div><time>${escapeHtml(timeLabel(event.happened_at, state.company!.timezone))}</time></div>`).join("")}</div>` : `<div class="empty-state">Sua primeira marcação do dia aparecerá aqui.</div>`}
      </section>
      <section class="card"><div class="card-heading"><div><h2>Jornada vinculada</h2><p>Horários definidos pela administração</p></div></div>
        ${schedule ? `<div class="summary-list"><div class="summary-line"><span>Nome</span><strong>${escapeHtml(schedule.name)}</strong></div><div class="summary-line"><span>Horário previsto</span><strong>${escapeHtml(scheduleEndLabel(schedule))} · ${schedule.shift_duration_minutes / 60}h</strong></div><div class="summary-line"><span>Intervalo</span><strong>${schedule.break_duration_minutes} minutos</strong></div><div class="summary-line"><span>Escala</span><strong>${escapeHtml(schedulePatternLabel(schedule))}</strong></div></div>` : `<div class="empty-state">A administração ainda não vinculou uma jornada à sua conta.</div>`}
      </section>
    </div>`;
}

function teamView(): string {
  const schedules = state.schedules.filter((schedule) => schedule.is_active);
  const inviteAction = `<button class="button primary" type="button" data-action="focus-invite">${icon.plus}<span>Convidar colaborador</span></button>`;
  const scheduleOptions = `<option value="">Sem jornada</option>${schedules.map((schedule) => `<option value="${escapeHtml(schedule.id)}">${escapeHtml(schedule.name)}</option>`).join("")}`;
  const membersTable = state.members.map((member) => {
    const status = member.status === "active" ? { text: "Ativo", color: "green" as const }
      : member.status === "invited" ? { text: "Convite enviado", color: "orange" as const }
        : { text: "Suspenso", color: "red" as const };
    const memberSchedule = scheduleFor(member);
    const memberScheduleOptions = memberSchedule && !memberSchedule.is_active
      ? `<option value="${escapeHtml(memberSchedule.id)}">${escapeHtml(memberSchedule.name)} (Arquivada)</option>${scheduleOptions}`
      : scheduleOptions;
    const hasEmployeeProfile = state.employeeProfiles.some((profile) => profile.member_id === member.id);
    return `<tr><td><div class="person-cell">${avatarMarkup(member.full_name, member.badgePhotoUrl)}<div><strong>${escapeHtml(member.full_name)}</strong><small>${escapeHtml(member.email)}</small></div></div></td>
      <td>${member.role === "admin" ? "Administrador" : "Colaborador"}</td><td>${member.role === "admin" ? escapeHtml(memberSchedule?.name ?? "—") : `<select class="select" aria-label="Jornada de ${escapeHtml(member.full_name)}" data-assign="${escapeHtml(member.id)}">${memberScheduleOptions.replace(`value="${escapeHtml(member.schedule_id ?? "")}"`, `value="${escapeHtml(member.schedule_id ?? "")}" selected`)}</select>`}</td><td>${pill(status.text, status.color)}</td><td><div class="team-photo-action"><label class="photo-upload-inline">${member.badge_photo_path ? "Alterar foto" : "Adicionar foto"}<input type="file" accept="image/jpeg,image/png,image/webp" data-badge-upload="${escapeHtml(member.id)}" aria-label="Enviar foto de crachá de ${escapeHtml(member.full_name)}"></label>${member.badge_photo_path ? `<button class="text-button" type="button" data-remove-badge="${escapeHtml(member.id)}">Remover</button>` : ""}</div></td><td>${pill(hasEmployeeProfile ? "Ficha iniciada" : "Pendente", hasEmployeeProfile ? "green" : "orange")} <button class="text-button" type="button" data-member-profile="${escapeHtml(member.id)}">Abrir ficha</button></td></tr>`;
  }).join("");
  return `${heading("Colaboradores", "Gerencie os acessos e a jornada da equipe.", inviteAction)}
    <section class="card selfie-setting-card">
      <div><h2>Selfie experimental na batida</h2><p>Quando ativa, colaboradores podem registrar uma foto opcional ao bater o ponto pela web. A captura não é usada para reconhecimento facial.</p></div>
      <label class="selfie-toggle"><input type="checkbox" data-selfie-setting ${state.company?.selfie_capture_enabled ? "checked" : ""}><span>Permitir selfie opcional</span></label>
      <small>As fotos ficam privadas, acessíveis ao colaborador e à administração da empresa, e são removidas após 90 dias. Desativar a opção afeta apenas novas marcações.</small>
    </section>
    <section class="card" id="invite-card"><div class="card-heading"><div><h2>Convidar colaborador</h2><p>Após aceitar o convite e entrar no sistema, a pessoa poderá completar sua ficha trabalhista em “Meu perfil”.</p></div></div>
      <form class="form-grid" data-form="invite-member">
        <div class="field"><label for="invite-name">Nome completo</label><input class="input" id="invite-name" name="full_name" minlength="2" maxlength="120" required></div>
        <div class="field"><label for="invite-email">E-mail</label><input class="input" id="invite-email" name="email" type="email" required></div>
        <div class="field"><label for="invite-schedule">Jornada inicial</label><select class="select" id="invite-schedule" name="schedule_id">${scheduleOptions}</select></div>
        <div class="field" style="align-self:end">${authFeedback()}<button class="button primary" type="submit">Enviar convite</button></div>
      </form>
    </section>
    <section class="card table-card" style="margin-top:18px"><div class="table-heading"><div><h2>Equipe da empresa</h2><p>${state.members.length} vínculo(s) visíveis para sua organização</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>COLABORADOR</th><th>PERFIL</th><th>JORNADA</th><th>ACESSO</th><th>FOTO DE CRACHÁ</th><th>FICHA ADMISSIONAL</th></tr></thead><tbody>${membersTable || `<tr><td colspan="6"><div class="empty-state">Nenhum colaborador encontrado.</div></td></tr>`}</tbody></table></div>
    </section>`;
}

type ProfileField = {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "date" | "number" | "select" | "checkbox";
  maxlength?: number;
  step?: string;
  min?: number;
  options?: { value: string; label: string }[];
};

const employeeProfileSections: { title: string; fields: ProfileField[] }[] = [
  {
    title: "Dados pessoais e contato",
    fields: [
      { name: "social_name", label: "Nome social (se aplicável)", maxlength: 120 },
      { name: "birth_date", label: "Data de nascimento", type: "date" },
      { name: "nationality", label: "Nacionalidade", maxlength: 80 },
      { name: "marital_status", label: "Estado civil", type: "select", options: [
        { value: "single", label: "Solteiro(a)" }, { value: "married", label: "Casado(a)" },
        { value: "stable_union", label: "União estável" }, { value: "divorced", label: "Divorciado(a)" },
        { value: "widowed", label: "Viúvo(a)" }, { value: "other", label: "Outro" },
      ] },
      { name: "mother_name", label: "Nome da mãe", maxlength: 120 },
      { name: "father_name", label: "Nome do pai", maxlength: 120 },
      { name: "education_level", label: "Escolaridade", type: "select", options: [
        { value: "elementary_incomplete", label: "Ensino fundamental incompleto" },
        { value: "elementary_complete", label: "Ensino fundamental completo" },
        { value: "high_school_incomplete", label: "Ensino médio incompleto" },
        { value: "high_school_complete", label: "Ensino médio completo" },
        { value: "higher_incomplete", label: "Ensino superior incompleto" },
        { value: "higher_complete", label: "Ensino superior completo" },
        { value: "postgraduate", label: "Pós-graduação" },
        { value: "other", label: "Outro" },
      ] },
      { name: "dependents_count", label: "Número de dependentes", type: "number", min: 0 },
      { name: "personal_email", label: "E-mail pessoal", type: "email", maxlength: 254 },
      { name: "phone", label: "Celular / telefone", type: "tel", maxlength: 30 },
    ],
  },
  {
    title: "Contato de emergência",
    fields: [
      { name: "emergency_contact_name", label: "Nome", maxlength: 120 },
      { name: "emergency_contact_relationship", label: "Parentesco / relação", maxlength: 60 },
      { name: "emergency_contact_phone", label: "Telefone", type: "tel", maxlength: 30 },
    ],
  },
  {
    title: "Endereço residencial",
    fields: [
      { name: "postal_code", label: "CEP", maxlength: 12 },
      { name: "address_street", label: "Logradouro", maxlength: 160 },
      { name: "address_number", label: "Número", maxlength: 20 },
      { name: "address_complement", label: "Complemento", maxlength: 100 },
      { name: "address_neighborhood", label: "Bairro", maxlength: 100 },
      { name: "address_city", label: "Cidade", maxlength: 100 },
      { name: "address_state", label: "UF", maxlength: 2 },
    ],
  },
  {
    title: "Documentos de identificação",
    fields: [
      { name: "cpf", label: "CPF", maxlength: 14 },
      { name: "rg_number", label: "RG / identidade", maxlength: 30 },
      { name: "rg_issuer", label: "Órgão emissor", maxlength: 30 },
      { name: "rg_state", label: "UF do RG", maxlength: 2 },
      { name: "rg_issue_date", label: "Data de emissão do RG", type: "date" },
      { name: "voter_registration", label: "Título de eleitor", maxlength: 30 },
      { name: "voter_zone", label: "Zona eleitoral", maxlength: 10 },
      { name: "voter_section", label: "Seção eleitoral", maxlength: 10 },
      { name: "military_certificate", label: "Certificado militar (se aplicável)", maxlength: 40 },
      { name: "cnh_number", label: "CNH (se aplicável)", maxlength: 30 },
      { name: "cnh_category", label: "Categoria da CNH", maxlength: 5 },
      { name: "cnh_expiry", label: "Validade da CNH", type: "date" },
      { name: "passport_number", label: "Passaporte (se aplicável)", maxlength: 30 },
      { name: "passport_expiry", label: "Validade do passaporte", type: "date" },
    ],
  },
  {
    title: "Dados trabalhistas",
    fields: [
      { name: "employment_type", label: "Tipo de vínculo", type: "select", options: [
        { value: "clt", label: "CLT" }, { value: "temporary", label: "Temporário" },
        { value: "apprentice", label: "Aprendiz" }, { value: "intern", label: "Estágio" },
        { value: "pj", label: "Prestador(a) PJ" }, { value: "other", label: "Outro" },
      ] },
      { name: "job_title", label: "Cargo / função", maxlength: 120 },
      { name: "department", label: "Departamento / setor", maxlength: 120 },
      { name: "hire_date", label: "Data de admissão", type: "date" },
      { name: "contract_end_date", label: "Término previsto (se houver)", type: "date" },
      { name: "work_location", label: "Local de trabalho", maxlength: 160 },
      { name: "union_name", label: "Sindicato / categoria (se aplicável)", maxlength: 160 },
      { name: "ctps_number", label: "CTPS – número", maxlength: 30 },
      { name: "ctps_series", label: "CTPS – série", maxlength: 20 },
      { name: "ctps_state", label: "CTPS – UF", maxlength: 2 },
      { name: "ctps_digital", label: "CTPS Digital", type: "checkbox" },
      { name: "pis_number", label: "PIS / PASEP / NIT", maxlength: 30 },
    ],
  },
];

const compensationFields: ProfileField[] = [
  { name: "salary_amount", label: "Valor da remuneração (R$)", type: "number", step: "0.01" },
  { name: "salary_basis", label: "Base salarial", type: "select", options: [
    { value: "monthly", label: "Mensal" }, { value: "hourly", label: "Por hora" }, { value: "daily", label: "Por dia" },
  ] },
  { name: "pay_frequency", label: "Periodicidade", type: "select", options: [
    { value: "monthly", label: "Mensal" }, { value: "biweekly", label: "Quinzenal" }, { value: "weekly", label: "Semanal" },
  ] },
  { name: "pay_method", label: "Forma de pagamento", type: "select", options: [
    { value: "bank_transfer", label: "Transferência bancária" }, { value: "cash", label: "Dinheiro" }, { value: "other", label: "Outra" },
  ] },
  { name: "bank_code", label: "Código do banco", maxlength: 10 },
  { name: "bank_name", label: "Banco", maxlength: 100 },
  { name: "bank_branch", label: "Agência", maxlength: 20 },
  { name: "bank_account", label: "Conta", maxlength: 30 },
  { name: "bank_account_digit", label: "Dígito da conta", maxlength: 5 },
  { name: "bank_account_type", label: "Tipo de conta", type: "select", options: [
    { value: "checking", label: "Corrente" }, { value: "savings", label: "Poupança" }, { value: "payment", label: "Pagamento" },
  ] },
  { name: "pix_key_type", label: "Tipo da chave Pix", type: "select", options: [
    { value: "cpf", label: "CPF" }, { value: "cnpj", label: "CNPJ" }, { value: "email", label: "E-mail" },
    { value: "phone", label: "Telefone" }, { value: "random", label: "Aleatória" },
  ] },
  { name: "pix_key", label: "Chave Pix", maxlength: 160 },
  { name: "account_holder_name", label: "Titular da conta", maxlength: 120 },
  { name: "account_holder_cpf", label: "CPF do titular", maxlength: 14 },
];

function profileFieldMarkup(field: ProfileField, values: Record<string, unknown>, disabled = false): string {
  const value = values[field.name];
  const inputType = field.type ?? "text";
  const disabledAttribute = disabled ? "disabled" : "";
  if (inputType === "checkbox") {
    return `<label class="check-day profile-checkbox"><input type="checkbox" name="${field.name}" ${value === true || value === "true" ? "checked" : ""} ${disabledAttribute}>${field.label}</label>`;
  }
  if (inputType === "select") {
    const options = field.options ?? [];
    return `<div class="field"><label for="employee-${field.name}">${field.label}</label><select class="select" id="employee-${field.name}" name="${field.name}" ${disabledAttribute}><option value="">Não informado</option>${options.map((option) => `<option value="${option.value}" ${value === option.value ? "selected" : ""}>${option.label}</option>`).join("")}</select></div>`;
  }
  const numberAttributes = inputType === "number" ? `min="${field.min ?? 0}" step="${field.step ?? "1"}"` : "";
  return `<div class="field"><label for="employee-${field.name}">${field.label}</label><input class="input" id="employee-${field.name}" name="${field.name}" type="${inputType}" value="${escapeHtml(value ?? "")}" ${field.maxlength ? `maxlength="${field.maxlength}"` : ""} ${numberAttributes} ${disabledAttribute}></div>`;
}

function profileView(): string {
  const currentMember = state.selectedMembership!;
  const isAdmin = currentMember.role === "admin";
  const member = isAdmin
    ? state.members.find((item) => item.id === state.profileMemberId) ?? currentMember
    : currentMember;
  const profile = state.employeeProfiles.find((item) => item.member_id === member.id) ?? {
    company_id: member.company_id, member_id: member.id, updated_at: "",
  };
  const compensation = state.employeeCompensation.find((item) => item.member_id === member.id) ?? {
    company_id: member.company_id, member_id: member.id, updated_at: "",
  };
  const profileCards = employeeProfileSections.map((section) => `<section class="card admission-card"><div class="card-heading"><div><h2>${section.title}</h2></div></div><div class="form-grid">${section.fields.map((field) => profileFieldMarkup(field, profile)).join("")}</div></section>`).join("");
  const financeFields = compensationFields.map((field) => profileFieldMarkup(field, compensation, !isAdmin)).join("");
  const photoCard = `<section class="card badge-profile-card">
    <div class="card-heading"><div><h2>Foto de crachá</h2><p>JPG, PNG ou WEBP. Máximo de 5 MB.</p></div></div>
    <div class="badge-profile-content">${avatarMarkup(member.full_name, member.badgePhotoUrl, "avatar-large")}
      <div class="badge-profile-details"><strong>${escapeHtml(member.full_name)}</strong><span>${escapeHtml(member.email)}</span>
        <div class="badge-profile-actions"><label class="button primary photo-upload-label">${member.badge_photo_path ? "Alterar foto" : "Enviar foto"}<input type="file" accept="image/jpeg,image/png,image/webp" data-badge-upload="${escapeHtml(member.id)}" aria-label="Enviar foto de crachá"></label>
          ${member.badge_photo_path ? `<button class="button" type="button" data-remove-badge="${escapeHtml(member.id)}">Remover foto</button>` : ""}
        </div>
      </div>
    </div>
  </section>`;
  const headingText = isAdmin && member.id !== currentMember.id ? `Ficha de ${member.full_name}` : "Meu perfil";
  const submitLabel = isAdmin && member.id !== currentMember.id ? "Salvar ficha do colaborador" : "Salvar meus dados";
  const backAction = isAdmin && member.id !== currentMember.id
    ? `<button class="button" type="button" data-view="team">Voltar à equipe</button>`
    : "";
  const memberNameEditor = isAdmin
    ? `<form class="card member-name-form" data-form="update-member-name" data-member-id="${escapeHtml(member.id)}">
        <div class="field"><label for="member-full-name">Nome completo do colaborador</label><input class="input" id="member-full-name" name="full_name" value="${escapeHtml(member.full_name)}" minlength="2" maxlength="120" required></div>
        <div class="member-name-form-actions"><small>Esta alteração atualiza o nome exibido no sistema e na ficha.</small><button class="button" type="submit">Atualizar nome</button></div>
      </form>`
    : "";
  return `${heading(headingText, "Preencha e mantenha atualizados os dados necessários para sua relação de trabalho.", backAction)}${photoCard}${memberNameEditor}
    <form class="admission-form" data-form="save-employee-profile" data-member-id="${escapeHtml(member.id)}">
      <section class="card admission-identity"><strong>${escapeHtml(member.full_name)}</strong><span>${escapeHtml(member.email)}</span><small>${isAdmin ? "O e-mail de acesso é gerenciado pelo vínculo da empresa." : "O nome e o e-mail de acesso são gerenciados pela administração."}</small></section>
      ${profileCards}
      <div class="admission-form-actions">${authFeedback()}<button class="button primary" type="submit">${submitLabel}</button></div>
    </form>
    <section class="card admission-card compensation-card"><div class="card-heading"><div><h2>Remuneração e dados para pagamento</h2><p>Informações financeiras privadas: apenas você e os administradores da empresa podem consultar. Somente administradores podem editar.</p></div></div>
      ${isAdmin ? `<form class="form-grid" data-form="save-employee-compensation" data-member-id="${escapeHtml(member.id)}">${financeFields}<div class="admission-form-actions">${authFeedback()}<button class="button primary" type="submit">Salvar dados financeiros</button></div></form>` : `<div class="form-grid">${financeFields}</div><p class="photo-help">Para corrigir remuneração ou conta de recebimento, solicite a um administrador.</p>`}
    </section>`;
}

function scheduleFormFields(schedule?: Schedule): string {
  const prefix = schedule ? `edit-schedule-${schedule.id}` : "schedule";
  const isCycle = Boolean(schedule?.cycle_work_days);
  const cycleStart = schedule?.cycle_start_date
    ?? localDateKey(new Date(), state.company?.timezone ?? "America/Sao_Paulo");
  return `<div class="form-grid">
      <div class="field"><label for="${prefix}-name">Nome</label><input class="input" id="${prefix}-name" name="name" minlength="2" maxlength="80" value="${escapeHtml(schedule?.name ?? "")}" required></div>
      <div class="field"><label for="${prefix}-break">Intervalo (minutos)</label><input class="input" id="${prefix}-break" name="break_duration_minutes" type="number" min="0" max="300" value="${schedule?.break_duration_minutes ?? 60}" required></div>
      <div class="field"><label for="${prefix}-start">Entrada prevista</label><input class="input" id="${prefix}-start" name="start_time" type="time" value="${escapeHtml(schedule?.start_time.slice(0, 5) ?? "09:00")}" required></div>
      <div class="field"><label for="${prefix}-duration">Duração da jornada (horas)</label><input class="input" id="${prefix}-duration" name="shift_duration_hours" type="number" min="1" max="24" step="0.25" value="${schedule ? schedule.shift_duration_minutes / 60 : 8}" required></div>
    </div>
    <div class="field"><label for="${prefix}-pattern">Modelo da escala</label><select class="select" id="${prefix}-pattern" name="pattern_type" data-schedule-pattern><option value="weekly" ${isCycle ? "" : "selected"}>Dias fixos da semana</option><option value="cycle" ${isCycle ? "selected" : ""}>Ciclo de trabalho e folga</option></select></div>
    <div class="field" data-schedule-weekly ${isCycle ? "hidden" : ""}><label>Dias de trabalho</label><div class="check-days">${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day, index) => `<label class="check-day"><input type="checkbox" name="working_days" value="${index}" ${schedule ? (schedule.working_days.includes(index) ? "checked" : "") : (index > 0 && index < 6 ? "checked" : "")}>${day}</label>`).join("")}</div></div>
    <div class="form-grid" data-schedule-cycle ${isCycle ? "" : "hidden"}>
      <div class="field"><label for="${prefix}-cycle-work">Dias consecutivos de trabalho</label><input class="input" id="${prefix}-cycle-work" name="cycle_work_days" type="number" min="1" max="31" value="${schedule?.cycle_work_days ?? 1}" ${isCycle ? "required" : ""}></div>
      <div class="field"><label for="${prefix}-cycle-rest">Dias consecutivos de folga</label><input class="input" id="${prefix}-cycle-rest" name="cycle_rest_days" type="number" min="1" max="31" value="${schedule?.cycle_rest_days ?? 1}" ${isCycle ? "required" : ""}></div>
      <div class="field"><label for="${prefix}-cycle-start">Primeiro dia trabalhado do ciclo</label><input class="input" id="${prefix}-cycle-start" name="cycle_start_date" type="date" value="${escapeHtml(cycleStart)}" ${isCycle ? "required" : ""}></div>
    </div>
    <p class="photo-help">Exemplo 12x36: duração de 12 horas, 1 dia trabalhado e 1 de folga; informe a data do primeiro plantão. A configuração apenas organiza a escala e não valida sua legalidade.</p>`;
}

function schedulesView(): string {
  const scheduleRows = state.schedules.map((schedule) => {
    const assigned = state.members.filter((member) => member.schedule_id === schedule.id).length;
    const days = schedulePatternLabel(schedule);
    const editForm = state.editingScheduleId === schedule.id
      ? `<tr><td colspan="6"><form class="schedule-edit-form" data-form="update-schedule" data-schedule-id="${escapeHtml(schedule.id)}">${scheduleFormFields(schedule)}<div class="schedule-edit-actions"><button class="button primary" type="submit">Salvar alterações</button><button class="button" type="button" data-action="cancel-schedule-edit">Cancelar</button></div></form></td></tr>`
      : "";
    return `<tr><td><strong>${escapeHtml(schedule.name)}</strong>${schedule.is_active ? "" : `<small class="table-subtext">Arquivada</small>`}</td><td>${escapeHtml(days)}</td><td>${escapeHtml(scheduleEndLabel(schedule))} · ${schedule.shift_duration_minutes / 60}h</td><td>${schedule.break_duration_minutes} min</td><td>${assigned}</td><td><div class="schedule-actions"><button class="button" type="button" data-action="edit-schedule" data-schedule-id="${escapeHtml(schedule.id)}">Editar</button><button class="button ${schedule.is_active ? "" : "subtle"}" type="button" data-action="${schedule.is_active ? "archive-schedule" : "restore-schedule"}" data-schedule-id="${escapeHtml(schedule.id)}">${schedule.is_active ? "Arquivar" : "Reativar"}</button></div></td></tr>${editForm}`;
  }).join("");
  return `${heading("Jornadas", "Cadastre horários reais e vincule-os aos colaboradores.")}
    <section class="card"><div class="card-heading"><div><h2>Nova jornada</h2><p>Os horários serão associados à empresa atual.</p></div></div>
      <form class="form-stack" data-form="create-schedule">
        ${scheduleFormFields()}
        ${authFeedback()}<button class="button primary" type="submit">Salvar jornada</button>
      </form>
    </section>
    <section class="card table-card" style="margin-top:18px"><div class="table-heading"><div><h2>Jornadas cadastradas</h2><p>${state.schedules.filter((schedule) => schedule.is_active).length} ativas · ${state.schedules.filter((schedule) => !schedule.is_active).length} arquivadas</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>NOME</th><th>DIAS</th><th>HORÁRIO</th><th>INTERVALO</th><th>VÍNCULOS</th><th>AÇÕES</th></tr></thead><tbody>${scheduleRows || `<tr><td colspan="6"><div class="empty-state">Ainda não há jornadas. Crie uma acima para vinculá-la à equipe.</div></td></tr>`}</tbody></table></div>
    </section>`;
}

function reportsView(): string {
  const active = state.members.filter((member) => member.status === "active");
  const todayKey = localDateKey(new Date(), state.company!.timezone);
  const todayEvents = state.events.filter((event) => event.work_date === todayKey);
  const minutes = active.reduce((sum, member) => sum + workedMinutes(todayEvents.filter((event) => event.member_id === member.id)), 0);
  const rows = active.map((member) => {
    const events = todayEvents.filter((event) => event.member_id === member.id);
    const start = events.find((event) => event.event_type === "entry");
    return `<tr><td><div class="person-cell">${avatarMarkup(member.full_name, member.badgePhotoUrl)}<div><strong>${escapeHtml(member.full_name)}</strong><small>${escapeHtml(member.email)}</small></div></div></td><td>${start ? escapeHtml(timeLabel(start.happened_at, state.company!.timezone)) : "—"}</td><td>${escapeHtml(durationLabel(workedMinutes(events)))}</td><td>${events.length}</td></tr>`;
  }).join("");
  return `${heading("Relatório diário", `Dados reais de ${escapeHtml(dateLabel(state.company!.timezone))}.`)}
    <div class="grid metrics">${metric("Horas trabalhadas", durationLabel(minutes), "Soma dos turnos iniciados hoje", "clock")}${metric("Colaboradores ativos", String(active.length), "Membros ativos da organização", "users", "green")}${metric("Marcações registradas", String(todayEvents.length), "Eventos imutáveis no sistema", "check")}${metric("Convites pendentes", String(state.members.filter((member) => member.status === "invited").length), "Aguardando aceite", "chart", "orange")}</div>
    <section class="card table-card"><div class="table-heading"><div><h2>Detalhamento por colaborador</h2><p>Apurado pelas marcações armazenadas no banco</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>COLABORADOR</th><th>ENTRADA</th><th>HORAS TRABALHADAS</th><th>MARCAÇÕES</th></tr></thead><tbody>${rows || `<tr><td colspan="4"><div class="empty-state">Não há dados para este dia.</div></td></tr>`}</tbody></table></div></section>
    <div class="alert" style="margin-top:16px">Este é um resumo operacional inicial; ainda não substitui espelho de ponto ou relatório trabalhista validado.</div>`;
}

type LightboxInputConfig = {
  label: string;
  placeholder?: string;
  initialValue?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  helperText?: string;
};

type LightboxOptions = {
  title: string;
  eyebrow?: string;
  description: string;
  details?: string;
  tone?: "primary" | "danger" | "warning";
  confirmLabel: string;
  cancelLabel?: string;
  hideCancel?: boolean;
  input?: LightboxInputConfig;
};

let activeLightboxCancel: (() => void) | null = null;

function openLightbox(options: LightboxOptions): Promise<{ confirmed: boolean; value: string }> {
  if (activeLightboxCancel) activeLightboxCancel();
  return new Promise((resolve) => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const tone = options.tone ?? "primary";
    const iconColor = tone === "danger" ? "red" : tone === "warning" ? "orange" : "";
    const iconMarkup = tone === "primary" ? icon.shield : icon.alert;
    const confirmClass = tone === "danger" ? "danger" : "primary";

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop lightbox-backdrop";
    backdrop.setAttribute("role", "presentation");
    backdrop.innerHTML = `<section class="lightbox-modal card" role="dialog" aria-modal="true" aria-labelledby="lightbox-title" aria-describedby="lightbox-description">
      <div class="lightbox-header">
        <div class="lightbox-title-group">
          <span class="metric-icon ${iconColor}" aria-hidden="true">${iconMarkup}</span>
          <div>
            ${options.eyebrow ? `<div class="eyebrow lightbox-eyebrow">${escapeHtml(options.eyebrow)}</div>` : ""}
            <h2 id="lightbox-title">${escapeHtml(options.title)}</h2>
          </div>
        </div>
        <button class="icon-button lightbox-close" type="button" aria-label="Fechar janela" data-lightbox-close>${icon.close}</button>
      </div>
      <div class="lightbox-body">
        <p class="lightbox-description" id="lightbox-description">${escapeHtml(options.description)}</p>
        ${options.details ? `<div class="lightbox-details">${escapeHtml(options.details)}</div>` : ""}
        ${options.input ? `<div class="field lightbox-field">
          <label for="lightbox-input">${escapeHtml(options.input.label)}</label>
          <textarea class="input lightbox-textarea" id="lightbox-input" rows="3" ${options.input.maxLength ? `maxlength="${options.input.maxLength}"` : ""} placeholder="${escapeHtml(options.input.placeholder ?? "")}">${escapeHtml(options.input.initialValue ?? "")}</textarea>
          ${options.input.helperText ? `<small class="lightbox-helper">${escapeHtml(options.input.helperText)}</small>` : ""}
          <p class="lightbox-error" id="lightbox-error" role="alert" hidden></p>
        </div>` : ""}
      </div>
      <div class="lightbox-actions">
        ${options.hideCancel ? "" : `<button class="button" type="button" data-lightbox-cancel>${escapeHtml(options.cancelLabel ?? "Cancelar")}</button>`}
        <button class="button ${confirmClass}" type="button" data-lightbox-confirm>${escapeHtml(options.confirmLabel)}</button>
      </div>
    </section>`;

    document.body.appendChild(backdrop);

    const dialog = backdrop.querySelector<HTMLElement>(".lightbox-modal")!;
    const textarea = backdrop.querySelector<HTMLTextAreaElement>("#lightbox-input");
    const errorEl = backdrop.querySelector<HTMLElement>("#lightbox-error");
    const confirmBtn = backdrop.querySelector<HTMLButtonElement>("[data-lightbox-confirm]")!;
    const cancelBtn = backdrop.querySelector<HTMLButtonElement>("[data-lightbox-cancel]");
    const closeBtn = backdrop.querySelector<HTMLButtonElement>("[data-lightbox-close]")!;

    let settled = false;
    const finish = (confirmed: boolean, value = "") => {
      if (settled) return;
      settled = true;
      activeLightboxCancel = null;
      document.removeEventListener("keydown", onKeyDown, true);
      backdrop.remove();
      previousFocus?.focus({ preventScroll: true });
      resolve({ confirmed, value });
    };

    activeLightboxCancel = () => finish(false);

    const tryConfirm = () => {
      if (!options.input || !textarea) {
        finish(true);
        return;
      }
      const trimmed = textarea.value.trim();
      const minLen = options.input.minLength ?? (options.input.required ? 1 : 0);
      const maxLen = options.input.maxLength ?? 500;
      if ((options.input.required || trimmed.length > 0) && trimmed.length < minLen) {
        if (errorEl) {
          errorEl.textContent = minLen > 1
            ? `Informe pelo menos ${minLen} caracteres.`
            : "Preencha este campo para continuar.";
          errorEl.hidden = false;
        }
        textarea.focus();
        return;
      }
      if (trimmed.length > maxLen) {
        if (errorEl) {
          errorEl.textContent = `O texto deve ter no máximo ${maxLen} caracteres.`;
          errorEl.hidden = false;
        }
        textarea.focus();
        return;
      }
      finish(true, trimmed);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
        return;
      }
      if (event.key === "Enter" && textarea && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        tryConfirm();
        return;
      }
      if (event.key === "Tab") {
        const focusable = Array.from(
          dialog.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'),
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    textarea?.addEventListener("input", () => {
      if (errorEl && !errorEl.hidden) errorEl.hidden = true;
    });
    confirmBtn.addEventListener("click", tryConfirm);
    cancelBtn?.addEventListener("click", () => finish(false));
    closeBtn.addEventListener("click", () => finish(false));

    let pointerStartedOnBackdrop = false;
    backdrop.addEventListener("pointerdown", (event) => {
      pointerStartedOnBackdrop = event.target === backdrop;
    });
    backdrop.addEventListener("click", (event) => {
      if (pointerStartedOnBackdrop && event.target === backdrop) finish(false);
      pointerStartedOnBackdrop = false;
    });

    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    } else if (tone === "danger" && cancelBtn) {
      cancelBtn.focus();
    } else {
      confirmBtn.focus();
    }
  });
}

async function confirmLightbox(options: Omit<LightboxOptions, "input">): Promise<boolean> {
  const result = await openLightbox(options);
  return result.confirmed;
}

async function promptLightbox(
  options: LightboxOptions & { input: LightboxInputConfig },
): Promise<string | null> {
  const result = await openLightbox(options);
  return result.confirmed ? result.value : null;
}

async function copyTextToClipboard(value: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below
    }
  }
  const helper = document.createElement("textarea");
  helper.value = value;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.appendChild(helper);
  helper.select();
  const copied = document.execCommand("copy");
  helper.remove();
  return copied;
}

function whatsappView(): string {
  const link = state.whatsappLinkStatus;
  const linkedPhone = link?.phone_number
    ? `${link.phone_number.slice(0, -4).replace(/\d/g, "•")}${link.phone_number.slice(-4)}`
    : "";
  const statusPill = state.whatsappLinkBusy
    ? pill("Verificando", "orange")
    : link?.linked ? pill("Número vinculado", "green") : pill("Número não vinculado", "orange");
  const commandText = state.whatsappLinkCode ? `VINCULAR ${state.whatsappLinkCode.code}` : "";
  const expiresLabel = state.whatsappLinkCode
    ? new Date(state.whatsappLinkCode.expires_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : "";
  const waDirectUrl = state.whatsappLinkCode && link?.whatsapp_number
    ? `https://wa.me/${encodeURIComponent(link.whatsapp_number.replace(/\D/g, ""))}?text=${encodeURIComponent(commandText)}`
    : "";
  const linkCode = state.whatsappLinkCode
    ? `<div class="whatsapp-code-panel" role="region" aria-label="Código temporário de vinculação">
        <div class="whatsapp-code-header">
          <span class="whatsapp-code-eyebrow">Código temporário de vínculo</span>
          <span class="pill green">Expira às ${escapeHtml(expiresLabel)}</span>
        </div>
        <div class="whatsapp-code-box">
          <code class="whatsapp-link-code" id="whatsapp-link-command">${escapeHtml(commandText)}</code>
          <div class="whatsapp-code-actions">
            <button class="button subtle whatsapp-copy-btn" type="button" data-action="copy-whatsapp-code">${icon.copy}<span>Copiar comando</span></button>
            ${waDirectUrl ? `<a class="button primary whatsapp-open-link" href="${escapeHtml(waDirectUrl)}" target="_blank" rel="noopener noreferrer">${icon.phone}<span>Abrir no WhatsApp</span></a>` : ""}
          </div>
        </div>
        <p class="whatsapp-code-hint">Envie este comando exato a partir do número de WhatsApp que você deseja vincular ao GISP Dot.</p>
      </div>`
    : "";
  const destination = link?.whatsapp_number
    ? `<strong>+${escapeHtml(link.whatsapp_number)}</strong>`
    : `<span class="muted">O número oficial aparecerá aqui após a administração conectar a instância e atualizar o status.</span>`;
  return `${heading("Ponto via WhatsApp", "Vincule seu número com segurança e registre as etapas da jornada por mensagem.")}
    <div class="grid">
      <section class="card">
        <div class="card-heading"><div><h2>Vínculo deste acesso</h2><p>O código expira em 10 minutos e só pode ser usado uma vez.</p></div>${statusPill}</div>
        <div class="whatsapp-meta">
          <div class="whatsapp-meta-row">
            <span class="whatsapp-meta-label">Número associado</span>
            <span class="whatsapp-meta-value">${link?.linked ? `<strong>+${escapeHtml(linkedPhone)}</strong>` : "Nenhum número está associado a este acesso."}</span>
          </div>
          <div class="whatsapp-meta-row">
            <span class="whatsapp-meta-label">WhatsApp do GISP Dot</span>
            <span class="whatsapp-meta-value">${destination}</span>
          </div>
        </div>
        ${link?.instance_ready && link.instance_connected ? "" : `<div class="alert whatsapp-instance-alert">A instância global ainda não está pronta ou conectada. A administração precisa conectar o WhatsApp e configurar o webhook antes do vínculo.</div>`}
        ${linkCode}
        <div class="platform-actions whatsapp-card-actions">
          <button class="button primary" type="button" data-action="create-whatsapp-link" ${state.whatsappLinkBusy || !link?.instance_ready || !link.instance_connected ? "disabled" : ""}>${link?.linked ? "Vincular outro número" : "Gerar código de vínculo"}</button>
          ${link?.linked ? `<button class="button danger" type="button" data-action="revoke-whatsapp-link" ${state.whatsappLinkBusy ? "disabled" : ""}>Desvincular número</button>` : ""}
          <button class="button subtle" type="button" data-action="refresh-whatsapp-link" ${state.whatsappLinkBusy ? "disabled" : ""}>Atualizar status</button>
        </div>
      </section>
      <section class="card"><div class="card-heading"><div><h2>Comandos disponíveis</h2><p>Envie uma mensagem direta ao WhatsApp do GISP Dot.</p></div></div>
        <div class="table-wrap"><table class="whatsapp-commands-table"><thead><tr><th>COMANDO</th><th>AÇÃO</th></tr></thead><tbody>
          <tr><td><code>PONTO</code></td><td>Abrir menu interativo com a lista de opções</td></tr>
          <tr><td><code>ENTRADA</code></td><td>Iniciar a jornada</td></tr>
          <tr><td><code>INTERVALO</code></td><td>Iniciar o intervalo</td></tr>
          <tr><td><code>RETORNO</code></td><td>Voltar do intervalo</td></tr>
          <tr><td><code>SAÍDA</code></td><td>Encerrar a jornada</td></tr>
          <tr><td><code>INICIAR HE</code></td><td>Iniciar um bloco separado de horas extras após a saída normal</td></tr>
          <tr><td><code>FIM HE</code></td><td>Encerrar o bloco de horas extras</td></tr>
          <tr><td><code>AJUDA</code></td><td>Listar as opções disponíveis por texto</td></tr>
        </tbody></table></div>
        <p class="platform-note">Para HE contínua, registre a saída ao terminar o turno. Para HE separada, registre SAÍDA, faça o intervalo e use INICIAR HE ao retornar; use FIM HE no encerramento. As marcações seguem a mesma sequência do ponto web. O WhatsApp não envia localização GPS.</p>
      </section>
    </div>`;
}

async function loadWhatsappLinkStatus(): Promise<void> {
  const membership = state.selectedMembership;
  if (!supabase || !membership) return;
  state.whatsappLinkBusy = true;
  renderWorkspace();
  const { data, error } = await supabase.rpc("get_whatsapp_link_status", {
    p_member_id: membership.id,
  });
  state.whatsappLinkBusy = false;
  if (error) {
    console.error("Could not load WhatsApp link status", error);
    state.feedback = errorText(error, "Não foi possível consultar o vínculo do WhatsApp. Aplique a migração de integração.");
    state.feedbackType = "error";
  } else {
    state.whatsappLinkStatus = data as WhatsappLinkStatus;
  }
  renderWorkspace();
}

async function createWhatsappLinkCode(): Promise<void> {
  const membership = state.selectedMembership;
  if (!supabase || !membership || state.whatsappLinkBusy) return;
  state.whatsappLinkBusy = true;
  state.feedback = "";
  renderWorkspace();
  let created = false;
  try {
    const { data, error } = await supabase.rpc("create_whatsapp_link_code", {
      p_member_id: membership.id,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : null;
    if (!row || typeof row.link_code !== "string" || typeof row.expires_at !== "string") {
      throw new Error("O servidor não retornou um código de vínculo válido.");
    }
    state.whatsappLinkCode = { code: row.link_code, expires_at: row.expires_at };
    created = true;
  } catch (error) {
    console.error("Could not create WhatsApp link code", error);
    state.feedback = errorText(error, "Não foi possível gerar o código de vínculo.");
    state.feedbackType = "error";
  } finally {
    state.whatsappLinkBusy = false;
    renderWorkspace();
    if (created) showToast("Código gerado. Copie e envie o comando no WhatsApp.");
  }
}

async function revokeWhatsappLink(): Promise<void> {
  const membership = state.selectedMembership;
  if (!supabase || !membership || state.whatsappLinkBusy) return;
  const confirmed = await confirmLightbox({
    eyebrow: "Ponto via WhatsApp",
    title: "Desvincular este número?",
    description: "Este número deixará de registrar ponto por mensagem neste acesso. Você poderá gerar um novo código e vincular novamente quando quiser.",
    tone: "danger",
    confirmLabel: "Desvincular número",
    cancelLabel: "Cancelar",
  });
  if (!confirmed) return;
  state.whatsappLinkBusy = true;
  state.feedback = "";
  renderWorkspace();
  let revoked = false;
  try {
    const { error } = await supabase.rpc("revoke_whatsapp_link", {
      p_member_id: membership.id,
    });
    if (error) throw error;
    state.whatsappLinkStatus = {
      ...(state.whatsappLinkStatus ?? {
        linked: false,
        phone_number: null,
        whatsapp_number: null,
        instance_ready: false,
        instance_connected: false,
      }),
      linked: false,
      phone_number: null,
    };
    state.whatsappLinkCode = null;
    revoked = true;
  } catch (error) {
    console.error("Could not revoke WhatsApp link", error);
    state.feedback = errorText(error, "Não foi possível desvincular o número.");
    state.feedbackType = "error";
  } finally {
    state.whatsappLinkBusy = false;
    renderWorkspace();
    if (revoked) showToast("Número desvinculado com sucesso.");
  }
}

type TimesheetDay = {
  dateKey: string;
  events: TimesheetPunchEvent[];
  workedMinutes: number;
  overtimeMinutes: number;
  status: string;
  expectedWorkDay: boolean | null;
  anomalies: string[];
};

function timesheetMember(): Membership | undefined {
  if (state.selectedMembership?.role !== "admin") return state.selectedMembership ?? undefined;
  return state.members.find((member) => member.id === state.timesheetMemberId);
}

function timesheetDays(): TimesheetDay[] {
  const member = timesheetMember();
  const timezone = state.company?.timezone;
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(state.timesheetMonth);
  if (!member || !timezone || !monthMatch) return [];
  const year = Number(monthMatch[1]);
  const month = Number(monthMatch[2]);
  const dayCount = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const currentDate = localDateKey(new Date(), timezone);
  const schedule = scheduleFor(member);
  const eventsByDate = new Map<string, TimesheetPunchEvent[]>();
  for (const event of state.timesheetEvents) {
    const dateKey = event.work_date || localDateKey(new Date(event.happened_at), timezone);
    const dayEvents = eventsByDate.get(dateKey) ?? [];
    dayEvents.push(event);
    eventsByDate.set(dateKey, dayEvents);
  }

  return Array.from({ length: dayCount }, (_, index) => {
    const dateKey = `${state.timesheetMonth}-${String(index + 1).padStart(2, "0")}`;
    const events = (eventsByDate.get(dateKey) ?? []).sort((a, b) => a.happened_at.localeCompare(b.happened_at));
    const expectedWorkDay = schedule ? isScheduledWorkDate(dateKey, schedule) : null;
    const anomalies: string[] = [];
    const expectedNext: Record<PunchType, PunchType[]> = {
      entry: ["break_start", "exit"],
      break_start: ["break_end"],
      break_end: ["break_start", "exit"],
      exit: ["entry", "overtime_start"],
      overtime_start: ["overtime_end"],
      overtime_end: ["entry"],
    };
    if (expectedWorkDay && events.length && events[0].event_type !== "entry") {
      anomalies.push("Entrada não registrada");
    }
    for (let i = 1; i < events.length; i += 1) {
      if (!expectedNext[events[i - 1].event_type].includes(events[i].event_type)) {
        if (events[i].event_type === "overtime_end" && events[i - 1].event_type !== "overtime_start") {
          anomalies.push("Início das horas extras não registrado");
        } else if (events[i - 1].event_type === "overtime_start" && events[i].event_type !== "overtime_end") {
          anomalies.push("Saída das horas extras não registrada");
        }
        anomalies.push("Sequência de marcações inconsistente");
        break;
      }
    }
    if (expectedWorkDay === false && events.length) anomalies.push("Marcações em dia sem jornada prevista");
    if (expectedWorkDay && events.length) {
      if (schedule?.break_duration_minutes && !events.some((event) => event.event_type === "break_start")) {
        anomalies.push("Intervalo não registrado");
      }
      if (events.some((event) => event.event_type === "break_start")
        && !events.some((event) => event.event_type === "break_end")) {
        anomalies.push("Retorno do intervalo não registrado");
      }
      if (schedule) {
        const scheduledStart = schedule.start_time.slice(0, 5);
        const scheduledEnd = schedule.end_time.slice(0, 5);
        const actualStart = events.find((event) => event.event_type === "entry");
        const actualEnd = [...events].reverse().find((event) => event.event_type === "exit");
        const localClock = (value: string) => new Intl.DateTimeFormat("en-GB", {
          timeZone: timezone,
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(new Date(value));
        if (actualStart && localClock(actualStart.happened_at) !== scheduledStart) {
          anomalies.push("Entrada diferente da jornada cadastrada (revisar)");
        }
        if (actualEnd && localClock(actualEnd.happened_at) !== scheduledEnd) {
          anomalies.push("Saída diferente da jornada cadastrada (revisar)");
        }
      }
    } else if (expectedWorkDay && !events.length && dateKey < currentDate) {
      anomalies.push("Jornada prevista sem marcações");
    }
    if (
      dateKey < currentDate
      && events.length
      && !["exit", "overtime_end"].includes(events.at(-1)?.event_type ?? "")
      && !anomalies.includes("Saída não registrada")
    ) {
      anomalies.push("Saída não registrada");
    }
    const minutes = workedMinutes(events);
    const extraMinutes = overtimeMinutes(events, schedule, dateKey, timezone);
    const lastEvent = events.at(-1)?.event_type;
    const status = expectedWorkDay === false && !events.length ? "Folga / sem jornada prevista"
      : expectedWorkDay === null && !events.length ? "Jornada não definida"
        : !events.length && dateKey > currentDate ? "Futuro"
          : !events.length && dateKey === currentDate ? "Aguardando registro"
            : !events.length ? "Ponto não registrado"
              : anomalies.length ? "Revisar ajustes"
                : lastEvent === "exit" || lastEvent === "overtime_end" ? "Encerrado"
                  : lastEvent === "overtime_start" ? "Em horas extras"
                  : lastEvent === "break_start" ? "Em intervalo" : "Em andamento";
    return { dateKey, events, workedMinutes: minutes, overtimeMinutes: extraMinutes, status, expectedWorkDay, anomalies };
  });
}

function dateLabelForKey(dateKey: string, timezone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short", day: "2-digit", month: "2-digit", timeZone: timezone,
  }).format(new Date(`${dateKey}T12:00:00Z`));
}

function dateTimeLabel(value: string, timezone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", timeZone: timezone,
  }).format(new Date(value));
}

function localDateTimeInput(value: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

function punchCorrectionForm(event: TimesheetPunchEvent): string {
  return `<details class="correction-details"><summary>Solicitar correção</summary>
    <form class="correction-form" data-form="propose-punch-correction" data-event-id="${escapeHtml(event.id)}">
      <div class="field"><label>Tipo correto</label><select class="select" name="event_type" required>
        <option value="entry" ${event.event_type === "entry" ? "selected" : ""}>Entrada</option>
        <option value="break_start" ${event.event_type === "break_start" ? "selected" : ""}>Início do intervalo</option>
        <option value="break_end" ${event.event_type === "break_end" ? "selected" : ""}>Retorno do intervalo</option>
        <option value="exit" ${event.event_type === "exit" ? "selected" : ""}>Saída</option>
        <option value="overtime_start" ${event.event_type === "overtime_start" ? "selected" : ""}>Início das horas extras</option>
        <option value="overtime_end" ${event.event_type === "overtime_end" ? "selected" : ""}>Saída das horas extras</option>
      </select></div>
      <div class="field"><label>Data e horário corretos</label><input class="input" type="datetime-local" name="local_happened_at" value="${escapeHtml(localDateTimeInput(event.happened_at, state.company!.timezone))}" required></div>
      <div class="field"><label>Motivo da correção</label><textarea class="input" name="reason" minlength="5" maxlength="500" required></textarea></div>
      <button class="button subtle" type="submit">Enviar para aceite do colaborador</button>
    </form>
  </details>`;
}

function missingPunchForm(dateKey: string): string {
  const defaultTime = "09:00";
  return `<details class="correction-details"><summary>Propor marcação ausente</summary>
    <form class="correction-form" data-form="propose-missing-punch" data-work-date="${escapeHtml(dateKey)}">
      <div class="field"><label>Marcação que faltou</label><select class="select" name="event_type" required>
        <option value="entry">Entrada</option>
        <option value="break_start">Início do intervalo</option>
        <option value="break_end">Retorno do intervalo</option>
        <option value="exit">Saída</option>
        <option value="overtime_start">Início das horas extras</option>
        <option value="overtime_end">Saída das horas extras</option>
      </select></div>
      <div class="field"><label>Data e horário</label><input class="input" type="datetime-local" name="local_happened_at" value="${escapeHtml(`${dateKey}T${defaultTime}`)}" required></div>
      <div class="field"><label>Motivo da proposta</label><textarea class="input" name="reason" minlength="5" maxlength="500" required></textarea></div>
      <button class="button subtle" type="submit">Enviar para aceite do colaborador</button>
    </form>
  </details>`;
}

const adjustmentLabels: Record<AttendanceAdjustmentType, string> = {
  absence_justified: "Abono / ausência justificada",
  absence_unjustified: "Ausência injustificada",
  absence_agreed: "Ausência acordada",
  paid_leave: "Licença remunerada",
  overtime: "Horas extras (lançamento manual)",
  bank_credit: "Crédito de banco de horas",
  bank_debit: "Débito de banco de horas",
  system_failure: "Falha de sistema",
  other: "Outro ajuste",
};

function attendanceAdjustmentForm(day: PunchDayAssessment): string {
  return `<details class="correction-details"><summary>Novo lançamento manual</summary>
    <form class="correction-form" data-form="propose-attendance-adjustment" data-work-date="${escapeHtml(day.dateKey)}">
      <div class="field"><label>Tipo de lançamento</label><select class="select" name="adjustment_type" required>
        ${Object.entries(adjustmentLabels).map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`).join("")}
      </select></div>
      <div class="field"><label>Duração (minutos)</label><input class="input" type="number" name="minutes" min="1" max="1440" step="1" required></div>
      <div class="field"><label>Justificativa</label><textarea class="input" name="reason" minlength="5" maxlength="500" required></textarea></div>
      <button class="button subtle" type="submit">Enviar para aceite do colaborador</button>
      <small>Este lançamento é manual e não calcula automaticamente horas extras nem saldo do banco.</small>
    </form>
  </details>`;
}

function timesheetCorrectionsView(member: Membership): string {
  const corrections = state.timesheetCorrections;
  const adjustments = state.attendanceAdjustments;
  if (!corrections.length && !adjustments.length) return "";
  const isEmployee = member.user_id === state.user?.id;
  const statusLabels = {
    pending: ["Aguardando aceite", "orange"],
    accepted: ["Aceita", "green"],
    rejected: ["Rejeitada", "red"],
  } as const;
  const correctionRows = corrections.map((correction) => {
    const [status, color] = statusLabels[correction.status];
    const changedAt = correction.punch_event_id && correction.original_event_type && correction.original_happened_at
      ? `${eventName(correction.original_event_type)} ${dateTimeLabel(correction.original_happened_at, state.company!.timezone)} → ${eventName(correction.proposed_event_type)} ${dateTimeLabel(correction.proposed_happened_at, state.company!.timezone)}`
      : `Marcação ausente → ${eventName(correction.proposed_event_type)} ${dateTimeLabel(correction.proposed_happened_at, state.company!.timezone)}`;
    const decisionActions = isEmployee && correction.status === "pending" && correction.proposed_by !== state.user?.id
      ? `<div class="correction-decisions"><button class="button primary" type="button" data-correction-decision="accepted" data-correction-id="${escapeHtml(correction.id)}">Aceitar alteração</button><button class="button" type="button" data-correction-decision="rejected" data-correction-id="${escapeHtml(correction.id)}">Rejeitar</button></div>`
      : isEmployee && correction.status === "pending"
        ? `<small>Outra pessoa administradora deve registrar esta proposta para que você possa analisá-la.</small>`
        : "";
    return `<article class="correction-item"><div class="correction-item-heading"><strong>${escapeHtml(changedAt)}</strong>${pill(status, color)}</div><p>${escapeHtml(correction.reason)}</p>${correction.employee_response ? `<small>Resposta: ${escapeHtml(correction.employee_response)}</small>` : ""}${decisionActions}</article>`;
  }).join("");
  const adjustmentRows = adjustments.map((adjustment) => {
    const [status, color] = statusLabels[adjustment.status];
    const decisionActions = isEmployee && adjustment.status === "pending" && adjustment.proposed_by !== state.user?.id
      ? `<div class="correction-decisions"><button class="button primary" type="button" data-adjustment-decision="accepted" data-adjustment-id="${escapeHtml(adjustment.id)}">Aceitar lançamento</button><button class="button" type="button" data-adjustment-decision="rejected" data-adjustment-id="${escapeHtml(adjustment.id)}">Rejeitar</button></div>`
      : isEmployee && adjustment.status === "pending"
        ? `<small>Outra pessoa administradora deve registrar este lançamento para que você possa analisá-lo.</small>`
        : "";
    return `<article class="correction-item"><div class="correction-item-heading"><strong>${escapeHtml(dateLabelForKey(adjustment.work_date, state.company!.timezone))} · ${escapeHtml(adjustmentLabels[adjustment.adjustment_type])} · ${escapeHtml(durationLabel(adjustment.minutes))}</strong>${pill(status, color)}</div><p>${escapeHtml(adjustment.reason)}</p>${adjustment.employee_response ? `<small>Resposta: ${escapeHtml(adjustment.employee_response)}</small>` : ""}${decisionActions}</article>`;
  }).join("");
  return `<section class="card correction-review"><div class="card-heading"><div><h2>Propostas e decisões</h2><p>Correções e lançamentos só passam a valer após o aceite do colaborador. As marcações originais permanecem preservadas.</p></div></div>${correctionRows}${adjustmentRows}</section>`;
}

function timesheetSignatureView(member: Membership): string {
  const latest = [...state.timesheetSignatures].sort((a, b) => b.signed_at.localeCompare(a.signed_at))[0];
  const current = Boolean(latest && latest.content_hash === state.timesheetFingerprint);
  const isOwnAccount = member.user_id === state.user?.id;
  const currentMonth = localDateKey(new Date(), state.company!.timezone).slice(0, 7);
  const isClosedMonth = state.timesheetMonth < currentMonth;
  const hasPendingCorrections = state.timesheetCorrections.some((correction) => correction.status === "pending")
    || state.attendanceAdjustments.some((adjustment) => adjustment.status === "pending");
  const status = current
    ? `<span class="pill green">Espelho aceito</span><p>Confirmado em ${escapeHtml(new Date(latest.signed_at).toISOString().replace("T", " ").replace("Z", " UTC"))}. O registro está vinculado ao conteúdo desta versão.</p><small>Versão: SHA-256 ${escapeHtml(latest.content_hash)}</small>${signatureEvidence(latest, member)}`
    : latest
      ? `<span class="pill orange">Espelho atualizado após o aceite</span><p>Última confirmação em ${escapeHtml(new Date(latest.signed_at).toISOString().replace("T", " ").replace("Z", " UTC"))}. Revise a versão atual para registrar um novo aceite.</p><small>Versão anterior: SHA-256 ${escapeHtml(latest.content_hash)}</small>${signatureEvidence(latest, member)}`
      : `<span class="pill gray">Aguardando aceite</span><p>O aceite ficará vinculado à conta autenticada, à data/hora e à versão do relatório.</p>`;
  const signButton = isOwnAccount && isClosedMonth && hasPendingCorrections
    ? `<p class="photo-help">Resolva as propostas pendentes em Ocorrências antes de aceitar o espelho.</p>`
    : isOwnAccount && isClosedMonth && !current
    ? `<div class="signature-actions"><button class="button primary" type="button" data-action="sign-timesheet" data-with-location="true">Assinar com localização (opcional)</button><button class="button" type="button" data-action="sign-timesheet" data-with-location="false">Assinar sem localização</button></div><p class="photo-help">Será registrado o horário do servidor, IP recebido pela plataforma, navegador, hash do espelho e sua confirmação expressa. A localização é opcional.</p>`
    : isOwnAccount && !isClosedMonth && !current
      ? `<p class="photo-help">O aceite fica disponível após o encerramento do mês.</p>`
      : "";
  return `<section class="card timesheet-signature"><div class="card-heading"><div><h2>Assinatura eletrônica do espelho</h2><p>Registro eletrônico auditável; não é assinatura qualificada ICP-Brasil e não garante, por si só, validade em qualquer disputa.</p></div></div><div class="signature-status">${status}</div>${signButton}</section>`;
}

function signatureEvidence(signature: TimesheetSignature, member: Membership): string {
  const location = signature.location_status === "captured"
    ? `Capturada pelo navegador: ${signature.latitude?.toFixed(6)}, ${signature.longitude?.toFixed(6)} (precisão estimada ±${Math.round(signature.accuracy_meters ?? 0)} m)`
    : signature.location_status === "legacy"
      ? "Localização não registrada neste aceite anterior"
      : signature.location_status === "denied"
        ? "Permissão de localização negada"
        : signature.location_status === "unavailable"
          ? "Localização indisponível neste dispositivo"
          : "Localização não solicitada";
  return `<div class="signature-evidence"><strong>Registro de evidências</strong><span>Colaborador: ${escapeHtml(member.full_name)} · Conta autenticada: ${escapeHtml(signature.signed_by)}</span><span>Endereço IP recebido pela plataforma: ${escapeHtml(signature.capture_ip ?? "não informado pela plataforma")}</span><span>Navegador/dispositivo: ${escapeHtml(signature.user_agent ?? "não informado")}</span><span>Localização: ${escapeHtml(location)}</span><span>Método: ${signature.signature_method === "authenticated_acceptance" ? "confirmação autenticada" : "aceite anterior (método legado)"}</span></div>`;
}

function timesheetView(): string {
  const isAdmin = state.selectedMembership?.role === "admin";
  if (!state.timesheetMonth && state.company) {
    state.timesheetMonth = localDateKey(new Date(), state.company.timezone).slice(0, 7);
  }
  const member = timesheetMember();
  const days = timesheetDays();
  const filter = timesheetFilters(member, isAdmin, true);
  const report = !member
    ? `<div class="card empty-state"><strong>Selecione um colaborador</strong><p>Escolha uma pessoa para consultar o espelho mensal individual.</p></div>`
    : state.timesheetLoading
      ? `<div class="card loading-screen"><div><div class="spinner"></div>Carregando marcações do mês...</div></div>`
      : state.timesheetError
        ? `<div class="alert error">${escapeHtml(state.timesheetError)}</div>`
        : `<section class="card timesheet-report" id="timesheet-report">
          <div class="timesheet-report-heading"><div class="brand-name">GISP <span>Dot</span></div><div><h2>Espelho mensal de ponto</h2><p>${escapeHtml(state.company?.name ?? "")} · ${escapeHtml(member.full_name)} · ${escapeHtml(state.timesheetMonth)}</p></div></div>
          <div class="table-wrap timesheet-table-wrap"><table class="timesheet-table"><thead><tr><th>DATA DO TURNO</th><th>ENTRADA</th><th>INTERVALO</th><th>RETORNO</th><th>SAÍDA</th><th>INÍCIO HE</th><th>SAÍDA HE</th><th>TEMPO APURADO</th><th>HE PARA REVISÃO</th><th>SITUAÇÃO</th></tr></thead><tbody>${days.map((day) => {
            const times = (type: PunchType) => day.events.filter((event) => event.event_type === type)
              .map((event) => timeLabel(event.happened_at, state.company!.timezone)).join(" · ") || "—";
            const statusColor = day.anomalies.length ? "orange" : day.status.includes("Folga") ? "gray" : "green";
            return `<tr><td>${escapeHtml(dateLabelForKey(day.dateKey, state.company!.timezone))}</td><td>${escapeHtml(times("entry"))}</td><td>${escapeHtml(times("break_start"))}</td><td>${escapeHtml(times("break_end"))}</td><td>${escapeHtml(times("exit"))}</td><td>${escapeHtml(times("overtime_start"))}</td><td>${escapeHtml(times("overtime_end"))}</td><td>${day.workedMinutes ? escapeHtml(durationLabel(day.workedMinutes)) : "—"}</td><td>${day.overtimeMinutes ? escapeHtml(durationLabel(day.overtimeMinutes)) : "—"}</td><td>${pill(day.status, statusColor)}</td></tr>`;
          }).join("")}</tbody></table></div>
          ${state.attendanceAdjustments.some((adjustment) => adjustment.status === "accepted") ? `<section class="accepted-adjustments"><h3>Lançamentos aceitos</h3>${state.attendanceAdjustments.filter((adjustment) => adjustment.status === "accepted").map((adjustment) => `<div class="adjustment-event"><span>${escapeHtml(dateLabelForKey(adjustment.work_date, state.company!.timezone))} · ${escapeHtml(adjustmentLabels[adjustment.adjustment_type])} · ${escapeHtml(durationLabel(adjustment.minutes))}</span><small>${escapeHtml(adjustment.reason)}</small></div>`).join("")}</section>` : ""}
          <p class="timesheet-disclaimer">“HE para revisão” é uma apuração operacional de minutos, não calcula adicional, pagamento ou saldo legal. Valide regras aplicáveis com a assessoria de RH/jurídica. O aceite eletrônico simples não equivale a assinatura certificada nem substitui documento trabalhista validado.</p>
        </section>`;
  return `${heading("Espelho de ponto", "Consulte os horários do mês e o aceite do espelho.")}${filter}${state.timesheetError && !member ? `<div class="alert error">${escapeHtml(state.timesheetError)}</div>` : ""}${report}${member && !state.timesheetLoading && !state.timesheetError ? timesheetCorrectionsView(member) : ""}${member && !state.timesheetLoading && !state.timesheetError && (member.user_id === state.user?.id || isAdmin) ? timesheetSignatureView(member) : ""}`;
}

function timesheetFilters(member: Membership | undefined, isAdmin: boolean, includeExport: boolean): string {
  const employeeOptions = state.members.filter((item) => item.status === "active").map((item) =>
    `<option value="${escapeHtml(item.id)}" ${item.id === state.timesheetMemberId ? "selected" : ""}>${escapeHtml(item.full_name)}${item.role === "admin" ? " (Administração)" : ""}</option>`,
  ).join("");
  return `<section class="card timesheet-filters">
    <div class="field"><label for="timesheet-month">Mês de referência</label><input class="input" id="timesheet-month" type="month" value="${escapeHtml(state.timesheetMonth)}" data-action="timesheet-month"></div>
    ${isAdmin ? `<div class="field"><label for="timesheet-member">Colaborador</label><select class="select" id="timesheet-member" data-action="timesheet-member"><option value="">Selecione um colaborador</option>${employeeOptions}</select></div>` : `<div class="field"><label>Colaborador</label><div class="input timesheet-employee">${escapeHtml(state.selectedMembership?.full_name ?? "")}</div></div>`}
    ${includeExport ? `<div class="timesheet-actions"><button class="button" type="button" data-action="print-timesheet" ${member ? "" : "disabled"}>Imprimir / salvar PDF</button><button class="button subtle" type="button" data-action="download-timesheet" ${member ? "" : "disabled"}>Baixar CSV</button></div>` : ""}
  </section>`;
}

function adjustmentsView(): string {
  const isAdmin = state.selectedMembership?.role === "admin";
  if (!state.timesheetMonth && state.company) {
    state.timesheetMonth = localDateKey(new Date(), state.company.timezone).slice(0, 7);
  }
  const member = timesheetMember();
  const filter = timesheetFilters(member, isAdmin, false);
  const days = timesheetDays();
  const content = !member
    ? `<div class="card empty-state"><strong>Selecione um colaborador</strong><p>Escolha uma pessoa para revisar o mês.</p></div>`
    : state.timesheetLoading
      ? `<div class="card loading-screen"><div><div class="spinner"></div>Carregando ajustes do mês...</div></div>`
      : state.timesheetError
        ? `<div class="alert error">${escapeHtml(state.timesheetError)}</div>`
        : `<section class="adjustment-day-list">${days.map((day) => {
          const adjustments = state.attendanceAdjustments.filter((item) => item.work_date === day.dateKey);
          const needsMissingPunch = day.anomalies.some((anomaly) => anomaly.includes("não registrada") || anomaly.includes("sem marcações"))
            && !state.timesheetCorrections.some((item) => !item.punch_event_id
              && item.status === "pending"
              && item.work_date === day.dateKey);
          const eventItems = day.events.map((event) => `<div class="adjustment-event"><span><strong>${escapeHtml(eventName(event.event_type))}</strong> · ${escapeHtml(timeLabel(event.happened_at, state.company!.timezone))}${event.correction_id ? " · corrigido após aceite" : ""}${selfieLink(event)}</span>${isAdmin && event.original_happened_at && !state.timesheetCorrections.some((item) => item.punch_event_id === event.id && item.status === "pending") ? punchCorrectionForm(event) : ""}</div>`).join("");
          const anomalyList = day.anomalies.length
            ? `<ul class="anomaly-list">${day.anomalies.map((anomaly) => `<li>${escapeHtml(anomaly)}</li>`).join("")}</ul>`
            : "";
          const adjustmentItems = adjustments.map((item) => {
            const [label, color]: [string, "green" | "orange" | "red"] = item.status === "accepted"
              ? ["Aceito", "green"]
              : item.status === "rejected" ? ["Rejeitado", "red"] : ["Aguardando aceite", "orange"];
            return `<div class="adjustment-event"><span><strong>${escapeHtml(adjustmentLabels[item.adjustment_type])}</strong> · ${escapeHtml(durationLabel(item.minutes))} · ${escapeHtml(item.reason)}</span>${pill(label, color)}</div>`;
          }).join("");
          return `<article class="card adjustment-day"><div class="adjustment-day-heading"><div><h2>${escapeHtml(dateLabelForKey(day.dateKey, state.company!.timezone))}</h2><span class="pill ${day.anomalies.length ? "orange" : day.status.includes("Folga") ? "gray" : "green"}">${escapeHtml(day.status)}</span></div>${isAdmin ? `<div class="adjustment-tools">${needsMissingPunch ? missingPunchForm(day.dateKey) : ""}${day.expectedWorkDay === false ? "" : attendanceAdjustmentForm(day)}</div>` : ""}</div>${anomalyList}<div class="adjustment-events">${eventItems || `<p class="photo-help">${day.status.includes("Folga") ? "Não havia jornada prevista neste dia." : "Nenhuma marcação registrada."}</p>`}${adjustmentItems}</div></article>`;
        }).join("")}</section>`;
  return `${heading("Ocorrências", "Revise faltas e sequências incompletas. Correções e lançamentos precisam do aceite do colaborador.")}${filter}${content}${member && !state.timesheetLoading && !state.timesheetError ? timesheetCorrectionsView(member) : ""}`;
}

async function loadTimesheet(): Promise<void> {
  if (!supabase || !state.company || state.company.status !== "active") return;
  if (!state.timesheetMonth) {
    state.timesheetMonth = localDateKey(new Date(), state.company.timezone).slice(0, 7);
  }
  if (state.selectedMembership?.role === "admin" && !state.timesheetMemberId) {
    state.timesheetEvents = [];
    state.timesheetCorrections = [];
    state.attendanceAdjustments = [];
    state.attendanceAdjustments = [];
    state.timesheetSignatures = [];
    state.timesheetFingerprint = "";
    state.timesheetLoading = false;
    state.timesheetError = "";
    renderWorkspace();
    return;
  }
  const member = timesheetMember();
  const range = monthRange(state.timesheetMonth, state.company.timezone);
  if (!member || !range) {
    state.timesheetEvents = [];
    state.timesheetCorrections = [];
    state.attendanceAdjustments = [];
    state.attendanceAdjustments = [];
    state.timesheetSignatures = [];
    state.timesheetFingerprint = "";
    state.timesheetLoading = false;
    state.timesheetError = "Selecione um mês e colaborador válidos.";
    renderWorkspace();
    return;
  }
  state.timesheetLoading = true;
  state.timesheetError = "";
  renderWorkspace();
  const [start, end] = range;
  const monthStart = `${state.timesheetMonth}-01`;
  const monthEnd = new Date(Date.UTC(
    Number(state.timesheetMonth.slice(0, 4)),
    Number(state.timesheetMonth.slice(5, 7)),
    1,
  )).toISOString().slice(0, 10);
  const eventStart = new Date(new Date(start).getTime() - 36 * 60 * 60_000).toISOString();
  const eventEnd = new Date(new Date(end).getTime() + 36 * 60 * 60_000).toISOString();
  const [eventsResult, correctionsResult, adjustmentsResult, signaturesResult, fingerprintResult] = await Promise.all([
    supabase.rpc("get_effective_punch_events_with_work_date", {
      p_company_id: state.company.id,
      p_member_id: member.id,
      p_start: eventStart,
      p_end: eventEnd,
    }),
    supabase.from("punch_corrections")
      .select("id,company_id,member_id,punch_event_id,work_date,original_event_type,original_happened_at,proposed_event_type,proposed_happened_at,reason,status,proposed_by,created_at,decided_at,employee_response")
      .eq("company_id", state.company.id)
      .eq("member_id", member.id)
      .gte("work_date", monthStart)
      .lt("work_date", monthEnd)
      .order("created_at", { ascending: false }),
    supabase.from("attendance_adjustments")
      .select("id,company_id,member_id,work_date,adjustment_type,minutes,reason,status,proposed_by,created_at,decided_at,employee_response")
      .eq("company_id", state.company.id)
      .eq("member_id", member.id)
      .gte("work_date", monthStart)
      .lt("work_date", monthEnd)
      .order("work_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("timesheet_signatures")
      .select("id,member_id,month_start,content_hash,signed_at,signed_by,signature_method,capture_ip,user_agent,location_status,latitude,longitude,accuracy_meters,consent_version")
      .eq("company_id", state.company.id)
      .eq("member_id", member.id)
      .eq("month_start", monthStart)
      .order("signed_at", { ascending: false }),
    supabase.rpc("get_timesheet_fingerprint", { p_member_id: member.id, p_month_start: monthStart }),
  ]);
  state.timesheetLoading = false;
  const error = eventsResult.error ?? correctionsResult.error ?? adjustmentsResult.error ?? signaturesResult.error ?? fingerprintResult.error;
  if (error) {
    console.error("Could not load monthly timesheet data", error);
    state.timesheetError = "Não foi possível carregar o espelho de ponto deste mês.";
  } else {
    state.timesheetEvents = (eventsResult.data ?? []) as TimesheetPunchEvent[];
    state.timesheetCorrections = correctionsResult.data as PunchCorrection[];
    state.attendanceAdjustments = adjustmentsResult.data as AttendanceAdjustment[];
    state.timesheetSignatures = signaturesResult.data as TimesheetSignature[];
    state.timesheetFingerprint = fingerprintResult.data as string;
    await loadPunchSelfieUrls(state.timesheetEvents);
  }
  renderWorkspace();
}

function csvCell(value: string): string {
  const safeValue = /^[=+\-@]/.test(value.trim()) ? `'${value}` : value;
  return `"${safeValue.replaceAll('"', '""')}"`;
}

function downloadTimesheetCsv(): void {
  const member = timesheetMember();
  if (!member || state.timesheetLoading || state.timesheetError) return;
  const days = timesheetDays();
  const lines = [
    ["Data do turno", "Colaborador", "Entrada", "Intervalo", "Retorno", "Saída", "Início HE", "Saída HE", "Tempo apurado", "HE para revisão", "Situação", "Lançamentos manuais aceitos"],
    ...days.map((day) => [
      dateLabelForKey(day.dateKey, state.company!.timezone),
      member.full_name,
      ...(["entry", "break_start", "break_end", "exit", "overtime_start", "overtime_end"] as const).map((type) =>
        day.events.filter((event) => event.event_type === type)
          .map((event) => timeLabel(event.happened_at, state.company!.timezone)).join(" | ")),
      day.events.length ? durationLabel(day.workedMinutes) : "",
      day.overtimeMinutes ? durationLabel(day.overtimeMinutes) : "",
      day.status,
      state.attendanceAdjustments.filter((adjustment) => adjustment.work_date === day.dateKey && adjustment.status === "accepted")
        .map((adjustment) => `${adjustmentLabels[adjustment.adjustment_type]}: ${durationLabel(adjustment.minutes)} (${adjustment.reason})`)
        .join(" | "),
    ]),
  ];
  const csv = `\uFEFF${lines.map((line) => line.map(csvCell).join(";")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  const safeName = member.full_name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  anchor.href = url;
  anchor.download = `espelho-ponto-${safeName}-${state.timesheetMonth}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function metaWhatsAppCard(): string {
  const config = state.metaWhatsAppConfig;
  const isActive = config.active_provider === "meta";
  const status = isActive ? pill("Provedor principal", "green")
    : config.configured ? pill("Meta configurada · inativa", "orange") : pill("Não configurada", "orange");
  const configuredSecrets = [
    config.access_token_configured ? "Token de acesso" : "",
    config.app_secret_configured ? "App Secret" : "",
    config.webhook_verify_token_configured ? "Token de verificação" : "",
  ].filter(Boolean).join(" · ") || "Credenciais não configuradas";
  const templates = state.metaWhatsAppTemplates.length
    ? `<div class="table-wrap"><table><thead><tr><th>MODELO</th><th>IDIOMA</th><th>CATEGORIA</th><th>STATUS META</th></tr></thead><tbody>${state.metaWhatsAppTemplates.map((template) => {
      const approved = template.status === "APPROVED";
      return `<tr><td><strong>${escapeHtml(template.name)}</strong></td><td>${escapeHtml(template.language)}</td><td>${escapeHtml(template.category)}</td><td>${pill(template.status, approved ? "green" : "orange")}</td></tr>`;
    }).join("")}</tbody></table></div>`
    : `<p class="platform-note">Os três modelos sugeridos ainda não foram consultados ou enviados. O envio é feito explicitamente abaixo; a Meta decide se aprova.</p>`;
  return `<section class="card"><div class="card-heading"><div><h2>WhatsApp Cloud API oficial · Meta Graph ${escapeHtml(config.graph_api_version)}</h2><p>Integração oficial usando Phone Number ID, WABA ID e credenciais guardadas criptografadas no Supabase.</p></div>${status}</div>
    ${config.configured ? `<p>Phone Number ID: <strong>${escapeHtml(config.phone_number_id)}</strong> · WABA ID: <strong>${escapeHtml(config.waba_id)}</strong></p><p>Credenciais: ${escapeHtml(configuredSecrets)}${config.waba_subscribed_at ? ` · WABA inscrita em ${escapeHtml(new Date(config.waba_subscribed_at).toLocaleString("pt-BR"))}` : ""}</p>` : `<p>Configure as credenciais Meta para preparar a API oficial. A versão Graph é fixada em ${escapeHtml(config.graph_api_version)}.</p>`}
    <form class="platform-config-form" data-form="save-meta-whatsapp-config">
      <div class="form-grid">
        <div class="field"><label for="meta-phone-number-id">Phone Number ID</label><input class="input" id="meta-phone-number-id" name="phone_number_id" inputmode="numeric" pattern="[0-9]{5,32}" value="${escapeHtml(config.phone_number_id)}" required></div>
        <div class="field"><label for="meta-waba-id">WhatsApp Business Account ID (WABA ID)</label><input class="input" id="meta-waba-id" name="waba_id" inputmode="numeric" pattern="[0-9]{5,32}" value="${escapeHtml(config.waba_id)}" required></div>
      </div>
      <div class="field"><label for="meta-access-token">Token de acesso Meta</label><input class="input" id="meta-access-token" name="access_token" type="password" autocomplete="new-password" placeholder="${config.access_token_configured ? "Deixe vazio para manter o token atual" : "Token de usuário do sistema com permissões WhatsApp"}" ${config.access_token_configured ? "" : "required"}></div>
      <div class="form-grid">
        <div class="field"><label for="meta-app-secret">App Secret da Meta</label><input class="input" id="meta-app-secret" name="app_secret" type="password" autocomplete="new-password" placeholder="${config.app_secret_configured ? "Deixe vazio para manter o App Secret atual" : "App Secret do Meta App"}" ${config.app_secret_configured ? "" : "required"}></div>
        <div class="field"><label for="meta-webhook-verify-token">Token de verificação do webhook</label><input class="input" id="meta-webhook-verify-token" name="webhook_verify_token" type="password" autocomplete="new-password" minlength="20" maxlength="256" pattern="[A-Za-z0-9._~-]{20,256}" placeholder="${config.webhook_verify_token_configured ? "Deixe vazio para manter o token atual" : "Crie um segredo aleatório de 20 a 256 caracteres"}" ${config.webhook_verify_token_configured ? "" : "required"}></div>
      </div>
      <div class="platform-form-actions"><small>Nenhuma credencial é devolvida à interface. Os segredos são criptografados com AES-GCM no servidor. Nunca cole tokens no chat nem os use em variáveis VITE_*. Configure UAZAPI_CONFIG_ENCRYPTION_KEY nos secrets das Edge Functions.</small><button class="button primary" type="submit">Salvar configuração Meta</button></div>
    </form>
    ${config.webhook_url ? `<div class="alert"><strong>Callback para Meta for Developers:</strong><br><code>${escapeHtml(config.webhook_url)}</code><p>Use este endereço, o mesmo token de verificação informado acima e assine o campo <code>messages</code> no produto WhatsApp do Meta App. O webhook valida o cabeçalho X-Hub-Signature-256 com o App Secret.</p></div>` : ""}
    <div class="platform-actions">
      <button class="button" type="button" data-action="test-meta-whatsapp" ${state.metaWhatsAppBusy || !config.configured ? "disabled" : ""}>Testar credenciais</button>
      <button class="button" type="button" data-action="subscribe-meta-webhook" ${state.metaWhatsAppBusy || !config.configured ? "disabled" : ""}>Inscrever webhook na WABA</button>
      <button class="button primary" type="button" data-action="activate-meta-whatsapp" ${state.metaWhatsAppBusy || !config.configured || isActive ? "disabled" : ""}>Ativar Meta como principal</button>
      <button class="button subtle" type="button" data-action="refresh-meta-templates" ${state.metaWhatsAppBusy || !config.configured ? "disabled" : ""}>Atualizar modelos</button>
      <button class="button" type="button" data-action="submit-meta-templates" ${state.metaWhatsAppBusy || !config.configured ? "disabled" : ""}>Enviar 3 modelos sugeridos à Meta</button>
    </div>
    <section class="platform-template-list"><div class="card-heading"><div><h3>Modelos de mensagem</h3><p>Confirmação de ponto, proposta de correção do espelho e jornada sem saída. A aprovação depende da Meta.</p></div></div>${templates}</section>
  </section>`;
}

function uazapiInstanceCard(): string {
  const instance = state.uazapiInstance;
  const status = !instance.instance_exists
    ? pill("Instância não criada", "orange")
    : instance.connected ? pill("WhatsApp conectado", "green") : pill("WhatsApp desconectado", "orange");
  const isActive = state.metaWhatsAppConfig.active_provider === "uazapi";
  return `<section class="card"><div class="card-heading"><div><h2>Uazapi · provedor de reserva</h2><p>A integração existente é mantida. A troca entre Uazapi e Meta é manual para evitar duplicidade de mensagens e batidas.</p></div>${isActive ? pill("Provedor principal ativo", "green") : status}</div>
    ${instance.instance_exists ? `<p>Instância: <strong>${escapeHtml(instance.instance_name ?? "gisp-dot-global")}</strong> · Webhook: ${instance.webhook_configured ? pill("Configurado", "green") : pill("Pendente", "orange")}</p>` : `<p>A instância será criada no servidor Uazapi e suas credenciais ficarão criptografadas no Supabase.</p>`}
    ${instance.connected && instance.phone_number ? `<p>Número conectado: <strong>+${escapeHtml(instance.phone_number)}</strong>${instance.profile_name ? ` · ${escapeHtml(instance.profile_name)}` : ""}</p>` : ""}
    ${instance.qrcode ? `<div class="whatsapp-qr"><img src="${escapeHtml(instance.qrcode)}" alt="QR code para conectar o WhatsApp"><p>Leia este QR code no WhatsApp em Aparelhos conectados.</p></div>` : ""}
    ${instance.paircode ? `<div class="alert">Código de pareamento: <strong>${escapeHtml(instance.paircode)}</strong></div>` : ""}
    <div class="platform-actions">
      <button class="button primary" type="button" data-action="create-uazapi-instance" ${state.uazapiBusy || !state.platformConfig.token_configured ? "disabled" : ""}>${instance.instance_exists ? "Configurar webhook" : "Criar instância e webhook"}</button>
      <button class="button" type="button" data-action="connect-uazapi" ${state.uazapiBusy || !instance.instance_exists || instance.connected ? "disabled" : ""}>Gerar QR code</button>
      <button class="button subtle" type="button" data-action="refresh-uazapi-status" ${state.uazapiBusy || !instance.instance_exists ? "disabled" : ""}>Atualizar status</button>
      <button class="button" type="button" data-action="activate-uazapi" ${state.metaWhatsAppBusy || !instance.instance_exists || !instance.connected || !instance.webhook_configured || isActive ? "disabled" : ""}>Ativar Uazapi como principal</button>
    </div>
    ${!state.platformConfig.token_configured ? `<p class="platform-note">Salve primeiro a URL e o token admintoken da Uazapi. A chave UAZAPI_CONFIG_ENCRYPTION_KEY deve estar configurada nos secrets das Edge Functions.</p>` : ""}
  </section>`;
}

function platformWorkspace(): string {
  const companyRows = state.platformCompanies.map((company) => `<tr>
    <td><strong>${escapeHtml(company.company_name)}</strong><small class="table-subtext">${escapeHtml(company.company_id)}</small></td>
    <td>${company.member_count}</td>
    <td>${pill(company.status === "active" ? "Ativa" : "Suspensa", company.status === "active" ? "green" : "red")}</td>
    <td>${company.status === "suspended" ? escapeHtml(company.suspension_reason ?? "Sem justificativa") : "—"}</td>
    <td><button class="button ${company.status === "active" ? "danger" : "subtle"}" type="button" data-company-id="${escapeHtml(company.company_id)}" data-company-status="${company.status === "active" ? "suspended" : "active"}">${company.status === "active" ? "Suspender" : "Reativar"}</button></td>
  </tr>`).join("");
  const configStatus = state.platformConfig.token_configured
    ? `<span class="pill green">Token configurado</span>`
    : `<span class="pill orange">Não configurado</span>`;
  return `<div class="platform-header"><div><div class="eyebrow">Administração da plataforma</div><h1>Superadmin</h1><p class="subtitle">Configuração global do GISP Dot e gestão das empresas.</p></div>
    <div class="platform-actions"><button class="button" type="button" data-action="back-to-dashboard">Voltar ao painel</button><button class="icon-button" type="button" aria-label="Sair da conta" title="Sair da conta" data-action="signout">${icon.logout}</button></div>
  </div>
  ${state.feedback ? `<div class="alert ${state.feedbackType}" style="margin-bottom:16px">${escapeHtml(state.feedback)}</div>` : ""}
  <section class="card"><div class="card-heading"><div><h2>Conexão global Uazapi</h2><p>Token administrativo armazenado criptografado no servidor; ele nunca é retornado à interface.</p></div>${configStatus}</div>
    <form class="platform-config-form" data-form="save-platform-config">
      <div class="field"><label for="uazapi-base-url">URL base HTTPS</label><input class="input" id="uazapi-base-url" name="base_url" type="url" value="${escapeHtml(state.platformConfig.base_url)}" placeholder="https://api.uazapi.com" required></div>
      <div class="field"><label for="uazapi-admin-token">Token global de administrador (admintoken)</label><input class="input" id="uazapi-admin-token" name="admin_token" type="password" autocomplete="new-password" placeholder="${state.platformConfig.token_configured ? "Deixe vazio para manter o token atual" : "Informe o token global"}" ${state.platformConfig.token_configured ? "" : "required"}></div>
      <div class="platform-form-actions"><small>Salvar um novo token substitui o atual. Configure primeiro a chave de criptografia da Edge Function no Supabase.</small><button class="button primary" type="submit">Salvar configuração Uazapi</button></div>
    </form>
  </section>
  ${metaWhatsAppCard()}
  ${uazapiInstanceCard()}
  <section class="card table-card platform-company-card"><div class="table-heading"><div><h2>Empresas cadastradas</h2><p>${state.platformCompanies.length} empresa(s)</p></div><button class="button" type="button" data-action="refresh-platform">Atualizar</button></div>
    <div class="table-wrap"><table><thead><tr><th>EMPRESA</th><th>VÍNCULOS</th><th>STATUS</th><th>MOTIVO DA SUSPENSÃO</th><th>AÇÃO</th></tr></thead><tbody>${companyRows || `<tr><td colspan="5"><div class="empty-state">Nenhuma empresa cadastrada.</div></td></tr>`}</tbody></table></div>
  </section>
  <p class="platform-note">As suspensões e reativações são registradas para auditoria. Suspender uma empresa bloqueia o registro de ponto, o acesso aos dados operacionais e novos convites; a empresa pode ser reativada por um superadmin.</p>`;
}

async function loadPlatformWorkspace(): Promise<void> {
  if (!supabase || !state.isPlatformSuperadmin || state.platformLoading) return;
  state.platformLoading = true;
  state.feedback = "";
  renderWorkspace();
  const [companiesResult, configResult, metaConfigResult] = await Promise.all([
    supabase.rpc("platform_list_companies"),
    supabase.functions.invoke("platform-config", { body: { action: "read" } }),
    supabase.functions.invoke("whatsapp-cloud-admin", { body: { action: "read" } }),
  ]);
  if (companiesResult.error || configResult.error || metaConfigResult.error) {
    console.error("Could not load platform administration data", companiesResult.error, configResult.error, metaConfigResult.error);
    state.feedback = "Não foi possível carregar a administração global. Confira as migrações e a publicação das Edge Functions platform-config e whatsapp-cloud-admin.";
    state.feedbackType = "error";
  } else {
    const configData = configResult.data as PlatformConfig;
    if (configResult.data?.error || metaConfigResult.data?.error) {
      state.feedback = String(configResult.data?.message ?? metaConfigResult.data?.message ?? "Não foi possível ler as configurações de WhatsApp.");
      state.feedbackType = "error";
    } else {
      const metaConfig = metaConfigResult.data as Partial<MetaWhatsAppConfig>;
      state.platformCompanies = companiesResult.data as PlatformCompany[];
      state.platformConfig = {
        base_url: configData.base_url ?? "",
        token_configured: Boolean(configData.token_configured),
      };
      state.metaWhatsAppConfig = {
        configured: Boolean(metaConfig.configured),
        phone_number_id: typeof metaConfig.phone_number_id === "string" ? metaConfig.phone_number_id : "",
        waba_id: typeof metaConfig.waba_id === "string" ? metaConfig.waba_id : "",
        graph_api_version: metaConfig.graph_api_version === "v27.0" ? "v27.0" : "v27.0",
        access_token_configured: Boolean(metaConfig.access_token_configured),
        app_secret_configured: Boolean(metaConfig.app_secret_configured),
        webhook_verify_token_configured: Boolean(metaConfig.webhook_verify_token_configured),
        active_provider: metaConfig.active_provider === "meta" ? "meta" : "uazapi",
        waba_subscribed_at: typeof metaConfig.waba_subscribed_at === "string" ? metaConfig.waba_subscribed_at : null,
        webhook_url: typeof metaConfig.webhook_url === "string" ? metaConfig.webhook_url : "",
      };
      if (state.platformConfig.token_configured) {
        const { data: instanceData, error: instanceError } = await supabase.functions.invoke("uazapi-admin", {
          body: { action: "read" },
        });
        if (instanceError || instanceData?.error) {
          console.error("Could not load Uazapi instance status", instanceError);
          state.feedback = String(instanceData?.message ?? "Não foi possível carregar o estado da instância Uazapi. Publique a Edge Function uazapi-admin.");
          state.feedbackType = "error";
        } else {
          state.uazapiInstance = {
            ...state.uazapiInstance,
            ...instanceData,
            qrcode: "",
            paircode: "",
            status: instanceData.connected ? "connected" : "disconnected",
          };
        }
      } else {
        state.uazapiInstance = {
          instance_exists: false,
          instance_name: null,
          webhook_configured: false,
          connected: false,
          phone_number: null,
          profile_name: "",
          qrcode: "",
          paircode: "",
          status: "disconnected",
        };
      }
    }
  }
  state.platformLoading = false;
  renderWorkspace();
}

async function invokeUazapiAdmin(action: "create-instance" | "connect" | "status" | "setup-webhook"): Promise<Record<string, unknown>> {
  if (!supabase) throw new Error("Conexão com o Supabase indisponível.");
  const { data, error } = await supabase.functions.invoke("uazapi-admin", { body: { action } });
  if (error instanceof FunctionsHttpError) {
    const details = await error.context.json().catch(() => null) as { message?: string } | null;
    throw new Error(details?.message || "A Uazapi recusou a operação. Confira as credenciais e a configuração do servidor.");
  }
  if (error instanceof FunctionsRelayError) {
    throw new Error("Não foi possível iniciar a função uazapi-admin. Publique a Edge Function no Supabase.");
  }
  if (error instanceof FunctionsFetchError) {
    throw new Error("Não foi possível conectar à função uazapi-admin.");
  }
  if (error) throw error;
  if (data?.error) throw new Error(data.message || "Não foi possível concluir a operação Uazapi.");
  return data as Record<string, unknown>;
}

async function invokeMetaWhatsAppAdmin(action: string, values: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  if (!supabase) throw new Error("Conexão com o Supabase indisponível.");
  const { data, error } = await supabase.functions.invoke("whatsapp-cloud-admin", { body: { action, ...values } });
  if (error instanceof FunctionsHttpError) {
    const details = await error.context.json().catch(() => null) as { message?: string } | null;
    throw new Error(details?.message || "A Meta recusou a operação. Confira as credenciais e permissões.");
  }
  if (error instanceof FunctionsRelayError) {
    throw new Error("Não foi possível iniciar whatsapp-cloud-admin. Publique a Edge Function no Supabase.");
  }
  if (error instanceof FunctionsFetchError) {
    throw new Error("Não foi possível conectar à Edge Function whatsapp-cloud-admin.");
  }
  if (error) throw error;
  if (data?.error) throw new Error(data.message || "Não foi possível concluir a operação da API oficial.");
  return data as Record<string, unknown>;
}

async function runMetaWhatsAppAdminAction(action: "test" | "subscribe" | "activate_meta" | "activate_uazapi" | "templates" | "submit_suggested_templates"): Promise<void> {
  if (state.metaWhatsAppBusy || !state.isPlatformSuperadmin) return;
  state.metaWhatsAppBusy = true;
  state.feedback = "";
  state.feedbackType = "";
  renderWorkspace();
  try {
    const result = await invokeMetaWhatsAppAdmin(action);
    if (action === "templates") {
      state.metaWhatsAppTemplates = Array.isArray(result.templates)
        ? result.templates.filter(isMetaWhatsAppTemplate).map((template) => ({
          id: template.id,
          name: template.name,
          status: template.status,
          category: template.category,
          language: template.language,
        }))
        : [];
      state.feedback = `Modelos Meta atualizados (${state.metaWhatsAppTemplates.length}).`;
    } else if (action === "submit_suggested_templates") {
      const results = Array.isArray(result.results) ? result.results as Array<{ name: string; status: string }> : [];
      const submitted = results.filter((item) => item.status !== "already_exists" && item.status !== "error").length;
      const failed = results.filter((item) => item.status === "error").length;
      state.feedback = `${submitted} modelos enviados ou submetidos; ${results.length - submitted - failed} já existiam${failed ? `; ${failed} falharam` : ""}. Atualize a lista para consultar o estado na Meta.`;
      state.feedbackType = failed ? "error" : "success";
    } else if (action === "test") {
      state.feedback = `Credenciais válidas${typeof result.display_phone_number === "string" && result.display_phone_number ? ` para ${result.display_phone_number}` : ""}.`;
    } else if (action === "subscribe") {
      state.feedback = "Webhook inscrito na WABA. Ainda confirme no Meta for Developers a URL de callback e o campo messages.";
    } else {
      state.metaWhatsAppConfig = {
        ...state.metaWhatsAppConfig,
        active_provider: action === "activate_meta" ? "meta" : "uazapi",
        waba_subscribed_at: action === "activate_meta" ? new Date().toISOString() : state.metaWhatsAppConfig.waba_subscribed_at,
      };
      state.feedback = action === "activate_meta"
        ? "Meta ativada como provedora principal. Confirme callback e assinatura de messages no Meta for Developers."
        : "Uazapi ativada como provedora principal.";
    }
    if (action === "submit_suggested_templates" && state.feedbackType !== "error") state.feedbackType = "success";
  } catch (error) {
    console.error(`Meta WhatsApp admin action failed (${action})`, error);
    state.feedback = errorText(error, "Não foi possível concluir a operação da API oficial.");
    state.feedbackType = "error";
  } finally {
    state.metaWhatsAppBusy = false;
    renderWorkspace();
  }
}

async function runUazapiAdminAction(action: "create-instance" | "connect" | "status" | "setup-webhook"): Promise<void> {
  if (state.uazapiBusy || !state.isPlatformSuperadmin) return;
  state.uazapiBusy = true;
  state.feedback = "";
  state.feedbackType = "";
  renderWorkspace();
  try {
    const result = await invokeUazapiAdmin(action);
    if (action === "connect") {
      state.uazapiInstance = {
        ...state.uazapiInstance,
        qrcode: typeof result.qrcode === "string" ? result.qrcode : "",
        paircode: typeof result.paircode === "string" ? result.paircode : "",
        status: "connecting",
      };
      state.feedback = state.uazapiInstance.qrcode || state.uazapiInstance.paircode
        ? "Escaneie o QR code no WhatsApp para conectar a instância."
        : "A conexão foi iniciada. Atualize o status para verificar o progresso.";
    } else if (action === "status") {
      state.uazapiInstance = {
        ...state.uazapiInstance,
        connected: result.connected === true,
        status: typeof result.status === "string" ? result.status : "disconnected",
        phone_number: typeof result.phone_number === "string" ? result.phone_number : null,
        profile_name: typeof result.profile_name === "string" ? result.profile_name : "",
        qrcode: "",
        paircode: "",
      };
      state.feedback = state.uazapiInstance.connected
        ? "WhatsApp conectado."
        : "A instância ainda não está conectada.";
    } else {
      state.uazapiInstance = {
        ...state.uazapiInstance,
        instance_exists: result.instance_exists === true || state.uazapiInstance.instance_exists,
        instance_name: typeof result.instance_name === "string" ? result.instance_name : state.uazapiInstance.instance_name,
        webhook_configured: result.webhook_configured === true,
        qrcode: "",
        paircode: "",
      };
      state.feedback = action === "create-instance"
        ? "Instância criada/verificada e webhook configurado."
        : "Webhook configurado.";
    }
    state.feedbackType = "success";
  } catch (error) {
    console.error(`Uazapi admin action failed (${action})`, error);
    state.feedback = errorText(error, "Não foi possível concluir a operação Uazapi.");
    state.feedbackType = "error";
  } finally {
    state.uazapiBusy = false;
    renderWorkspace();
  }
}

async function updatePlatformCompanyStatus(companyId: string, nextStatus: "active" | "suspended"): Promise<void> {
  if (!supabase || !state.isPlatformSuperadmin) return;
  const company = state.platformCompanies.find((item) => item.company_id === companyId);
  if (!company) {
    feedback("A empresa selecionada não foi encontrada. Atualize a lista e tente novamente.", "error");
    return;
  }
  let reason: string | null = null;
  if (nextStatus === "suspended") {
    const enteredReason = await promptLightbox({
      eyebrow: "Administração global",
      title: `Suspender “${company.company_name}”?`,
      description: "O registro de ponto, novos convites e o acesso operacional desta empresa serão bloqueados imediatamente.",
      tone: "danger",
      confirmLabel: "Suspender empresa",
      input: {
        label: "Motivo da suspensão",
        placeholder: "Descreva o motivo para registro de auditoria...",
        required: true,
        minLength: 5,
        maxLength: 500,
        helperText: "Obrigatório · entre 5 e 500 caracteres.",
      },
    });
    if (enteredReason === null) return;
    reason = enteredReason;
  } else {
    const confirmed = await confirmLightbox({
      eyebrow: "Administração global",
      title: `Reativar “${company.company_name}”?`,
      description: "O acesso operacional e o registro de ponto serão liberados novamente para a equipe desta empresa.",
      tone: "primary",
      confirmLabel: "Reativar empresa",
    });
    if (!confirmed) return;
  }

  const { error } = await supabase.rpc("set_company_status", {
    p_company_id: companyId,
    p_status: nextStatus,
    p_reason: reason,
  });
  if (error) {
    console.error("Could not change company status", error);
    feedback(errorText(error, "Não foi possível alterar o status da empresa."), "error");
    return;
  }
  await loadPlatformWorkspace();
  state.feedback = nextStatus === "suspended" ? "Empresa suspensa." : "Empresa reativada.";
  state.feedbackType = "success";
  renderWorkspace();
}

function renderWorkspace(): void {
  if (state.resetRequired || state.needsInitialPassword) {
    renderPasswordReset();
    return;
  }
  if (state.loading) {
    root.innerHTML = loadingView();
    return;
  }
  if (isPlatformDashboard()) {
    root.innerHTML = state.platformLoading
      ? loadingView("Carregando administração global...")
      : `<main class="platform-screen">${platformWorkspace()}</main>`;
    protectAutofill();
    return;
  }
  if (!state.company && state.selectedMembership) {
    root.innerHTML = `<main class="auth-screen"><section class="auth-card">${brand()}<h1>Não foi possível carregar a empresa</h1>
      <div class="alert error">${escapeHtml(state.feedback || "Verifique a conexão e as políticas RLS.")}</div>
      <button class="button primary" type="button" data-action="retry-workspace">Tentar novamente</button></section></main>`;
    return;
  }
  if (!state.selectedMembership && state.feedbackType === "error") {
    root.innerHTML = `<main class="auth-screen"><section class="auth-card">${brand()}<h1>Não foi possível carregar seu acesso</h1>
      <div class="alert error">${escapeHtml(state.feedback)}</div><button class="button" type="button" data-action="signout">Sair da conta</button></section></main>`;
    return;
  }
  if (!state.selectedMembership || !state.company) {
    if (state.isPlatformSuperadmin) {
      renderShell(`<section class="page-heading"><div><div class="eyebrow">Dashboard</div><h1>Visão geral</h1><p class="subtitle">Acompanhe sua área de trabalho e acesse a administração da plataforma quando necessário.</p></div></section>
        <section class="card"><div class="card-heading"><div><h2>Bem-vindo ao GISP Dot</h2><p>Para consultar empresas, configurar a integração Uazapi ou gerenciar o sistema, acesse a área exclusiva de administração global.</p></div><button class="button primary" type="button" data-view="platform">Abrir administração global</button></div></section>`);
      return;
    }
    renderOnboarding();
    return;
  }
  if (state.company.status === "suspended") {
    root.innerHTML = `<main class="auth-screen"><section class="auth-card">${brand()}<div class="eyebrow">Acesso suspenso</div><h1>${escapeHtml(state.company.name)}</h1>
      <p class="subtitle">Esta empresa está temporariamente desativada no GISP Dot. O registro de ponto e o acesso aos dados operacionais estão bloqueados.</p>
      ${state.company.suspension_reason ? `<div class="alert">${escapeHtml(state.company.suspension_reason)}</div>` : ""}
      <div class="platform-actions" style="margin-top:20px">${state.isPlatformSuperadmin ? `<button class="button primary" type="button" data-view="platform">Administração global</button>` : ""}<button class="button" type="button" data-action="signout">Sair da conta</button></div>
    </section></main>`;
    return;
  }
  const isAdmin = state.selectedMembership.role === "admin";
  const views: Record<View, () => string> = {
    overview: () => isAdmin ? adminOverview() : employeeOverview(),
    team: teamView,
    schedules: schedulesView,
    reports: reportsView,
    whatsapp: whatsappView,
    profile: profileView,
    timesheet: timesheetView,
    adjustments: adjustmentsView,
    platform: platformWorkspace,
  };
  const canViewEmployeePage = ["overview", "profile", "timesheet", "whatsapp"].includes(state.view)
    || (state.view === "adjustments" && canManageOccurrences());
  const content = !isAdmin && !canViewEmployeePage
    ? employeeOverview()
    : views[state.view]();
  renderShell(content);
}

function render(): void {
  setTheme(state.theme);
  if (!supabaseConfigured || !supabase) {
    renderConfigError();
    return;
  }
  if (!state.session) {
    renderAuth();
    return;
  }
  if (state.resetRequired) {
    renderPasswordReset();
    return;
  }
  renderWorkspace();
}

async function loadWorkspace(membership: Membership): Promise<void> {
  if (!supabase) return;
  const companyChanged = state.selectedMembership?.company_id !== membership.company_id;
  state.loading = true;
  state.selectedMembership = membership;
  state.company = null;
  if (companyChanged) {
    state.timesheetMonth = "";
    state.timesheetMemberId = "";
    state.timesheetEvents = [];
    state.timesheetCorrections = [];
    state.attendanceAdjustments = [];
    state.timesheetSignatures = [];
    state.timesheetFingerprint = "";
    state.timesheetError = "";
    state.editingScheduleId = null;
    state.whatsappLinkStatus = null;
    state.whatsappLinkCode = null;
  }
  renderWorkspace();
  const [companyResult, membersResult, schedulesResult, employeeProfilesResult, compensationResult] = await Promise.all([
    supabase.from("companies").select("id,name,timezone,status,suspended_at,suspension_reason,selfie_capture_enabled").eq("id", membership.company_id).single(),
    supabase.from("company_members").select("*").eq("company_id", membership.company_id).order("full_name"),
    supabase.from("work_schedules").select("*").eq("company_id", membership.company_id).order("name"),
    supabase.from("employee_profiles").select("*").eq("company_id", membership.company_id),
    supabase.from("employee_compensation").select("*").eq("company_id", membership.company_id),
  ]);
  if (companyResult.error || membersResult.error || schedulesResult.error || employeeProfilesResult.error || compensationResult.error) {
    console.error("Could not load company workspace", companyResult.error, membersResult.error, schedulesResult.error, employeeProfilesResult.error, compensationResult.error);
    state.loading = false;
    state.feedback = "Não foi possível carregar os dados da empresa. Verifique a conexão e as políticas RLS.";
    state.feedbackType = "error";
    renderWorkspace();
    return;
  }
  state.company = companyResult.data as Company;
  state.members = membersResult.data as Membership[];
  state.schedules = schedulesResult.data as Schedule[];
  state.employeeProfiles = employeeProfilesResult.data as EmployeeProfile[];
  state.employeeCompensation = compensationResult.data as EmployeeCompensation[];
  const refreshedMembership = state.members.find((member) => member.id === membership.id);
  if (refreshedMembership) {
    state.selectedMembership = Object.assign(refreshedMembership, { company: state.company });
  }
  if (!state.members.some((member) => member.id === state.profileMemberId)) {
    const invalidProfileRoute = routeFromPath(window.location.pathname);
    state.profileMemberId = null;
    if (invalidProfileRoute.kind === "view" && invalidProfileRoute.profileMemberId) {
      setBrowserRoute("/perfil", true);
    }
  }
  let photoLoadWarning = false;
  const membersWithPhotos = state.members.filter((member) => member.badge_photo_path);
  if (membersWithPhotos.length) {
    try {
      const { data: signedPhotos, error: signedPhotosError } = await supabase.storage
        .from("employee-badge-photos")
        .createSignedUrls(membersWithPhotos.map((member) => member.badge_photo_path!), 3600);
      if (signedPhotosError) {
        console.error("Could not create signed badge photo URLs", signedPhotosError);
        photoLoadWarning = true;
      } else {
        const signedByPath = new Map(
          signedPhotos.map((photo) => [photo.path, photo.signedUrl]),
        );
        for (const member of membersWithPhotos) {
          const signedUrl = signedByPath.get(member.badge_photo_path);
          if (signedUrl) {
            member.badgePhotoUrl = signedUrl;
            if (member.id === state.selectedMembership?.id) {
              state.selectedMembership.badgePhotoUrl = signedUrl;
            }
          } else photoLoadWarning = true;
        }
        if (photoLoadWarning) {
          console.error("Some badge photos could not be loaded due to storage permissions or missing files");
        }
      }
    } catch (error) {
      console.error("Could not create signed badge photo URLs", error);
      photoLoadWarning = true;
    }
  }
  const [start, end] = dayRange(state.company.timezone, 1);
  const [eventsResult, openEventsResult] = state.company.status === "active"
    ? await Promise.all([
      supabase.rpc("get_effective_punch_events_with_work_date", {
        p_company_id: membership.company_id,
        p_member_id: membership.role === "admin" ? null : membership.id,
        p_start: start,
        p_end: end,
      }),
      supabase.rpc("get_open_punch_events_with_work_date", {
        p_company_id: membership.company_id,
        p_member_id: membership.role === "admin" ? null : membership.id,
      }),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (eventsResult.error || openEventsResult.error) {
    console.error("Could not load current punch events", eventsResult.error, openEventsResult.error);
    state.loading = false;
    state.feedback = "Não foi possível carregar as marcações e a jornada em andamento.";
    state.feedbackType = "error";
    renderWorkspace();
    return;
  }
  const eventsById = new Map<string, PunchEvent>();
  for (const event of [...(eventsResult.data ?? []), ...(openEventsResult.data ?? [])] as PunchEvent[]) {
    eventsById.set(event.id, event);
  }
  state.events = [...eventsById.values()].sort((left, right) => left.happened_at.localeCompare(right.happened_at));
  await loadPunchSelfieUrls(state.events);
  state.loading = false;
  state.feedback = photoLoadWarning ? "Algumas fotos de crachá não puderam ser carregadas. Confira as políticas do Storage no Supabase." : "";
  state.feedbackType = photoLoadWarning ? "error" : "";
  renderWorkspace();
  if (state.view === "whatsapp") void loadWhatsappLinkStatus();
  if (state.view === "timesheet" || state.view === "adjustments") void loadTimesheet();
}

const authenticatedUserLoads = new Map<string, Promise<void>>();

function loadAuthenticatedUser(user: User): Promise<void> {
  const activeLoad = authenticatedUserLoads.get(user.id);
  if (activeLoad) return activeLoad;
  const load = loadAuthenticatedUserOnce(user).finally(() => {
    authenticatedUserLoads.delete(user.id);
  });
  authenticatedUserLoads.set(user.id, load);
  return load;
}

async function loadAuthenticatedUserOnce(user: User): Promise<void> {
  if (!supabase) return;
  if (state.selectedMembership?.user_id !== user.id) {
    state.memberships = [];
    state.selectedMembership = null;
    state.profileMemberId = null;
    state.isPlatformSuperadmin = false;
    state.platformCompanies = [];
    state.platformConfig = { base_url: "", token_configured: false };
    state.whatsappLinkStatus = null;
    state.whatsappLinkCode = null;
    state.company = null;
    state.members = [];
    state.employeeProfiles = [];
    state.employeeCompensation = [];
    state.schedules = [];
    state.events = [];
    state.editingScheduleId = null;
    state.timesheetEvents = [];
    state.timesheetCorrections = [];
    state.timesheetSignatures = [];
    state.timesheetFingerprint = "";
  }
  state.user = user;
  state.needsInitialPassword = Boolean(user.user_metadata?.gisp_password_setup);
  if (state.needsInitialPassword) {
    state.resetRequired = true;
    setBrowserRoute("/redefinir-senha", true);
  }
  state.loading = true;
  renderWorkspace();
  const { error: activateError } = await supabase.rpc("accept_pending_memberships");
  if (activateError) {
    console.error("Could not activate invited memberships", activateError);
  }
  const { data: superadminData, error: superadminError } = await supabase.rpc("is_platform_superadmin");
  if (superadminError) {
    console.error("Could not check platform superadmin access", superadminError);
    state.loading = false;
    state.feedback = "Não foi possível verificar o acesso global. Aplique as migrações do Supabase e tente novamente.";
    state.feedbackType = "error";
    renderWorkspace();
    return;
  }
  state.isPlatformSuperadmin = Boolean(superadminData);
  if (!state.isPlatformSuperadmin && state.view === "platform") {
    state.profileMemberId = null;
    navigateToView("overview", true);
  }
  const { data, error } = await supabase.from("company_members")
    .select("id,company_id,user_id,full_name,email,role,status,schedule_id,badge_photo_path,created_at")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at");
  if (error) {
    console.error("Could not load user memberships", error);
    state.loading = false;
    state.feedback = "Não foi possível carregar seus acessos.";
    state.feedbackType = "error";
    renderWorkspace();
    return;
  }
  const memberships = data as Membership[];
  if (!memberships.length) {
    state.memberships = [];
    state.selectedMembership = null;
    state.profileMemberId = null;
    state.platformCompanies = [];
    state.platformConfig = { base_url: "", token_configured: false };
    state.company = null;
    state.members = [];
    state.employeeProfiles = [];
    state.employeeCompensation = [];
    state.loading = false;
    if (state.isPlatformSuperadmin) {
      if (state.view !== "overview" && state.view !== "platform") {
        navigateToView("overview", true);
      }
      if (isPlatformDashboard()) {
        await loadPlatformWorkspace();
      } else {
        renderWorkspace();
      }
      return;
    }
    navigateToView("overview", true);
    setBrowserRoute("/criar-empresa", true);
    renderWorkspace();
    return;
  }
  const { data: companiesData, error: companiesError } = await supabase.from("companies")
    .select("id,name,timezone,status,suspended_at,suspension_reason")
    .in("id", memberships.map((membership) => membership.company_id));
  if (companiesError) {
    console.error("Could not load memberships' companies", companiesError);
    state.loading = false;
    state.feedback = "Não foi possível carregar os dados das empresas.";
    state.feedbackType = "error";
    renderWorkspace();
    return;
  }
  const companies = new Map((companiesData as Company[]).map((company) => [company.id, company]));
  state.memberships = memberships.map((membership) => Object.assign(membership, { company: companies.get(membership.company_id) }));
  const requestedCompanyId = state.isPlatformSuperadmin
    ? new URLSearchParams(window.location.search).get("empresa")
    : null;
  const selected = state.memberships.find((item) => item.company_id === requestedCompanyId)
    ?? state.memberships.find((item) => item.company_id === state.selectedMembership?.company_id)
    ?? state.memberships[0];
  state.selectedMembership = selected;
  if (canonicalizeCompanyDashboardPath()
    || (requestedCompanyId && requestedCompanyId !== selected.company_id)) {
    setBrowserRoute(companyDashboardPath(selected.company_id), true);
  }
  if (routeFromPath(window.location.pathname).kind === "onboarding") {
    navigateToView("overview", true);
  }
  if (selected.role !== "admin" && !["overview", "profile", "timesheet", "whatsapp"].includes(state.view)
    && !(state.view === "adjustments" && canManageOccurrences())) {
    state.profileMemberId = null;
    navigateToView("overview", true);
  }
  if (selected.role !== "admin" && state.view === "profile" && state.profileMemberId) {
    state.profileMemberId = null;
    setBrowserRoute("/perfil", true);
  }
  await loadWorkspace(selected);
  if (isPlatformDashboard()) await loadPlatformWorkspace();
}

async function refreshWorkspace(): Promise<void> {
  if (!state.selectedMembership || !supabase) return;
  await loadWorkspace(state.selectedMembership);
}

async function uploadBadgePhoto(memberId: string, file: File, input: HTMLInputElement): Promise<void> {
  if (!supabase || !state.company || !state.selectedMembership) return;
  const member = state.members.find((item) => item.id === memberId);
  const isOwnProfile = state.selectedMembership.id === memberId;
  if (!member || (!isOwnProfile && state.selectedMembership.role !== "admin")) {
    feedback("Você não tem permissão para alterar esta foto.", "error");
    return;
  }
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!allowedTypes.includes(file.type)) {
    feedback("Selecione uma imagem JPG, PNG ou WEBP.", "error");
    input.value = "";
    return;
  }
  if (file.size === 0 || file.size > 5 * 1024 * 1024) {
    feedback("A imagem deve ter conteúdo e no máximo 5 MB.", "error");
    input.value = "";
    return;
  }

  input.disabled = true;
  clearFeedback();
  const previousPath = member.badge_photo_path;
  const fileName = `badge-${crypto.randomUUID()}`;
  const objectPath = `${state.company.id}/${member.id}/${fileName}`;
  try {
    const { error: uploadError } = await supabase.storage
      .from("employee-badge-photos")
      .upload(objectPath, file, { contentType: file.type, upsert: false });
    if (uploadError) throw uploadError;

    const { error: updateError } = await supabase.rpc("set_badge_photo_path", {
      p_member_id: member.id,
      p_object_name: fileName,
    });
    if (updateError) {
      const { data: currentMember, error: verifyError } = await supabase
        .from("company_members")
        .select("badge_photo_path")
        .eq("id", member.id)
        .single();
      if (verifyError) {
        console.error("Could not verify whether the badge photo was saved", verifyError);
        throw new Error("Não foi possível confirmar o salvamento da foto. O arquivo foi mantido por segurança; atualize a página antes de tentar novamente.");
      }
      if (currentMember?.badge_photo_path !== objectPath) {
        const { error: cleanupError } = await supabase.storage
          .from("employee-badge-photos")
          .remove([objectPath]);
        if (cleanupError) {
          console.error("Could not clean up an unlinked badge photo", cleanupError);
          throw new Error(`${errorText(updateError, "Não foi possível salvar a foto.")} O arquivo temporário também não pôde ser removido; contate a administração.`);
        }
        throw updateError;
      }
    }

    await refreshWorkspace();
    if (previousPath) {
      const { error: removeError } = await supabase.storage
        .from("employee-badge-photos")
        .remove([previousPath]);
      if (removeError) {
        console.error("Could not remove the replaced badge photo", removeError);
        feedback("Foto atualizada, mas a imagem anterior não pôde ser removida. Contate a administração.", "error");
        return;
      }
    }
    showToast("Foto de crachá atualizada.");
  } catch (error) {
    console.error("Badge photo upload failed", error);
    feedback(errorText(error, "Não foi possível enviar a foto. Verifique a conexão e as políticas do Storage."), "error");
  } finally {
    input.value = "";
    input.disabled = false;
  }
}

async function removeBadgePhoto(memberId: string): Promise<void> {
  if (!supabase || !state.selectedMembership) return;
  const member = state.members.find((item) => item.id === memberId);
  const isOwnProfile = state.selectedMembership.id === memberId;
  if (!member || !member.badge_photo_path || (!isOwnProfile && state.selectedMembership.role !== "admin")) {
    feedback("Você não tem permissão para remover esta foto.", "error");
    return;
  }
  const confirmed = await confirmLightbox({
    eyebrow: "Foto de crachá",
    title: "Remover foto de crachá?",
    description: `A foto de crachá de ${member.full_name} será desvinculada e removida.`,
    tone: "danger",
    confirmLabel: "Remover foto",
  });
  if (!confirmed) return;

  const photoPath = member.badge_photo_path;
  clearFeedback();
  try {
    const { error: updateError } = await supabase.rpc("set_badge_photo_path", {
      p_member_id: member.id,
      p_object_name: null,
    });
    if (updateError) throw updateError;
    await refreshWorkspace();
    const { error: removeError } = await supabase.storage
      .from("employee-badge-photos")
      .remove([photoPath]);
    if (removeError) {
      console.error("Could not remove unlinked badge photo", removeError);
      feedback("A foto foi desvinculada, mas o arquivo antigo não pôde ser removido. Contate a administração.", "error");
      return;
    }
    showToast("Foto de crachá removida.");
  } catch (error) {
    console.error("Badge photo removal failed", error);
    feedback(errorText(error, "Não foi possível remover a foto. Verifique as políticas do Storage."), "error");
  }
}

function errorText(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    return displayError(error as { code?: string; message?: string }, fallback);
  }
  return fallback;
}

function setFormBusy(form: HTMLFormElement, busy: boolean): void {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) {
    button.disabled = busy;
    button.dataset.originalText ??= button.textContent ?? "";
    button.textContent = busy ? "Aguarde..." : button.dataset.originalText;
  }
}

async function setScheduleActive(scheduleId: string, isActive: boolean): Promise<void> {
  if (!supabase || !state.company || state.selectedMembership?.role !== "admin") return;
  const schedule = state.schedules.find((item) => item.id === scheduleId);
  if (!schedule) {
    feedback("A jornada selecionada não foi encontrada. Atualize a página e tente novamente.", "error");
    return;
  }
  const confirmed = await confirmLightbox({
    eyebrow: "Gestão de jornadas",
    title: isActive ? `Reativar jornada “${schedule.name}”?` : `Arquivar jornada “${schedule.name}”?`,
    description: isActive
      ? "Esta jornada voltará a ficar disponível para novos vínculos de colaboradores."
      : "Os vínculos atuais e o histórico de ponto serão preservados, mas novos vínculos não poderão usar esta jornada.",
    tone: isActive ? "primary" : "warning",
    confirmLabel: isActive ? "Reativar jornada" : "Arquivar jornada",
  });
  if (!confirmed) return;
  const { error } = await supabase.from("work_schedules")
    .update({ is_active: isActive })
    .eq("company_id", state.company.id)
    .eq("id", scheduleId);
  if (error) {
    console.error("Could not change schedule status", error);
    feedback(errorText(error, "Não foi possível atualizar o status da jornada."), "error");
    return;
  }
  state.editingScheduleId = null;
  await refreshWorkspace();
  showToast(isActive ? "Jornada reativada." : "Jornada arquivada.");
}

async function reviewPunchCorrection(correctionId: string, decision: "accepted" | "rejected"): Promise<void> {
  if (!supabase || !state.user) return;
  let response: string | null = null;
  if (decision === "accepted") {
    const confirmed = await confirmLightbox({
      eyebrow: "Revisão de espelho",
      title: "Aceitar correção de ponto?",
      description: "O espelho mensal passará a usar a marcação corrigida, mantendo o registro original preservado para auditoria.",
      tone: "primary",
      confirmLabel: "Aceitar correção",
    });
    if (!confirmed) return;
  } else {
    const enteredReason = await promptLightbox({
      eyebrow: "Revisão de espelho",
      title: "Rejeitar correção de ponto?",
      description: "A proposta será recusada e o registro original será mantido no espelho.",
      tone: "danger",
      confirmLabel: "Rejeitar correção",
      input: {
        label: "Motivo da rejeição (opcional)",
        placeholder: "Se desejar, informe o motivo para a administração...",
        required: false,
        maxLength: 500,
        helperText: "Opcional · até 500 caracteres.",
      },
    });
    if (enteredReason === null) return;
    response = enteredReason || null;
  }
  const { error } = await supabase.rpc("review_punch_correction", {
    p_correction_id: correctionId,
    p_decision: decision,
    p_response: response,
  });
  if (error) {
    console.error("Could not review punch correction", error);
    feedback(errorText(error, "Não foi possível registrar sua decisão."), "error");
    return;
  }
  await loadTimesheet();
  showToast(decision === "accepted" ? "Correção aceita e registrada no espelho." : "Correção rejeitada; o registro original foi mantido.");
}

async function reviewAttendanceAdjustment(adjustmentId: string, decision: "accepted" | "rejected"): Promise<void> {
  if (!supabase || !state.user) return;
  let response: string | null = null;
  if (decision === "accepted") {
    const confirmed = await confirmLightbox({
      eyebrow: "Revisão de espelho",
      title: "Aceitar lançamento manual?",
      description: "O lançamento proposto pela administração será aplicado ao seu espelho mensal.",
      tone: "primary",
      confirmLabel: "Aceitar lançamento",
    });
    if (!confirmed) return;
  } else {
    const enteredReason = await promptLightbox({
      eyebrow: "Revisão de espelho",
      title: "Rejeitar lançamento manual?",
      description: "O lançamento proposto será recusado e não alterará seu espelho mensal.",
      tone: "danger",
      confirmLabel: "Rejeitar lançamento",
      input: {
        label: "Motivo da rejeição (opcional)",
        placeholder: "Se desejar, informe o motivo para a administração...",
        required: false,
        maxLength: 500,
        helperText: "Opcional · até 500 caracteres.",
      },
    });
    if (enteredReason === null) return;
    response = enteredReason || null;
  }
  const { error } = await supabase.rpc("review_attendance_adjustment", {
    p_adjustment_id: adjustmentId,
    p_decision: decision,
    p_response: response,
  });
  if (error) {
    console.error("Could not review attendance adjustment", error);
    feedback(errorText(error, "Não foi possível registrar sua decisão."), "error");
    return;
  }
  await loadTimesheet();
  showToast(decision === "accepted" ? "Lançamento aceito." : "Lançamento rejeitado.");
}

function captureSignatureLocation(): Promise<LocationResult> {
  if (!navigator.geolocation) {
    return Promise.resolve({ latitude: null, longitude: null, accuracyMeters: null, status: "unavailable" });
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const valid = Number.isFinite(coords.latitude)
          && Number.isFinite(coords.longitude)
          && Number.isFinite(coords.accuracy)
          && coords.latitude >= -90
          && coords.latitude <= 90
          && coords.longitude >= -180
          && coords.longitude <= 180
          && coords.accuracy >= 0
          && coords.accuracy <= 100000;
        resolve(valid
          ? {
            latitude: coords.latitude,
            longitude: coords.longitude,
            accuracyMeters: coords.accuracy,
            status: "captured",
          }
          : { latitude: null, longitude: null, accuracyMeters: null, status: "unavailable" });
      },
      (error) => resolve({
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        status: error.code === error.PERMISSION_DENIED ? "denied" : "unavailable",
      }),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
    );
  });
}

async function signMonthlyTimesheet(includeLocation: boolean): Promise<void> {
  if (!supabase || !state.session) return;
  const member = timesheetMember();
  if (!member || member.user_id !== state.user?.id) {
    feedback("Somente o próprio colaborador pode registrar o aceite do espelho.", "error");
    return;
  }
  const details = "O GISP Dot registrará a confirmação autenticada, o horário do servidor, o IP recebido pela plataforma e informações do navegador. "
    + (includeLocation
      ? "O navegador também solicitará a localização, se disponível; ela é opcional e a assinatura será registrada mesmo se for negada ou falhar. "
      : "Você optou por não compartilhar sua localização. ")
    + "Este registro eletrônico não é uma assinatura qualificada ICP-Brasil e não garante, por si só, validade jurídica em qualquer contexto.";
  const confirmed = await confirmLightbox({
    eyebrow: "Aceite eletrônico",
    title: "Confirmar espelho deste mês?",
    description: "Confirmo que revisei o espelho deste mês e aceito o conteúdo identificado pelo hash exibido.",
    details,
    tone: "primary",
    confirmLabel: "Confirmar aceite",
  });
  if (!confirmed) return;
  const location = includeLocation
    ? await captureSignatureLocation()
    : { latitude: null, longitude: null, accuracyMeters: null, status: "not_requested" as const };
  const { data, error } = await supabase.functions.invoke("sign-timesheet", {
    body: {
      member_id: member.id,
      month_start: `${state.timesheetMonth}-01`,
      expected_fingerprint: state.timesheetFingerprint,
      location_status: location.status,
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy_meters: location.accuracyMeters,
    },
  });
  if (error) {
    console.error("Could not sign monthly timesheet", error);
    if (error instanceof FunctionsHttpError) {
      const details = await error.context.json().catch(() => null) as { message?: string } | null;
      feedback(details?.message || "A plataforma recusou o registro do aceite.", "error");
      return;
    }
    if (error instanceof FunctionsRelayError) {
      feedback("Não foi possível iniciar a função de assinatura. Publique a Edge Function sign-timesheet.", "error");
      return;
    }
    if (error instanceof FunctionsFetchError) {
      feedback("Não foi possível conectar à função de assinatura. Verifique a rede e tente novamente.", "error");
      return;
    }
    feedback(errorText(error, "Não foi possível registrar o aceite do espelho."), "error");
    return;
  }
  if (!data || typeof data.signature_id !== "string") {
    console.error("Signature endpoint returned an invalid response", data);
    feedback("A plataforma não confirmou o registro da assinatura. Atualize o espelho antes de tentar novamente.", "error");
    return;
  }
  await loadTimesheet();
  showToast("Registro eletrônico do espelho confirmado.");
}

async function handleForm(form: HTMLFormElement): Promise<void> {
  if (!supabase) return;
  const formType = form.dataset.form;
  const values = new FormData(form);
  setFormBusy(form, true);
  clearFeedback();
  try {
    if (formType === "login") {
      const { error } = await supabase.auth.signInWithPassword({
        email: String(values.get("email")),
        password: String(values.get("password")),
      });
      if (error) throw error;
      setBrowserRoute(loginRedirectPath(), true);
      applyLocationToState();
      return;
    }
    if (formType === "signup") {
      const { data, error } = await supabase.auth.signUp({
        email: String(values.get("email")),
        password: String(values.get("password")),
        options: {
          data: { full_name: String(values.get("full_name")).trim() },
          emailRedirectTo: `${window.location.origin}/painel`,
        },
      });
      if (error) throw error;
      if (data.session) {
        state.session = data.session;
        state.user = data.user;
        setBrowserRoute("/painel", true);
        applyLocationToState();
        await loadAuthenticatedUser(data.user!);
      } else {
        feedback("Conta criada. Confirme o endereço de e-mail e depois entre para configurar a empresa.");
      }
      return;
    }
    if (formType === "forgot") {
      const { error } = await supabase.auth.resetPasswordForEmail(String(values.get("email")), {
        redirectTo: `${window.location.origin}/redefinir-senha`,
      });
      if (error) throw error;
      feedback("Se o e-mail estiver cadastrado, você receberá um link de recuperação.");
      return;
    }
    if (formType === "reset-password") {
      const { data, error } = await supabase.auth.updateUser({
        password: String(values.get("password")),
        data: { gisp_password_setup: false },
      });
      if (error) throw error;
      state.resetRequired = false;
      state.needsInitialPassword = false;
      state.user = data.user;
      state.authView = "login";
      setBrowserRoute("/painel", true);
      applyLocationToState();
      await loadAuthenticatedUser(state.user!);
      feedback("Senha atualizada com sucesso.");
      return;
    }
    if (formType === "create-company") {
      const { data, error } = await supabase.rpc("create_company", {
        p_name: String(values.get("company_name")).trim(),
        p_timezone: String(values.get("timezone")),
      });
      if (error) throw error;
      const companyId = data as string;
      state.feedback = "";
      await loadAuthenticatedUser(state.user!);
      if (state.selectedMembership?.company_id !== companyId) {
        const newMembership = state.memberships.find((item) => item.company_id === companyId);
        if (newMembership) await loadWorkspace(newMembership);
      }
      return;
    }
    if (formType === "invite-member") {
      if (!state.company) throw new Error("Empresa não selecionada.");
      const { data, error } = await supabase.functions.invoke("invite-member", {
        body: {
          company_id: state.company.id,
          email: String(values.get("email")).trim().toLowerCase(),
          full_name: String(values.get("full_name")).trim(),
          schedule_id: String(values.get("schedule_id")) || null,
        },
      });
      if (error instanceof FunctionsHttpError) {
        const details = await error.context.json().catch(() => null) as { message?: string } | null;
        throw new Error(details?.message || "O servidor recusou o convite. Confira as configurações do Supabase.");
      }
      if (error instanceof FunctionsRelayError) {
        throw new Error(`O Supabase não conseguiu iniciar a função de convites (${error.message}). Publique a Edge Function invite-member.`);
      }
      if (error instanceof FunctionsFetchError) {
        throw new Error("Não foi possível conectar à função de convites. Verifique a rede e a configuração CORS.");
      }
      if (error) throw error;
      await refreshWorkspace();
      feedback(data?.added
        ? "Colaborador adicionado. Ele já pode entrar com a conta existente e completar a ficha em Meu perfil."
        : "Convite enviado por e-mail. Após aceitar e entrar, a pessoa poderá completar a ficha em Meu perfil.");
      return;
    }
    if (formType === "save-platform-config") {
      if (!state.isPlatformSuperadmin) throw new Error("Somente um superadministrador pode alterar esta configuração.");
      const { data, error } = await supabase.functions.invoke("platform-config", {
        body: {
          action: "save",
          base_url: String(values.get("base_url") ?? ""),
          admin_token: String(values.get("admin_token") ?? ""),
        },
      });
      if (error instanceof FunctionsHttpError) {
        const details = await error.context.json().catch(() => null) as { message?: string } | null;
        throw new Error(details?.message || "O servidor recusou a configuração Uazapi.");
      }
      if (error instanceof FunctionsRelayError) {
        throw new Error("Não foi possível iniciar a função platform-config. Publique a Edge Function no Supabase.");
      }
      if (error instanceof FunctionsFetchError) {
        throw new Error("Não foi possível conectar à Edge Function platform-config.");
      }
      if (error) throw error;
      if (data?.error) throw new Error(data.message || "Não foi possível salvar a configuração Uazapi.");
      if (data?.saved !== true || typeof data.base_url !== "string" || data.token_configured !== true) {
        throw new Error("O servidor não confirmou o salvamento da configuração Uazapi.");
      }
      state.platformConfig = {
        base_url: data.base_url,
        token_configured: data.token_configured,
      };
      if (data.instance_reset === true) {
        state.uazapiInstance = {
          instance_exists: false,
          instance_name: null,
          webhook_configured: false,
          connected: false,
          phone_number: null,
          profile_name: "",
          qrcode: "",
          paircode: "",
          status: "disconnected",
        };
      }
      state.feedback = "Configuração Uazapi salva com segurança.";
      state.feedbackType = "success";
      renderWorkspace();
      return;
    }
    if (formType === "save-meta-whatsapp-config") {
      if (!state.isPlatformSuperadmin) throw new Error("Somente um superadministrador pode alterar esta configuração.");
      const accessToken = String(values.get("access_token") ?? "").trim();
      const appSecret = String(values.get("app_secret") ?? "").trim();
      const verifyToken = String(values.get("webhook_verify_token") ?? "").trim();
      const result = await invokeMetaWhatsAppAdmin("save", {
        phone_number_id: String(values.get("phone_number_id") ?? "").trim(),
        waba_id: String(values.get("waba_id") ?? "").trim(),
        access_token: accessToken,
        app_secret: appSecret,
        webhook_verify_token: verifyToken,
      });
      if (result.saved !== true) throw new Error("O servidor não confirmou o salvamento da configuração Meta.");
      state.metaWhatsAppConfig = {
        ...state.metaWhatsAppConfig,
        configured: true,
        phone_number_id: String(values.get("phone_number_id") ?? "").trim(),
        waba_id: String(values.get("waba_id") ?? "").trim(),
        graph_api_version: "v27.0",
        access_token_configured: state.metaWhatsAppConfig.access_token_configured || Boolean(accessToken),
        app_secret_configured: state.metaWhatsAppConfig.app_secret_configured || Boolean(appSecret),
        webhook_verify_token_configured: state.metaWhatsAppConfig.webhook_verify_token_configured || Boolean(verifyToken),
        webhook_url: typeof result.webhook_url === "string" ? result.webhook_url : state.metaWhatsAppConfig.webhook_url,
      };
      state.feedback = "Configuração Meta salva com segurança.";
      state.feedbackType = "success";
      renderWorkspace();
      return;
    }
    if (formType === "create-schedule") {
      if (!state.company) throw new Error("Empresa não selecionada.");
      const patternType = String(values.get("pattern_type"));
      const shiftDurationMinutes = Math.round(Number(values.get("shift_duration_hours")) * 60);
      if (!Number.isInteger(shiftDurationMinutes) || shiftDurationMinutes < 60 || shiftDurationMinutes > 1440) {
        throw new Error("A duração da jornada deve ficar entre 1 e 24 horas.");
      }
      const workingDays = patternType === "cycle"
        ? [0, 1, 2, 3, 4, 5, 6]
        : [...new Set(values.getAll("working_days").map(Number))];
      if (!workingDays.length) throw new Error("Selecione ao menos um dia de trabalho.");
      const cycleWorkDays = patternType === "cycle" ? Number(values.get("cycle_work_days")) : null;
      const cycleRestDays = patternType === "cycle" ? Number(values.get("cycle_rest_days")) : null;
      const cycleStartDate = patternType === "cycle" ? String(values.get("cycle_start_date")) : null;
      if (patternType === "cycle" && (
        !Number.isInteger(cycleWorkDays) || !Number.isInteger(cycleRestDays)
        || cycleWorkDays! < 1 || cycleWorkDays! > 31
        || cycleRestDays! < 1 || cycleRestDays! > 31
        || cycleWorkDays! + cycleRestDays! > 35
        || !/^\d{4}-\d{2}-\d{2}$/.test(cycleStartDate ?? "")
      )) {
        throw new Error("Informe dias de trabalho, dias de folga e a data do primeiro plantão do ciclo.");
      }
      const startTime = String(values.get("start_time"));
      const { error } = await supabase.from("work_schedules").insert({
        company_id: state.company.id,
        name: String(values.get("name")).trim(),
        start_time: startTime,
        end_time: endTimeForDuration(startTime, shiftDurationMinutes),
        shift_duration_minutes: shiftDurationMinutes,
        break_duration_minutes: Number(values.get("break_duration_minutes")),
        working_days: workingDays,
        cycle_work_days: cycleWorkDays,
        cycle_rest_days: cycleRestDays,
        cycle_start_date: cycleStartDate,
      });
      if (error) throw error;
      navigateToView("schedules");
      await refreshWorkspace();
      feedback("Jornada cadastrada.");
      return;
    }
    if (formType === "update-schedule") {
      if (!state.company || state.selectedMembership?.role !== "admin") throw new Error("Somente administradores podem editar jornadas.");
      const scheduleId = form.dataset.scheduleId;
      if (!scheduleId || !state.schedules.some((schedule) => schedule.id === scheduleId)) {
        throw new Error("A jornada selecionada não foi encontrada. Atualize a página e tente novamente.");
      }
      const patternType = String(values.get("pattern_type"));
      const shiftDurationMinutes = Math.round(Number(values.get("shift_duration_hours")) * 60);
      if (!Number.isInteger(shiftDurationMinutes) || shiftDurationMinutes < 60 || shiftDurationMinutes > 1440) {
        throw new Error("A duração da jornada deve ficar entre 1 e 24 horas.");
      }
      const workingDays = patternType === "cycle"
        ? [0, 1, 2, 3, 4, 5, 6]
        : [...new Set(values.getAll("working_days").map(Number))];
      if (!workingDays.length) throw new Error("Selecione ao menos um dia de trabalho.");
      const cycleWorkDays = patternType === "cycle" ? Number(values.get("cycle_work_days")) : null;
      const cycleRestDays = patternType === "cycle" ? Number(values.get("cycle_rest_days")) : null;
      const cycleStartDate = patternType === "cycle" ? String(values.get("cycle_start_date")) : null;
      if (patternType === "cycle" && (
        !Number.isInteger(cycleWorkDays) || !Number.isInteger(cycleRestDays)
        || cycleWorkDays! < 1 || cycleWorkDays! > 31
        || cycleRestDays! < 1 || cycleRestDays! > 31
        || cycleWorkDays! + cycleRestDays! > 35
        || !/^\d{4}-\d{2}-\d{2}$/.test(cycleStartDate ?? "")
      )) {
        throw new Error("Informe dias de trabalho, dias de folga e a data do primeiro plantão do ciclo.");
      }
      const startTime = String(values.get("start_time"));
      const { error } = await supabase.from("work_schedules").update({
        name: String(values.get("name")).trim(),
        start_time: startTime,
        end_time: endTimeForDuration(startTime, shiftDurationMinutes),
        shift_duration_minutes: shiftDurationMinutes,
        break_duration_minutes: Number(values.get("break_duration_minutes")),
        working_days: workingDays,
        cycle_work_days: cycleWorkDays,
        cycle_rest_days: cycleRestDays,
        cycle_start_date: cycleStartDate,
      }).eq("company_id", state.company.id).eq("id", scheduleId);
      if (error) throw error;
      state.editingScheduleId = null;
      await refreshWorkspace();
      showToast("Jornada atualizada.");
      return;
    }
    if (formType === "propose-punch-correction") {
      const eventId = form.dataset.eventId;
      if (!eventId || state.selectedMembership?.role !== "admin") throw new Error("Somente administradores podem propor correções.");
      const { error } = await supabase.rpc("propose_punch_correction", {
        p_punch_event_id: eventId,
        p_event_type: String(values.get("event_type")),
        p_local_happened_at: String(values.get("local_happened_at")),
        p_reason: String(values.get("reason")).trim(),
      });
      if (error) throw error;
      await loadTimesheet();
      showToast("Solicitação enviada ao colaborador para aceite.");
      return;
    }
    if (formType === "propose-missing-punch") {
      if (state.selectedMembership?.role !== "admin" || !state.timesheetMemberId) {
        throw new Error("Somente administradores podem propor uma marcação ausente.");
      }
      const { error } = await supabase.rpc("propose_missing_punch", {
        p_member_id: state.timesheetMemberId,
        p_work_date: form.dataset.workDate,
        p_event_type: String(values.get("event_type")),
        p_local_happened_at: String(values.get("local_happened_at")),
        p_reason: String(values.get("reason")).trim(),
      });
      if (error) throw error;
      await loadTimesheet();
      showToast("Marcação proposta e enviada ao colaborador para aceite.");
      return;
    }
    if (formType === "propose-attendance-adjustment") {
      if (state.selectedMembership?.role !== "admin" || !state.timesheetMemberId) {
        throw new Error("Somente administradores podem criar lançamentos manuais.");
      }
      const minutes = Number(values.get("minutes"));
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        throw new Error("Informe a duração em minutos, entre 1 e 1440.");
      }
      const { error } = await supabase.rpc("propose_attendance_adjustment", {
        p_member_id: state.timesheetMemberId,
        p_work_date: form.dataset.workDate,
        p_adjustment_type: String(values.get("adjustment_type")),
        p_minutes: minutes,
        p_reason: String(values.get("reason")).trim(),
      });
      if (error) throw error;
      await loadTimesheet();
      showToast("Lançamento manual enviado ao colaborador para aceite.");
      return;
    }
    if (formType === "update-member-name") {
      const memberId = form.dataset.memberId;
      if (!memberId || state.selectedMembership?.role !== "admin") {
        throw new Error("Somente administradores podem atualizar o nome do colaborador.");
      }
      const { error } = await supabase.rpc("update_company_member_name", {
        p_member_id: memberId,
        p_full_name: String(values.get("full_name") ?? "").trim(),
      });
      if (error) throw error;
      await refreshWorkspace();
      showToast("Nome do colaborador atualizado.");
      return;
    }
    if (formType === "save-employee-profile" || formType === "save-employee-compensation") {
      const memberId = form.dataset.memberId;
      if (!memberId) throw new Error("Não foi possível identificar o vínculo da ficha.");
      const payload = Object.fromEntries(
        [...values.entries()]
          .filter(([key]) => key !== "ctps_digital")
          .map(([key, value]) => [key, String(value)]),
      );
      if (formType === "save-employee-profile") {
        payload.ctps_digital = String(values.has("ctps_digital"));
      }
      const rpcName = formType === "save-employee-profile"
        ? "save_employee_profile"
        : "save_employee_compensation";
      const { error } = await supabase.rpc(rpcName, {
        p_member_id: memberId,
        p_data: payload,
      });
      if (error) throw error;
      await refreshWorkspace();
      showToast(formType === "save-employee-profile" ? "Ficha trabalhista salva." : "Dados financeiros atualizados.");
    }
  } catch (error) {
    console.error(`Form action failed (${formType})`, error);
    feedback(errorText(error, "Não foi possível concluir a operação. Tente novamente."), "error");
  } finally {
    if (form.isConnected) setFormBusy(form, false);
  }
}

function stopSelfieCamera(): void {
  state.selfieStream?.getTracks().forEach((track) => track.stop());
  state.selfieStream = null;
}

function resetSelfieCapture(): void {
  stopSelfieCamera();
  if (state.selfiePreviewUrl) URL.revokeObjectURL(state.selfiePreviewUrl);
  state.selfiePreviewUrl = "";
  state.selfieBlob = null;
  state.selfiePunchType = null;
}

function openSelfieCapture(type: PunchType): void {
  if (!state.company?.selfie_capture_enabled || state.selectedMembership?.role !== "employee") return;
  state.selfiePunchType = type;
  state.selfieBlob = null;
  renderWorkspace();
}

async function startSelfieCamera(): Promise<void> {
  const errorLabel = root.querySelector<HTMLElement>("#selfie-error");
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Seu navegador não oferece acesso à câmera. Você ainda pode registrar sem selfie.");
    }
    stopSelfieCamera();
    state.selfieStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "user" }, width: { ideal: 1280 }, height: { ideal: 1280 } },
    });
    const video = root.querySelector<HTMLVideoElement>("#selfie-video");
    const captureButton = root.querySelector<HTMLButtonElement>("[data-action='capture-selfie']");
    if (!video || !captureButton) throw new Error("Não foi possível iniciar a prévia da câmera.");
    video.srcObject = state.selfieStream;
    video.hidden = false;
    await video.play();
    captureButton.hidden = false;
    const startButton = root.querySelector<HTMLButtonElement>("[data-action='start-selfie-camera']");
    if (startButton) startButton.hidden = true;
    if (errorLabel) errorLabel.textContent = "";
  } catch (error) {
    stopSelfieCamera();
    console.error("Could not start punch selfie camera", error);
    if (errorLabel) errorLabel.textContent = error instanceof Error
      ? error.message
      : "Não foi possível acessar a câmera. Você pode registrar sem selfie.";
  }
}

function captureSelfie(): void {
  const video = root.querySelector<HTMLVideoElement>("#selfie-video");
  const errorLabel = root.querySelector<HTMLElement>("#selfie-error");
  if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
    if (errorLabel) errorLabel.textContent = "A câmera ainda não está pronta. Tente novamente ou registre sem selfie.";
    return;
  }
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) {
    if (errorLabel) errorLabel.textContent = "Não foi possível preparar a imagem. Você pode registrar sem selfie.";
    return;
  }
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  canvas.toBlob((blob) => {
    if (!blob) {
      if (errorLabel) errorLabel.textContent = "Não foi possível capturar a foto. Você pode registrar sem selfie.";
      return;
    }
    if (blob.size > 3 * 1024 * 1024) {
      if (errorLabel) errorLabel.textContent = "A imagem ficou maior que 3 MB. Tire outra foto ou registre sem selfie.";
      return;
    }
    stopSelfieCamera();
    state.selfieBlob = blob;
    state.selfiePreviewUrl = URL.createObjectURL(blob);
    const preview = root.querySelector<HTMLImageElement>("#selfie-image-preview");
    const captureButton = root.querySelector<HTMLButtonElement>("[data-action='capture-selfie']");
    const retryButton = root.querySelector<HTMLButtonElement>("[data-action='retry-selfie']");
    const submitButton = root.querySelector<HTMLButtonElement>("[data-action='submit-selfie-punch']");
    const startButton = root.querySelector<HTMLButtonElement>("[data-action='start-selfie-camera']");
    if (preview) {
      preview.src = state.selfiePreviewUrl;
      preview.hidden = false;
    }
    if (video) video.hidden = true;
    if (captureButton) captureButton.hidden = true;
    if (retryButton) retryButton.hidden = false;
    if (startButton) startButton.hidden = true;
    const punchType = state.selfiePunchType;
    if (submitButton && punchType) submitButton.textContent = `Registrar ${eventName(punchType).toLowerCase()} com selfie`;
    if (errorLabel) errorLabel.textContent = "";
  }, "image/jpeg", 0.82);
}

function cancelSelfieCapture(): void {
  resetSelfieCapture();
  renderWorkspace();
}

async function submitSelfiePunch(): Promise<void> {
  const type = state.selfiePunchType;
  if (!type) return;
  const blob = state.selfieBlob;
  resetSelfieCapture();
  renderWorkspace();
  await registerPunch(type, blob);
}

async function setSelfieCaptureEnabled(enabled: boolean, checkbox: HTMLInputElement): Promise<void> {
  if (!supabase || !state.company || state.selectedMembership?.role !== "admin") return;
  checkbox.disabled = true;
  const { error } = await supabase.rpc("set_company_selfie_capture_enabled", {
    p_company_id: state.company.id,
    p_enabled: enabled,
  });
  checkbox.disabled = false;
  if (error) {
    console.error("Could not update company selfie capture setting", error);
    checkbox.checked = !enabled;
    feedback(errorText(error, "Não foi possível atualizar a opção de selfie."), "error");
    return;
  }
  state.company.selfie_capture_enabled = enabled;
  showToast(enabled ? "Captura opcional de selfie ativada." : "Captura opcional de selfie desativada.");
}

async function registerPunch(type: PunchType, selfieBlob: Blob | null = null): Promise<void> {
  if (!supabase || !state.company) return;
  const companyId = state.company.id;
  clearFeedback();
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-punch], [data-request-selfie]")];
  const originalLabels = new Map(buttons.map((button) => [button, button.innerHTML]));
  for (const button of buttons) {
    button.disabled = true;
    if ((button.dataset.punch ?? button.dataset.requestSelfie) === type) button.textContent = "Obtendo localização...";
  }
  const location = await captureLocation();
  const { data: createdEvent, error } = await supabase.rpc("register_punch", {
    p_company_id: companyId,
    p_event_type: type,
    p_latitude: location.latitude,
    p_longitude: location.longitude,
    p_accuracy_meters: location.accuracyMeters,
    p_location_status: location.status,
  });
  if (error) {
    console.error("Punch registration failed", error);
    if (error.message === "invalid_punch_transition") {
      await refreshWorkspace();
      if (!state.feedbackType) {
        feedback("As marcações mudaram desde a última atualização. Confira a próxima etapa exibida antes de tentar novamente.", "error");
      }
      return;
    }
    feedback(displayError(error, "Não foi possível registrar o ponto."), "error");
    for (const button of buttons) {
      button.disabled = false;
      button.innerHTML = originalLabels.get(button) ?? button.innerHTML;
    }
    return;
  }
  let selfieSaved = false;
  if (selfieBlob && state.company.selfie_capture_enabled && state.selectedMembership) {
    try {
      const event = (Array.isArray(createdEvent) ? createdEvent[0] : createdEvent) as PunchEvent | null;
      if (!event?.id) throw new Error("A marcação foi registrada, mas não foi possível identificar o evento para anexar a selfie.");
      const objectName = `${companyId}/${state.selectedMembership.id}/${event.id}/selfie-${crypto.randomUUID()}.jpg`;
      const { error: reserveError } = await supabase.rpc("attach_punch_selfie", {
        p_punch_event_id: event.id,
        p_object_name: objectName,
      });
      if (reserveError) throw reserveError;
      const { error: uploadError } = await supabase.storage.from("punch-selfies").upload(objectName, selfieBlob, {
        contentType: "image/jpeg",
        upsert: false,
      });
      if (uploadError) throw uploadError;
      const { error: confirmationError } = await supabase.rpc("confirm_punch_selfie_upload", {
        p_object_name: objectName,
      });
      if (confirmationError) throw confirmationError;
      selfieSaved = true;
    } catch (error) {
      console.error("Punch was saved, but selfie upload failed", error);
    }
  }
  await refreshWorkspace();
  const suffix = location.status === "captured"
    ? ` GPS registrado com precisão de ±${Math.round(location.accuracyMeters!)} m.`
    : ` Registrado sem GPS (${locationStatusText(location.status)}).`;
  const selfieNote = selfieBlob
    ? selfieSaved ? " Selfie anexada." : " A selfie não foi salva; a marcação continua registrada."
    : "";
  showToast(`${eventName(type)}.${suffix}${selfieNote}`);
}

type LocationResult = {
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  status: PunchEvent["location_status"];
};

function locationStatusText(status: LocationResult["status"]): string {
  return ({
    captured: "localização capturada",
    denied: "permissão negada",
    unavailable: "GPS indisponível",
    timeout: "tempo esgotado",
    not_requested: "não solicitada",
  })[status];
}

function captureLocation(): Promise<LocationResult> {
  if (!navigator.geolocation) {
    return Promise.resolve({ latitude: null, longitude: null, accuracyMeters: null, status: "unavailable" });
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const valid = Number.isFinite(coords.latitude)
          && Number.isFinite(coords.longitude)
          && Number.isFinite(coords.accuracy)
          && coords.latitude >= -90
          && coords.latitude <= 90
          && coords.longitude >= -180
          && coords.longitude <= 180
          && coords.accuracy >= 0
          && coords.accuracy <= 100000;
        if (!valid) {
          resolve({ latitude: null, longitude: null, accuracyMeters: null, status: "unavailable" });
          return;
        }
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracyMeters: coords.accuracy,
          status: "captured",
        });
      },
      (error) => {
        const status = error.code === error.PERMISSION_DENIED
          ? "denied"
          : error.code === error.TIMEOUT ? "timeout" : "unavailable";
        resolve({ latitude: null, longitude: null, accuracyMeters: null, status });
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
    );
  });
}

let toastTimer = 0;
function showToast(message: string): void {
  let toast = document.getElementById("global-toast") as HTMLDivElement | null;
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "global-toast";
    toast.className = "toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast?.classList.remove("show"), 2800);
}

function loadCurrentViewData(): void {
  if (state.view === "timesheet" || state.view === "adjustments") void loadTimesheet();
  if (state.view === "whatsapp") void loadWhatsappLinkStatus();
  if (isPlatformDashboard()) void loadPlatformWorkspace();
}

function handleBrowserNavigation(): void {
  let route = applyLocationToState();
  canonicalizeLegacyPath(route);
  if (canonicalizeCompanyDashboardPath()) route = applyLocationToState();
  if (!state.session) {
    if (route.kind === "view" || route.kind === "onboarding") {
      const requestedPath = `${window.location.pathname}${window.location.search}`;
      setBrowserRoute(`/entrar?next=${encodeURIComponent(requestedPath)}`, true);
      state.authView = "login";
    } else if (route.kind === "auth" && route.view === "reset-password") {
      setBrowserRoute("/recuperar-senha", true);
      state.authView = "forgot";
    }
    renderAuth();
    return;
  }
  if (route.kind === "auth") {
    if (route.view === "reset-password") {
      state.resetRequired = true;
      renderPasswordReset();
      return;
    }
    setBrowserRoute(loginRedirectPath(), true);
    route = applyLocationToState();
  } else if (route.kind === "root") {
    setBrowserRoute("/painel", true);
    route = applyLocationToState();
  }
  if (route.kind === "onboarding" && state.memberships.length) {
    navigateToView("overview", true);
    route = routeFromPath(window.location.pathname);
  }
  if (
    route.kind === "view"
    && state.selectedMembership?.role !== "admin"
    && !["overview", "profile", "timesheet", "whatsapp"].includes(route.view)
    && !(route.view === "adjustments" && canManageOccurrences())
    && !(route.view === "platform" && state.isPlatformSuperadmin)
  ) {
    state.profileMemberId = null;
    navigateToView("overview", true);
    route = routeFromPath(window.location.pathname);
  }
  if (route.kind === "view" && route.view === "profile" && route.profileMemberId
    && state.selectedMembership?.role !== "admin") {
    state.profileMemberId = null;
    setBrowserRoute("/perfil", true);
    route = routeFromPath(window.location.pathname);
  }
  if (route.kind === "view" && route.view === "platform" && !state.isPlatformSuperadmin) {
    navigateToView("overview", true);
  }
  render();
  if (!state.loading) loadCurrentViewData();
}

root.addEventListener("submit", (event) => {
  const form = (event.target as HTMLElement).closest<HTMLFormElement>("form[data-form]");
  if (!form) return;
  event.preventDefault();
  void handleForm(form);
});

root.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  if (target.classList.contains("modal-backdrop")) {
    cancelSelfieCapture();
    return;
  }
  const requestedPunchType = target.closest<HTMLElement>("[data-request-selfie]")?.dataset.requestSelfie as PunchType | undefined;
  if (requestedPunchType) {
    openSelfieCapture(requestedPunchType);
    return;
  }
  const correctionDecision = target.closest<HTMLElement>("[data-correction-decision]");
  if (correctionDecision?.dataset.correctionId && state.selectedMembership?.user_id === state.user?.id) {
    const decision = correctionDecision.dataset.correctionDecision;
    if (decision === "accepted" || decision === "rejected") {
      void reviewPunchCorrection(correctionDecision.dataset.correctionId, decision);
    }
    return;
  }
  const adjustmentDecision = target.closest<HTMLElement>("[data-adjustment-decision]");
  if (adjustmentDecision?.dataset.adjustmentId && state.selectedMembership?.user_id === state.user?.id) {
    const decision = adjustmentDecision.dataset.adjustmentDecision;
    if (decision === "accepted" || decision === "rejected") {
      void reviewAttendanceAdjustment(adjustmentDecision.dataset.adjustmentId, decision);
    }
    return;
  }
  const scheduleAction = target.closest<HTMLElement>("[data-action][data-schedule-id]");
  if (scheduleAction?.dataset.scheduleId && state.selectedMembership?.role === "admin") {
    if (scheduleAction.dataset.action === "edit-schedule") {
      state.editingScheduleId = scheduleAction.dataset.scheduleId;
      renderWorkspace();
    } else if (scheduleAction.dataset.action === "archive-schedule") {
      void setScheduleActive(scheduleAction.dataset.scheduleId, false);
    } else if (scheduleAction.dataset.action === "restore-schedule") {
      void setScheduleActive(scheduleAction.dataset.scheduleId, true);
    }
    return;
  }
  const removeBadge = target.closest<HTMLElement>("[data-remove-badge]")?.dataset.removeBadge;
  if (removeBadge) {
    void removeBadgePhoto(removeBadge);
    return;
  }
  const memberProfileId = target.closest<HTMLElement>("[data-member-profile]")?.dataset.memberProfile;
  if (memberProfileId && state.selectedMembership?.role === "admin") {
    state.profileMemberId = memberProfileId;
    navigateToView("profile");
    state.menuOpen = false;
    clearFeedback();
    renderWorkspace();
    return;
  }
  const companyStatusButton = target.closest<HTMLElement>("[data-company-status]");
  if (companyStatusButton?.dataset.companyId && state.isPlatformSuperadmin) {
    void updatePlatformCompanyStatus(
      companyStatusButton.dataset.companyId,
      companyStatusButton.dataset.companyStatus as "active" | "suspended",
    );
    return;
  }
  const viewButton = target.closest<HTMLElement>("[data-view]");
  if (viewButton && (
    state.selectedMembership?.role === "admin"
    || viewButton.dataset.view === "overview"
    || viewButton.dataset.view === "profile"
    || viewButton.dataset.view === "timesheet"
    || (viewButton.dataset.view === "adjustments" && canManageOccurrences())
    || viewButton.dataset.view === "whatsapp"
    || (viewButton.dataset.view === "platform" && state.isPlatformSuperadmin)
  )) {
    const nextView = viewButton.dataset.view as View;
    if (nextView === "profile" && state.selectedMembership?.role === "admin") {
      state.profileMemberId = null;
    }
    navigateToView(nextView);
    if (state.view === "profile" && state.selectedMembership?.role === "admin") {
      state.profileMemberId = null;
    }
    if ((state.view === "timesheet" || state.view === "adjustments") && state.selectedMembership?.role === "admin") {
      state.timesheetMemberId = "";
    }
    state.menuOpen = false;
    clearFeedback();
    renderWorkspace();
    if (state.view === "timesheet" || state.view === "adjustments") void loadTimesheet();
    if (state.view === "whatsapp") void loadWhatsappLinkStatus();
    if (isPlatformDashboard()) void loadPlatformWorkspace();
    return;
  }
  const authButton = target.closest<HTMLElement>("[data-auth-view]");
  if (authButton) {
    state.authView = authButton.dataset.authView as AppState["authView"];
    setBrowserRoute(`/${state.authView === "forgot" ? "recuperar-senha" : state.authView === "signup" ? "cadastro" : "entrar"}`, false);
    clearFeedback();
    renderAuth();
    return;
  }
  const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
  if (action === "cancel-selfie-capture") {
    cancelSelfieCapture();
  } else if (action === "start-selfie-camera") {
    void startSelfieCamera();
  } else if (action === "capture-selfie") {
    captureSelfie();
  } else if (action === "retry-selfie") {
    stopSelfieCamera();
    if (state.selfiePreviewUrl) URL.revokeObjectURL(state.selfiePreviewUrl);
    state.selfiePreviewUrl = "";
    state.selfieBlob = null;
    renderWorkspace();
    void startSelfieCamera();
  } else if (action === "submit-selfie-punch") {
    void submitSelfiePunch();
  } else if (action === "theme") {
    setTheme(state.theme === "light" ? "dark" : "light");
    renderWorkspace();
  } else if (action === "signout") {
    void supabase?.auth.signOut().then(({ error }) => {
      if (error) {
        console.error("Could not sign out", error);
        feedback("Não foi possível encerrar a sessão. Tente novamente.", "error");
      }
    });
  } else if (action === "retry-workspace" && state.selectedMembership) {
    void loadWorkspace(state.selectedMembership);
  } else if (action === "open-menu") {
    state.menuOpen = true;
    renderWorkspace();
  } else if (action === "close-menu") {
    state.menuOpen = false;
    renderWorkspace();
  } else if (action === "focus-invite") {
    document.getElementById("invite-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    document.querySelector<HTMLInputElement>("#invite-name")?.focus({ preventScroll: true });
  } else if (action === "refresh-platform" && state.isPlatformSuperadmin) {
    void loadPlatformWorkspace();
  } else if (action === "create-uazapi-instance" && state.isPlatformSuperadmin) {
    void runUazapiAdminAction("create-instance");
  } else if (action === "connect-uazapi" && state.isPlatformSuperadmin) {
    void runUazapiAdminAction("connect");
  } else if (action === "refresh-uazapi-status" && state.isPlatformSuperadmin) {
    void runUazapiAdminAction("status");
  } else if (action === "test-meta-whatsapp" && state.isPlatformSuperadmin) {
    void runMetaWhatsAppAdminAction("test");
  } else if (action === "subscribe-meta-webhook" && state.isPlatformSuperadmin) {
    void runMetaWhatsAppAdminAction("subscribe");
  } else if (action === "activate-meta-whatsapp" && state.isPlatformSuperadmin) {
    void runMetaWhatsAppAdminAction("activate_meta");
  } else if (action === "activate-uazapi" && state.isPlatformSuperadmin) {
    void runMetaWhatsAppAdminAction("activate_uazapi");
  } else if (action === "refresh-meta-templates" && state.isPlatformSuperadmin) {
    void runMetaWhatsAppAdminAction("templates");
  } else if (action === "submit-meta-templates" && state.isPlatformSuperadmin) {
    void runMetaWhatsAppAdminAction("submit_suggested_templates");
  } else if (action === "refresh-whatsapp-link") {
    void loadWhatsappLinkStatus();
  } else if (action === "create-whatsapp-link") {
    void createWhatsappLinkCode();
  } else if (action === "copy-whatsapp-code") {
    if (state.whatsappLinkCode) {
      const copyBtn = target.closest<HTMLButtonElement>("[data-action='copy-whatsapp-code']");
      void copyTextToClipboard(`VINCULAR ${state.whatsappLinkCode.code}`).then((copied) => {
        if (!copied) {
          showToast("Não foi possível copiar automaticamente. Selecione o código acima.");
          return;
        }
        if (copyBtn) {
          const label = copyBtn.querySelector("span");
          if (label) {
            label.textContent = "Copiado!";
            window.setTimeout(() => {
              if (label.isConnected) label.textContent = "Copiar comando";
            }, 2000);
          }
        }
        showToast("Comando copiado. Envie no WhatsApp do GISP Dot.");
      });
    }
  } else if (action === "revoke-whatsapp-link") {
    void revokeWhatsappLink();
  } else if (action === "back-to-dashboard" && state.isPlatformSuperadmin) {
    state.view = "overview";
    setBrowserRoute(state.selectedMembership
      ? companyDashboardPath(state.selectedMembership.company_id)
      : "/painel");
    clearFeedback();
    renderWorkspace();
  } else if (action === "print-timesheet") {
    window.print();
  } else if (action === "download-timesheet") {
    downloadTimesheetCsv();
  } else if (action === "sign-timesheet") {
    void signMonthlyTimesheet(target.dataset.withLocation === "true");
  } else if (action === "cancel-schedule-edit") {
    state.editingScheduleId = null;
    renderWorkspace();
  }
  const punch = target.closest<HTMLElement>("[data-punch]")?.dataset.punch as PunchType | undefined;
  if (punch) void registerPunch(punch);
});

root.addEventListener("change", (event) => {
  const target = event.target as HTMLInputElement | HTMLSelectElement;
  if (target instanceof HTMLSelectElement && target.matches("[data-schedule-pattern]")) {
    const form = target.closest<HTMLFormElement>("form");
    const isCycle = target.value === "cycle";
    const weeklyFields = form?.querySelector<HTMLElement>("[data-schedule-weekly]");
    const cycleFields = form?.querySelector<HTMLElement>("[data-schedule-cycle]");
    if (weeklyFields) {
      weeklyFields.hidden = isCycle;
      weeklyFields.querySelectorAll<HTMLInputElement>("input").forEach((input) => {
        input.disabled = isCycle;
      });
    }
    if (cycleFields) {
      cycleFields.hidden = !isCycle;
      cycleFields.querySelectorAll<HTMLInputElement>("input").forEach((input) => {
        input.disabled = !isCycle;
        input.required = isCycle;
      });
    }
    return;
  }
  const badgeMemberId = target.dataset.badgeUpload;
  if (badgeMemberId && target instanceof HTMLInputElement && target.files?.[0]) {
    void uploadBadgePhoto(badgeMemberId, target.files[0], target);
    return;
  }
  if (target instanceof HTMLInputElement && target.matches("[data-selfie-setting]")) {
    void setSelfieCaptureEnabled(target.checked, target);
    return;
  }
  if (target.dataset.action === "switch-company") {
    const membership = state.memberships.find((item) => item.company_id === target.value);
    if (membership) {
      if (state.isPlatformSuperadmin && new URLSearchParams(window.location.search).has("empresa")) {
        setBrowserRoute(companyDashboardPath(membership.company_id), true);
      }
      void loadWorkspace(membership);
    }
    return;
  }
  if (target.dataset.action === "timesheet-month" && target instanceof HTMLInputElement) {
    state.timesheetMonth = target.value;
    void loadTimesheet();
    return;
  }
  if (target.dataset.action === "timesheet-member" && target instanceof HTMLSelectElement) {
    state.timesheetMemberId = target.value;
    void loadTimesheet();
    return;
  }
  const memberId = target.dataset.assign;
  if (memberId && supabase) {
    void (async () => {
      const { error } = await supabase.from("company_members")
        .update({ schedule_id: target.value || null })
        .eq("id", memberId)
        .eq("company_id", state.company!.id);
      if (error) {
        console.error("Could not assign schedule", error);
        feedback(displayError(error, "Não foi possível atualizar a jornada."), "error");
        return;
      }
      await refreshWorkspace();
      showToast("Jornada atualizada.");
    })();
  }
});

window.addEventListener("popstate", handleBrowserNavigation);

function updateClock(): void {
  const clock = root.querySelector<HTMLElement>("#clock-live");
  if (clock && state.company) clock.textContent = timeLabel(new Date(), state.company.timezone);
}

async function start(): Promise<void> {
  setTheme(state.theme);
  if (!supabaseConfigured || !supabase) {
    renderConfigError();
    return;
  }
  applyLocationToState();
  root.innerHTML = loadingView("Conectando ao GISP Dot...");
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION") return;
    window.setTimeout(() => {
      const previousUserId = state.user?.id;
      state.session = session;
      state.user = session?.user ?? null;
      if (event === "PASSWORD_RECOVERY" && session) {
        state.resetRequired = true;
        state.needsInitialPassword = false;
        setBrowserRoute("/redefinir-senha", true);
        state.loading = false;
        render();
        return;
      }
      if (session) {
        const route = routeFromPath(window.location.pathname);
        if (route.kind === "auth" && route.view !== "reset-password") {
          setBrowserRoute(loginRedirectPath(), true);
          applyLocationToState();
        }
        state.needsInitialPassword = Boolean(session.user.user_metadata?.gisp_password_setup);
        if (previousUserId !== session.user.id) {
          void loadAuthenticatedUser(session.user);
        }
      } else {
        state.resetRequired = false;
        state.needsInitialPassword = false;
        state.loading = false;
        state.memberships = [];
        state.selectedMembership = null;
        state.profileMemberId = null;
        state.company = null;
        state.members = [];
        state.employeeProfiles = [];
        state.employeeCompensation = [];
        state.schedules = [];
        state.events = [];
        state.editingScheduleId = null;
        state.timesheetEvents = [];
        state.timesheetCorrections = [];
        state.timesheetSignatures = [];
        state.timesheetFingerprint = "";
        state.isPlatformSuperadmin = false;
        state.platformCompanies = [];
        state.platformConfig = { base_url: "", token_configured: false };
        state.view = "overview";
        state.authView = "login";
        setBrowserRoute("/entrar", true);
        renderAuth();
      }
    }, 0);
  });
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.error("Could not restore the session", error);
    state.loading = false;
    state.feedback = "Não foi possível restaurar sua sessão. Entre novamente.";
    state.feedbackType = "error";
  }
  state.session = data.session;
  state.user = data.session?.user ?? null;
  state.needsInitialPassword = Boolean(data.session?.user.user_metadata?.gisp_password_setup);
  let route = applyLocationToState();
  canonicalizeLegacyPath(route);
  if (!state.session) {
    state.loading = false;
    if (route.kind === "view" || route.kind === "onboarding") {
      const requestedPath = `${window.location.pathname}${window.location.search}`;
      setBrowserRoute(`/entrar?next=${encodeURIComponent(requestedPath)}`, true);
      state.authView = "login";
    } else if (route.kind === "root") {
      setBrowserRoute("/entrar", true);
      state.authView = "login";
    } else if (route.kind === "auth" && route.view === "reset-password") {
      setBrowserRoute("/recuperar-senha", true);
      state.authView = "forgot";
    }
    renderAuth();
  } else {
    if (route.kind === "root" || (route.kind === "auth" && route.view !== "reset-password")) {
      setBrowserRoute(route.kind === "auth" ? loginRedirectPath() : "/painel", true);
      route = applyLocationToState();
    }
    if (route.kind === "auth" && route.view === "reset-password") {
      state.resetRequired = true;
      renderPasswordReset();
    } else if (!state.resetRequired && !state.needsInitialPassword) {
      await loadAuthenticatedUser(state.session.user);
    } else {
      state.resetRequired = true;
      setBrowserRoute("/redefinir-senha", true);
      renderPasswordReset();
    }
  }
  if (state.resetRequired) renderPasswordReset();
  window.setInterval(updateClock, 1000);
}

void start();
