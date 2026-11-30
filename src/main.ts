import type { Session, User } from "@supabase/supabase-js";
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "./supabase";
import "./style.css";

type Role = "admin" | "employee";
type View = "overview" | "team" | "schedules" | "reports" | "whatsapp";
type PunchType = "entry" | "break_start" | "break_end" | "exit";
type Company = { id: string; name: string; timezone: string };
type Membership = {
  id: string;
  company_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  status: "active" | "invited" | "suspended";
  schedule_id: string | null;
};
type Schedule = {
  id: string;
  company_id: string;
  name: string;
  start_time: string;
  end_time: string;
  break_duration_minutes: number;
  working_days: number[];
};
type PunchEvent = {
  id: string;
  company_id: string;
  member_id: string;
  event_type: PunchType;
  source: string;
  happened_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy_meters: number | null;
  location_status: "captured" | "denied" | "unavailable" | "timeout" | "not_requested";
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
  members: Membership[];
  schedules: Schedule[];
  events: PunchEvent[];
  loading: boolean;
  feedback: string;
  feedbackType: "error" | "success" | "";
  theme: "light" | "dark";
  menuOpen: boolean;
};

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
  members: [],
  schedules: [],
  events: [],
  loading: true,
  feedback: "",
  feedbackType: "",
  theme: localStorage.getItem("gisp-theme") === "dark" ? "dark" : "light",
  menuOpen: false,
};

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("App root element is missing");
const root = app;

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
};

const navItems: { id: View; label: string; symbol: keyof typeof icon }[] = [
  { id: "overview", label: "Visão geral", symbol: "grid" },
  { id: "team", label: "Colaboradores", symbol: "users" },
  { id: "schedules", label: "Jornadas", symbol: "clock" },
  { id: "reports", label: "Relatórios", symbol: "chart" },
  { id: "whatsapp", label: "Ponto via WhatsApp", symbol: "phone" },
];

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

function renderPasswordReset(): void {
  root.innerHTML = `<main class="auth-screen"><section class="auth-card">
    ${brand()}<h1>${state.needsInitialPassword ? "Crie sua senha" : "Defina sua nova senha"}</h1><p class="subtitle">Escolha uma senha com pelo menos 8 caracteres.</p>
    <form class="form-stack" data-form="reset-password">
      <div class="field"><label for="new-password">Nova senha</label><input class="input" id="new-password" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
      ${authFeedback()}<button class="button primary" type="submit">Salvar nova senha</button>
    </form>
  </section></main>`;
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

function dayRange(timezone: string): [string, string] {
  const todayKey = localDateKey(new Date(), timezone);
  const tomorrow = new Date(`${todayKey}T00:00:00.000Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowKey = tomorrow.toISOString().slice(0, 10);
  return [
    startOfLocalDay(todayKey, timezone).toISOString(),
    startOfLocalDay(tomorrowKey, timezone).toISOString(),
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

function displayError(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  const known: Record<string, string> = {
    invalid_company_name: "Informe o nome da empresa (entre 2 e 120 caracteres).",
    invalid_timezone: "O fuso horário informado não é válido.",
    first_punch_must_be_entry: "A primeira marcação do dia precisa ser a entrada.",
    invalid_punch_transition: "Essa marcação não corresponde à próxima etapa da jornada.",
    workday_already_closed: "A jornada de hoje já foi encerrada.",
    active_membership_required: "Seu acesso à empresa não está ativo.",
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
    <form class="form-stack" data-form="${signup ? "signup" : forgot ? "forgot" : "login"}">
      ${signup ? `<div class="field"><label for="full_name">Seu nome</label><input class="input" id="full_name" name="full_name" autocomplete="name" minlength="2" maxlength="120" required></div>` : ""}
      <div class="field"><label for="email">E-mail</label><input class="input" id="email" name="email" type="email" autocomplete="email" required></div>
      ${forgot ? "" : `<div class="field"><label for="password">Senha</label><input class="input" id="password" name="password" type="password" autocomplete="${signup ? "new-password" : "current-password"}" minlength="${signup ? 8 : 1}" required></div>`}
      ${authFeedback()}
      <button class="button primary" type="submit">${signup ? "Criar conta" : forgot ? "Enviar link de recuperação" : "Entrar"}</button>
    </form>
    <div class="auth-foot">${forgot
      ? `<button type="button" data-auth-view="login">Voltar para o login</button>`
      : signup
        ? `Já tem uma conta? <button type="button" data-auth-view="login">Entrar</button>`
        : `<button type="button" data-auth-view="signup">Criar conta</button> · <button type="button" data-auth-view="forgot">Esqueci minha senha</button>`}</div>
  </section></main>`;
}

function renderOnboarding(): void {
  root.innerHTML = `<main class="auth-screen"><section class="auth-card">
    ${brand()}<div class="eyebrow">Primeira configuração</div><h1>Crie sua empresa</h1>
    <p class="subtitle">Sua conta será a administradora. Depois, convide colaboradores para acessar a organização.</p>
    <form class="form-stack" data-form="create-company">
      <div class="field"><label for="company_name">Nome da empresa</label><input class="input" id="company_name" name="company_name" autocomplete="organization" minlength="2" maxlength="120" required></div>
      <div class="field"><label for="timezone">Fuso horário</label><select class="select" id="timezone" name="timezone"><option value="America/Sao_Paulo">Brasília — America/Sao_Paulo</option><option value="America/Manaus">Manaus — America/Manaus</option><option value="America/Belem">Belém — America/Belem</option><option value="America/Rio_Branco">Rio Branco — America/Rio_Branco</option></select></div>
      ${authFeedback()}
      <button class="button primary" type="submit">Criar empresa</button>
    </form>
    <div class="auth-foot"><button type="button" data-action="signout">Sair da conta</button></div>
  </section></main>`;
}

function navButton(item: typeof navItems[number]): string {
  return `<button class="nav-link ${state.view === item.id ? "active" : ""}" type="button" data-view="${item.id}">${icon[item.symbol]}<span>${item.label}</span></button>`;
}

function renderShell(content: string): void {
  const membership = state.selectedMembership;
  const isAdmin = membership?.role === "admin";
  const title = navItems.find((item) => item.id === state.view)?.label ?? "Visão geral";
  const companyOptions = state.memberships.length > 1
    ? `<select class="select company-select" aria-label="Selecionar empresa" data-action="switch-company">${state.memberships.map((item) => {
      const company = (item as Membership & { company?: Company }).company;
      return `<option value="${escapeHtml(item.company_id)}" ${item.company_id === state.company?.id ? "selected" : ""}>${escapeHtml(company?.name ?? item.company_id)}</option>`;
    }).join("")}</select>`
    : `<span class="breadcrumb">${escapeHtml(state.company?.name ?? "")}</span>`;
  root.innerHTML = `<div class="app-shell">
    <aside class="sidebar ${state.menuOpen ? "open" : ""}" id="sidebar">
      ${brand()}
      <p class="nav-label">${isAdmin ? "Menu principal" : "Meu espaço"}</p>
      <nav class="nav-list" aria-label="Navegação principal">
        ${isAdmin ? navItems.map(navButton).join("") : navButton(navItems[0])}
      </nav>
      <div class="sidebar-spacer"></div>
      <div class="sidebar-bottom"><div class="sidebar-divider"></div>
        <div class="profile-row"><div class="avatar">${escapeHtml(initials(membership?.full_name ?? "GISP Dot"))}</div><div class="user-info"><strong>${escapeHtml(membership?.full_name ?? "")}</strong><small>${isAdmin ? "Administradora" : "Colaboradora"}</small></div>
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
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
  </div>`;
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
  })[type];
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
  if (!latest || latest.event_type === "exit") return { text: "Sem registro", color: "gray" };
  if (latest.event_type === "break_start") return { text: "Em intervalo", color: "orange" };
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

function eventsTable(events: PunchEvent[], members: Membership[], timezone: string, includeMember: boolean): string {
  if (!events.length) return `<div class="empty-state">Nenhuma marcação registrada hoje.</div>`;
  const rows = [...events].reverse().map((event) => {
    const member = members.find((item) => item.id === event.member_id);
    return `<tr>${includeMember ? `<td><div class="person-cell"><span class="avatar">${escapeHtml(initials(member?.full_name ?? "Colaborador"))}</span><div><strong>${escapeHtml(member?.full_name ?? "Colaborador")}</strong><small>${escapeHtml(member?.email ?? "")}</small></div></div></td>` : ""}
      <td>${escapeHtml(eventName(event.event_type))}</td><td>${escapeHtml(timeLabel(event.happened_at, timezone))}</td><td><div>${escapeHtml(event.source === "whatsapp" ? "WhatsApp" : "Web")}</div>${locationReference(event)}</td></tr>`;
  }).join("");
  return `<div class="table-wrap"><table><thead><tr>${includeMember ? "<th>COLABORADOR</th>" : ""}<th>MARCAÇÃO</th><th>HORÁRIO</th><th>ORIGEM / LOCALIZAÇÃO</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function stateAfter(events: PunchEvent[]): PunchType | null {
  return events.at(-1)?.event_type ?? null;
}

function workedMinutes(events: PunchEvent[]): number {
  let started: number | null = null;
  let minutes = 0;
  for (const event of events) {
    const time = new Date(event.happened_at).getTime();
    if (event.event_type === "entry" || event.event_type === "break_end") started = time;
    if ((event.event_type === "break_start" || event.event_type === "exit") && started !== null) {
      minutes += Math.max(0, time - started) / 60_000;
      started = null;
    }
  }
  if (started !== null && stateAfter(events) !== "break_start") {
    minutes += Math.max(0, Date.now() - started) / 60_000;
  }
  return Math.floor(minutes);
}

function durationLabel(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function adminOverview(): string {
  const active = state.members.filter((member) => member.status === "active");
  const invited = state.members.filter((member) => member.status === "invited").length;
  const working = active.filter((member) => {
    const status = memberStatus(member).text;
    return status === "Em expediente" || status === "Em intervalo";
  }).length;
  const lateEvents = state.events.length;
  const rows = active.map((member) => {
    const status = memberStatus(member);
    const personalEvents = state.events.filter((event) => event.member_id === member.id);
    const entry = personalEvents.find((event) => event.event_type === "entry");
    const schedule = scheduleFor(member);
    return `<tr><td><div class="person-cell"><span class="avatar">${escapeHtml(initials(member.full_name))}</span><div><strong>${escapeHtml(member.full_name)}</strong><small>${escapeHtml(schedule?.name ?? member.email)}</small></div></div></td>
      <td>${entry ? escapeHtml(timeLabel(entry.happened_at, state.company!.timezone)) : "—"}</td><td>${escapeHtml(durationLabel(workedMinutes(personalEvents)))}</td><td>${pill(status.text, status.color)}</td></tr>`;
  }).join("");
  return `${heading(`Olá, ${escapeHtml(state.selectedMembership?.full_name.split(" ")[0] ?? "")} 👋`, `Resumo real da equipe para ${escapeHtml(dateLabel(state.company!.timezone))}.`, `<button class="button primary" type="button" data-view="team">${icon.plus}<span>Convidar colaborador</span></button>`)}
    <div class="grid metrics">
      ${metric("Colaboradores ativos", String(active.length), `${invited} convite(s) aguardando`, "users", "green")}
      ${metric("Em expediente", String(working), "Com jornada iniciada hoje", "clock")}
      ${metric("Marcações hoje", String(lateEvents), "Registros persistidos no sistema", "check", "green")}
      ${metric("Jornadas cadastradas", String(state.schedules.length), "Horários da empresa", "chart", "orange")}
    </div>
    <div class="grid content-grid">
      <section class="card table-card"><div class="table-heading"><div><h2>Equipe hoje</h2><p>Estado calculado pelas marcações do dia</p></div><button class="button subtle" type="button" data-view="team">Ver equipe</button></div>
        <div class="table-wrap"><table><thead><tr><th>COLABORADOR</th><th>ENTRADA</th><th>HORAS TRABALHADAS</th><th>STATUS</th></tr></thead><tbody>${rows || `<tr><td colspan="4"><div class="empty-state">Ainda não há colaboradores cadastrados.</div></td></tr>`}</tbody></table></div>
      </section>
      <section class="card"><div class="card-heading"><div><h2>Marcações recentes</h2><p>Registros de hoje, por horário local</p></div></div>${eventsTable(state.events.slice(-6), state.members, state.company!.timezone, true)}</section>
    </div>`;
}

function punchControls(events: PunchEvent[]): string {
  const last = stateAfter(events);
  if (!last) return `<button class="button primary" type="button" data-punch="entry">${icon.play}Registrar entrada</button>`;
  if (last === "entry") return `<button class="button" type="button" data-punch="break_start">${icon.pause}Iniciar intervalo</button><button class="button primary" type="button" data-punch="exit">${icon.check}Encerrar jornada</button>`;
  if (last === "break_start") return `<button class="button primary" type="button" data-punch="break_end">${icon.play}Voltar do intervalo</button>`;
  if (last === "break_end") return `<button class="button" type="button" data-punch="break_start">${icon.pause}Iniciar intervalo</button><button class="button primary" type="button" data-punch="exit">${icon.check}Encerrar jornada</button>`;
  return `<button class="button subtle" type="button" disabled>${icon.check}Jornada encerrada</button>`;
}

function employeeOverview(): string {
  const membership = state.selectedMembership!;
  const events = state.events.filter((event) => event.member_id === membership.id);
  const last = stateAfter(events);
  const schedule = scheduleFor(membership);
  const statusText = last === "entry" || last === "break_end"
    ? "Jornada em andamento"
    : last === "break_start" ? "Em intervalo" : last === "exit" ? "Jornada encerrada" : "Aguardando registro";
  const total = workedMinutes(events);
  return `${heading(`Olá, ${escapeHtml(membership.full_name.split(" ")[0])} 👋`, `Sua jornada para ${escapeHtml(dateLabel(state.company!.timezone))}.`)}
    <div class="grid employee-grid">
      <section class="card clock-card"><div class="card-heading"><div><h2>Meu ponto</h2><p>Marcação vinculada à sua conta</p></div>${icon.clock}</div>
        <div class="clock-live" id="clock-live">${escapeHtml(timeLabel(new Date(), state.company!.timezone))}</div><div class="clock-date">${escapeHtml(dateLabel(state.company!.timezone))}</div>
        <div class="clock-status ${last === "entry" || last === "break_end" ? "on" : ""}"><span class="status-light"></span>${escapeHtml(statusText)}</div>
        <div class="clock-controls">${punchControls(events)}</div>
        <p class="location-notice">O GISP Dot solicita sua localização somente ao registrar o ponto. Se ela não estiver disponível ou você negar a permissão, a marcação será registrada sem coordenadas.</p>
      </section>
      <section class="card"><div class="card-heading"><div><h2>Resumo de hoje</h2><p>Calculado pelas suas marcações</p></div><span class="metric-icon">${icon.chart}</span></div>
        <div class="summary-list"><div class="summary-line"><span>Jornada</span><strong>${schedule ? `${escapeHtml(schedule.start_time.slice(0, 5))} — ${escapeHtml(schedule.end_time.slice(0, 5))}` : "Não vinculada"}</strong></div>
          <div class="summary-line"><span>Horas trabalhadas</span><strong>${escapeHtml(durationLabel(total))}</strong></div>
          <div class="summary-line"><span>Intervalo previsto</span><strong>${schedule ? `${schedule.break_duration_minutes} min` : "—"}</strong></div>
          <div class="summary-line"><span>Marcações hoje</span><strong>${events.length}</strong></div></div>
      </section>
      <section class="card"><div class="card-heading"><div><h2>Marcações de hoje</h2><p>Histórico sincronizado com a empresa</p></div>${pill(`${events.length} ${events.length === 1 ? "registro" : "registros"}`, "gray")}</div>
        ${events.length ? `<div class="timeline">${[...events].reverse().map((event) => `<div class="timeline-item"><span class="timeline-dot"></span><div><strong>${escapeHtml(eventName(event.event_type))}</strong><small>${escapeHtml(event.source === "whatsapp" ? "WhatsApp" : "Registrado pelo sistema")} · ${locationReference(event)}</small></div><time>${escapeHtml(timeLabel(event.happened_at, state.company!.timezone))}</time></div>`).join("")}</div>` : `<div class="empty-state">Sua primeira marcação do dia aparecerá aqui.</div>`}
      </section>
      <section class="card"><div class="card-heading"><div><h2>Jornada vinculada</h2><p>Horários definidos pela administração</p></div></div>
        ${schedule ? `<div class="summary-list"><div class="summary-line"><span>Nome</span><strong>${escapeHtml(schedule.name)}</strong></div><div class="summary-line"><span>Horário</span><strong>${escapeHtml(schedule.start_time.slice(0, 5))} — ${escapeHtml(schedule.end_time.slice(0, 5))}</strong></div><div class="summary-line"><span>Intervalo</span><strong>${schedule.break_duration_minutes} minutos</strong></div><div class="summary-line"><span>Dias da semana</span><strong>${escapeHtml(schedule.working_days.map((day) => ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][day]).join(", "))}</strong></div></div>` : `<div class="empty-state">A administração ainda não vinculou uma jornada à sua conta.</div>`}
      </section>
    </div>`;
}

function teamView(): string {
  const schedules = state.schedules;
  const inviteAction = `<button class="button primary" type="button" data-action="focus-invite">${icon.plus}<span>Convidar colaborador</span></button>`;
  const scheduleOptions = `<option value="">Sem jornada</option>${schedules.map((schedule) => `<option value="${escapeHtml(schedule.id)}">${escapeHtml(schedule.name)}</option>`).join("")}`;
  const membersTable = state.members.map((member) => {
    const status = member.status === "active" ? { text: "Ativo", color: "green" as const }
      : member.status === "invited" ? { text: "Convite enviado", color: "orange" as const }
        : { text: "Suspenso", color: "red" as const };
    const memberSchedule = scheduleFor(member);
    return `<tr><td><div class="person-cell"><span class="avatar">${escapeHtml(initials(member.full_name))}</span><div><strong>${escapeHtml(member.full_name)}</strong><small>${escapeHtml(member.email)}</small></div></div></td>
      <td>${member.role === "admin" ? "Administrador" : "Colaborador"}</td><td>${member.role === "admin" ? escapeHtml(memberSchedule?.name ?? "—") : `<select class="select" aria-label="Jornada de ${escapeHtml(member.full_name)}" data-assign="${escapeHtml(member.id)}">${scheduleOptions.replace(`value="${escapeHtml(member.schedule_id ?? "")}"`, `value="${escapeHtml(member.schedule_id ?? "")}" selected`)}</select>`}</td><td>${pill(status.text, status.color)}</td></tr>`;
  }).join("");
  return `${heading("Colaboradores", "Gerencie os acessos e a jornada da equipe.", inviteAction)}
    <section class="card" id="invite-card"><div class="card-heading"><div><h2>Convidar colaborador</h2><p>O convite será enviado por e-mail; o usuário define a própria senha.</p></div></div>
      <form class="form-grid" data-form="invite-member">
        <div class="field"><label for="invite-name">Nome completo</label><input class="input" id="invite-name" name="full_name" minlength="2" maxlength="120" required></div>
        <div class="field"><label for="invite-email">E-mail</label><input class="input" id="invite-email" name="email" type="email" required></div>
        <div class="field"><label for="invite-schedule">Jornada inicial</label><select class="select" id="invite-schedule" name="schedule_id">${scheduleOptions}</select></div>
        <div class="field" style="align-self:end">${authFeedback()}<button class="button primary" type="submit">Enviar convite</button></div>
      </form>
    </section>
    <section class="card table-card" style="margin-top:18px"><div class="table-heading"><div><h2>Equipe da empresa</h2><p>${state.members.length} vínculo(s) visíveis para sua organização</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>COLABORADOR</th><th>PERFIL</th><th>JORNADA</th><th>ACESSO</th></tr></thead><tbody>${membersTable || `<tr><td colspan="4"><div class="empty-state">Nenhum colaborador encontrado.</div></td></tr>`}</tbody></table></div>
    </section>`;
}

function schedulesView(): string {
  const scheduleRows = state.schedules.map((schedule) => {
    const assigned = state.members.filter((member) => member.schedule_id === schedule.id).length;
    const days = schedule.working_days.map((day) => ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][day]).join(", ");
    return `<tr><td><strong>${escapeHtml(schedule.name)}</strong></td><td>${escapeHtml(days)}</td><td>${escapeHtml(schedule.start_time.slice(0, 5))} — ${escapeHtml(schedule.end_time.slice(0, 5))}</td><td>${schedule.break_duration_minutes} min</td><td>${assigned}</td></tr>`;
  }).join("");
  return `${heading("Jornadas", "Cadastre horários reais e vincule-os aos colaboradores.")}
    <section class="card"><div class="card-heading"><div><h2>Nova jornada</h2><p>Os horários serão associados à empresa atual.</p></div></div>
      <form class="form-stack" data-form="create-schedule">
        <div class="form-grid"><div class="field"><label for="schedule-name">Nome</label><input class="input" id="schedule-name" name="name" minlength="2" maxlength="80" required></div>
          <div class="field"><label for="schedule-break">Intervalo (minutos)</label><input class="input" id="schedule-break" name="break_duration_minutes" type="number" min="0" max="300" value="60" required></div>
          <div class="field"><label for="schedule-start">Entrada prevista</label><input class="input" id="schedule-start" name="start_time" type="time" value="09:00" required></div>
          <div class="field"><label for="schedule-end">Saída prevista</label><input class="input" id="schedule-end" name="end_time" type="time" value="18:00" required></div>
        </div>
        <div class="field"><label>Dias de trabalho</label><div class="check-days">${["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day, index) => `<label class="check-day"><input type="checkbox" name="working_days" value="${index}" ${index > 0 && index < 6 ? "checked" : ""}>${day}</label>`).join("")}</div></div>
        ${authFeedback()}<button class="button primary" type="submit">Salvar jornada</button>
      </form>
    </section>
    <section class="card table-card" style="margin-top:18px"><div class="table-heading"><div><h2>Jornadas cadastradas</h2><p>${state.schedules.length} jornada(s)</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>NOME</th><th>DIAS</th><th>HORÁRIO</th><th>INTERVALO</th><th>VÍNCULOS</th></tr></thead><tbody>${scheduleRows || `<tr><td colspan="5"><div class="empty-state">Ainda não há jornadas. Crie uma acima para vinculá-la à equipe.</div></td></tr>`}</tbody></table></div>
    </section>`;
}

function reportsView(): string {
  const active = state.members.filter((member) => member.status === "active");
  const minutes = active.reduce((sum, member) => sum + workedMinutes(state.events.filter((event) => event.member_id === member.id)), 0);
  const rows = active.map((member) => {
    const events = state.events.filter((event) => event.member_id === member.id);
    const start = events.find((event) => event.event_type === "entry");
    return `<tr><td><div class="person-cell"><span class="avatar">${escapeHtml(initials(member.full_name))}</span><div><strong>${escapeHtml(member.full_name)}</strong><small>${escapeHtml(member.email)}</small></div></div></td><td>${start ? escapeHtml(timeLabel(start.happened_at, state.company!.timezone)) : "—"}</td><td>${escapeHtml(durationLabel(workedMinutes(events)))}</td><td>${events.length}</td></tr>`;
  }).join("");
  return `${heading("Relatório diário", `Dados reais de ${escapeHtml(dateLabel(state.company!.timezone))}.`)}
    <div class="grid metrics">${metric("Horas trabalhadas", durationLabel(minutes), "Soma das marcações de hoje", "clock")}${metric("Colaboradores ativos", String(active.length), "Membros ativos da organização", "users", "green")}${metric("Marcações registradas", String(state.events.length), "Eventos imutáveis no sistema", "check")}${metric("Convites pendentes", String(state.members.filter((member) => member.status === "invited").length), "Aguardando aceite", "chart", "orange")}</div>
    <section class="card table-card"><div class="table-heading"><div><h2>Detalhamento por colaborador</h2><p>Apurado pelas marcações armazenadas no banco</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>COLABORADOR</th><th>ENTRADA</th><th>HORAS TRABALHADAS</th><th>MARCAÇÕES</th></tr></thead><tbody>${rows || `<tr><td colspan="4"><div class="empty-state">Não há dados para este dia.</div></td></tr>`}</tbody></table></div></section>
    <div class="alert" style="margin-top:16px">Este é um resumo operacional inicial; ainda não substitui espelho de ponto ou relatório trabalhista validado.</div>`;
}

function whatsappView(): string {
  return `${heading("Ponto via WhatsApp", "Integração planejada para uma próxima etapa do produto.")}
    <section class="card"><div class="card-heading"><div><h2>Conexão Uazapi</h2><p>O registro via WhatsApp usará o mesmo fluxo de validação do ponto web.</p></div>${pill("Não conectado", "orange")}</div>
      <div class="alert">Antes de ativar, será necessário configurar no servidor as credenciais da instância, o webhook e a associação segura dos números aos colaboradores. Nenhum token deve ser colocado no navegador.</div>
    </section>`;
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
    renderOnboarding();
    return;
  }
  const isAdmin = state.selectedMembership.role === "admin";
  const views: Record<View, () => string> = {
    overview: () => isAdmin ? adminOverview() : employeeOverview(),
    team: teamView,
    schedules: schedulesView,
    reports: reportsView,
    whatsapp: whatsappView,
  };
  const content = !isAdmin && state.view !== "overview" ? employeeOverview() : views[state.view]();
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
  state.loading = true;
  state.selectedMembership = membership;
  state.company = null;
  renderWorkspace();
  const [companyResult, membersResult, schedulesResult] = await Promise.all([
    supabase.from("companies").select("id,name,timezone").eq("id", membership.company_id).single(),
    supabase.from("company_members").select("*").eq("company_id", membership.company_id).order("full_name"),
    supabase.from("work_schedules").select("*").eq("company_id", membership.company_id).order("name"),
  ]);
  if (companyResult.error || membersResult.error || schedulesResult.error) {
    console.error("Could not load company workspace", companyResult.error, membersResult.error, schedulesResult.error);
    state.loading = false;
    state.feedback = "Não foi possível carregar os dados da empresa. Verifique a conexão e as políticas RLS.";
    state.feedbackType = "error";
    renderWorkspace();
    return;
  }
  state.company = companyResult.data as Company;
  state.members = membersResult.data as Membership[];
  state.schedules = schedulesResult.data as Schedule[];
  const [start, end] = dayRange(state.company.timezone);
  const eventsResult = await supabase.from("punch_events")
    .select("id,company_id,member_id,event_type,source,happened_at,latitude,longitude,accuracy_meters,location_status")
    .eq("company_id", membership.company_id)
    .gte("happened_at", start)
    .lt("happened_at", end)
    .order("happened_at");
  if (eventsResult.error) {
    console.error("Could not load today's punch events", eventsResult.error);
    state.loading = false;
    state.feedback = "Não foi possível carregar as marcações de hoje.";
    state.feedbackType = "error";
    renderWorkspace();
    return;
  }
  state.events = eventsResult.data as PunchEvent[];
  state.loading = false;
  state.feedback = "";
  state.feedbackType = "";
  renderWorkspace();
}

async function loadAuthenticatedUser(user: User): Promise<void> {
  if (!supabase) return;
  if (state.selectedMembership?.user_id !== user.id) {
    state.memberships = [];
    state.selectedMembership = null;
    state.company = null;
    state.members = [];
    state.schedules = [];
    state.events = [];
  }
  state.user = user;
  state.needsInitialPassword = Boolean(user.user_metadata?.gisp_password_setup);
  state.loading = true;
  renderWorkspace();
  const { error: activateError } = await supabase.rpc("accept_pending_memberships");
  if (activateError) {
    console.error("Could not activate invited memberships", activateError);
  }
  const { data, error } = await supabase.from("company_members")
    .select("id,company_id,user_id,full_name,email,role,status,schedule_id,created_at")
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
    state.company = null;
    state.loading = false;
    renderWorkspace();
    return;
  }
  const { data: companiesData, error: companiesError } = await supabase.from("companies")
    .select("id,name,timezone")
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
  const selected = state.memberships.find((item) => item.company_id === state.selectedMembership?.company_id)
    ?? state.memberships[0];
  state.selectedMembership = selected;
  await loadWorkspace(selected);
}

async function refreshWorkspace(): Promise<void> {
  if (!state.selectedMembership || !supabase) return;
  await loadWorkspace(state.selectedMembership);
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
      state.feedback = "Login realizado.";
      return;
    }
    if (formType === "signup") {
      const { data, error } = await supabase.auth.signUp({
        email: String(values.get("email")),
        password: String(values.get("password")),
        options: {
          data: { full_name: String(values.get("full_name")).trim() },
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) throw error;
      if (data.session) {
        state.session = data.session;
        state.user = data.user;
        await loadAuthenticatedUser(data.user!);
      } else {
        feedback("Conta criada. Confirme o endereço de e-mail e depois entre para configurar a empresa.");
      }
      return;
    }
    if (formType === "forgot") {
      const { error } = await supabase.auth.resetPasswordForEmail(String(values.get("email")), {
        redirectTo: window.location.origin,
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
        ? "Colaborador adicionado. Ele já pode entrar com a conta existente."
        : "Convite enviado por e-mail.");
      return;
    }
    if (formType === "create-schedule") {
      if (!state.company) throw new Error("Empresa não selecionada.");
      const workingDays = values.getAll("working_days").map(Number);
      if (!workingDays.length) throw new Error("Selecione ao menos um dia de trabalho.");
      const { error } = await supabase.from("work_schedules").insert({
        company_id: state.company.id,
        name: String(values.get("name")).trim(),
        start_time: String(values.get("start_time")),
        end_time: String(values.get("end_time")),
        break_duration_minutes: Number(values.get("break_duration_minutes")),
        working_days: workingDays,
      });
      if (error) throw error;
      state.view = "schedules";
      await refreshWorkspace();
      feedback("Jornada cadastrada.");
    }
  } catch (error) {
    console.error(`Form action failed (${formType})`, error);
    feedback(errorText(error, "Não foi possível concluir a operação. Tente novamente."), "error");
  } finally {
    if (form.isConnected) setFormBusy(form, false);
  }
}

async function registerPunch(type: PunchType): Promise<void> {
  if (!supabase || !state.company) return;
  const companyId = state.company.id;
  clearFeedback();
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-punch]")];
  for (const button of buttons) {
    button.disabled = true;
    if (button.dataset.punch === type) button.textContent = "Obtendo localização...";
  }
  const location = await captureLocation();
  const { error } = await supabase.rpc("register_punch", {
    p_company_id: companyId,
    p_event_type: type,
    p_latitude: location.latitude,
    p_longitude: location.longitude,
    p_accuracy_meters: location.accuracyMeters,
    p_location_status: location.status,
  });
  if (error) {
    console.error("Punch registration failed", error);
    feedback(displayError(error, "Não foi possível registrar o ponto."), "error");
    for (const button of buttons) button.disabled = false;
    return;
  }
  await refreshWorkspace();
  const suffix = location.status === "captured"
    ? ` GPS registrado com precisão de ±${Math.round(location.accuracyMeters!)} m.`
    : ` Registrado sem GPS (${locationStatusText(location.status)}).`;
  showToast(`${eventName(type)}.${suffix}`);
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
  const toast = root.querySelector<HTMLDivElement>("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2800);
}

root.addEventListener("submit", (event) => {
  const form = (event.target as HTMLElement).closest<HTMLFormElement>("form[data-form]");
  if (!form) return;
  event.preventDefault();
  void handleForm(form);
});

root.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const viewButton = target.closest<HTMLElement>("[data-view]");
  if (viewButton && state.selectedMembership?.role === "admin") {
    state.view = viewButton.dataset.view as View;
    state.menuOpen = false;
    clearFeedback();
    renderWorkspace();
    return;
  }
  const authButton = target.closest<HTMLElement>("[data-auth-view]");
  if (authButton) {
    state.authView = authButton.dataset.authView as AppState["authView"];
    clearFeedback();
    renderAuth();
    return;
  }
  const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
  if (action === "theme") {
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
  }
  const punch = target.closest<HTMLElement>("[data-punch]")?.dataset.punch as PunchType | undefined;
  if (punch) void registerPunch(punch);
});

root.addEventListener("change", (event) => {
  const target = event.target as HTMLSelectElement;
  if (target.dataset.action === "switch-company") {
    const membership = state.memberships.find((item) => item.company_id === target.value);
    if (membership) void loadWorkspace(membership);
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
  root.innerHTML = loadingView("Conectando ao GISP Dot...");
  supabase.auth.onAuthStateChange((event, session) => {
    window.setTimeout(() => {
      state.session = session;
      state.user = session?.user ?? null;
      if (event === "PASSWORD_RECOVERY" && session) {
        state.resetRequired = true;
        state.loading = false;
        render();
        return;
      }
      if (session) {
        state.resetRequired = false;
        state.needsInitialPassword = Boolean(session.user.user_metadata?.gisp_password_setup);
        if (state.user?.id !== state.selectedMembership?.user_id || event === "SIGNED_IN") {
          void loadAuthenticatedUser(session.user);
        }
      } else {
        state.resetRequired = false;
        state.needsInitialPassword = false;
        state.loading = false;
        state.memberships = [];
        state.selectedMembership = null;
        state.company = null;
        state.members = [];
        state.schedules = [];
        state.events = [];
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
  if (!state.session) {
    state.loading = false;
    renderAuth();
  } else if (!state.resetRequired) {
    await loadAuthenticatedUser(state.session.user);
  }
  if (state.resetRequired) renderPasswordReset();
  window.setInterval(updateClock, 1000);
}

void start();
