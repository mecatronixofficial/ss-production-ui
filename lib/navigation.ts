import {
  BarChart3,
  Droplets,
  Factory,
  FileText,
  Gauge,
  History,
  PackageCheck,
  Settings,
  ShieldCheck,
  UserCog,
  Wallet,
  Warehouse,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/lib/types";

export type NavItem = {
  href: string;
  label: string;
  /** One-line summary shown under the page title in the topbar. */
  description: string;
  icon: LucideIcon;
  roles: Role[];
};

export type NavSection = { title: string; items: NavItem[] };

/** Super Admin and Admin can open every page. */
export const ADMIN_ROLES: Role[] = ["SUPERADMIN", "ADMIN"];
const ADMIN = ADMIN_ROLES;
/** Managers see the dashboard and look after machines (and can view warehouse stock). */
const MANAGERS: Role[] = [...ADMIN, "MANAGER"];
/** Staff work in the godown only: they (and admins) add, edit and delete stock entries. */
export const GODOWN_EDIT_ROLES: Role[] = [...ADMIN, "STAFF"];
/** Managers can also see godown stock, read-only. */
const GODOWN: Role[] = [...GODOWN_EDIT_ROLES, "MANAGER"];
const ALL: Role[] = ["SUPERADMIN", "ADMIN", "MANAGER", "STAFF"];

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", description: "Production batches, machines, stock, purchases, sales and money at a glance.", icon: Gauge, roles: MANAGERS },
      { href: "/warehouses", label: "Warehouses", description: "Yarn, grey fabric, finished fabric and materials: receive and deliver with challans, and track every code.", icon: Warehouse, roles: GODOWN },
    ],
  },
  {
    title: "Operations",
    items: [
      { href: "/purchases", label: "Purchases", description: "Purchase orders from distributors and mills, with received material posted into inventory.", icon: PackageCheck, roles: ADMIN },
      { href: "/production", label: "Production", description: "Admins create production work and move it through each process; managers start and complete knitting tasks.", icon: Factory, roles: MANAGERS },
      { href: "/challans", label: "Challans", description: "Office copies of every delivery and received challan: search, filter by date and print anytime.", icon: FileText, roles: ADMIN },
    ],
  },
  {
    title: "Stock & Assets",
    items: [
      { href: "/masters/machines", label: "Knitting", description: "Start knitting with yarn and fabric details, enter fabric each Day or Night shift, and see reports by machine or by day.", icon: Wrench, roles: MANAGERS },
      { href: "/dyeing", label: "Dyeing & Compacting", description: "Send grey fabric to a dyeing mill, enter the dyed weight (it goes on to compacting) and the finished weight into the finished fabric store, with the loss at every step.", icon: Droplets, roles: MANAGERS },
    ],
  },
  {
    title: "Masters",
    items: [
      { href: "/masters/parties", label: "Parties", description: "Everyone you buy from, sell to or send production work to, in one list: pick a party to see its balance, sales, purchases and jobs.", icon: PackageCheck, roles: ADMIN },
      { href: "/masters/employees", label: "Employees", description: "Shop-floor staff, departments and shifts.", icon: UserCog, roles: ADMIN },
    ],
  },
  {
    title: "Finance & Reports",
    items: [
      { href: "/money", label: "Sales & Money", description: "Sales bills, money received and paid, cash, bank & UPI, cheques, expenses, who owes what, profit, knitting profit and fabric profit (yarn to finished fabric), in one page.", icon: Wallet, roles: ADMIN },
      { href: "/reports", label: "Reports", description: "Ready reports for sales, party balances, production, purchases, stock, machines and money, with Excel and PDF export.", icon: BarChart3, roles: ADMIN },
    ],
  },
  {
    title: "Administration",
    items: [
      { href: "/admin/users", label: "Users", description: "User accounts, roles and what each role can open.", icon: ShieldCheck, roles: ADMIN },
      { href: "/admin/audit", label: "Audit Logs", description: "Critical business and security actions, kept for traceability.", icon: History, roles: ADMIN },
      { href: "/settings", label: "Settings", description: "Company profile and system configuration.", icon: Settings, roles: ADMIN },
    ],
  },
];

const ALL_ITEMS = NAV_SECTIONS.flatMap((section) => section.items);

// Routes that are reachable but not listed in the sidebar.
const EXTRA_ROUTES: Array<Pick<NavItem, "href" | "label" | "description" | "roles">> = [
  { href: "/track", label: "Production", description: "Renamed Production.", roles: ADMIN },
  { href: "/godown", label: "Warehouses", description: "Moved to Warehouses.", roles: GODOWN },
  { href: "/yarn-received", label: "Warehouses", description: "Moved to Warehouses → Yarn → Yarn received.", roles: GODOWN },
  { href: "/masters/distributors", label: "Parties", description: "Moved to Parties.", roles: ADMIN },
  { href: "/masters/suppliers", label: "Parties", description: "Moved to Parties.", roles: ADMIN },
  { href: "/masters/mills", label: "Parties", description: "Moved to Parties.", roles: ADMIN },
  { href: "/masters/textiles", label: "Parties", description: "Moved to Parties.", roles: ADMIN },
  // Sales and Finance are tabs of Sales & Money; the sale form and bills stay under /sales (admins only).
  { href: "/sales", label: "Sales & Money", description: "New sale, and each bill.", roles: ADMIN },
  // PI details is a tab of Production; each PI's page stays under /pi-details (admins only).
  { href: "/pi-details", label: "Production", description: "Moved to Production → PI details.", roles: ADMIN },
  { href: "/finance", label: "Sales & Money", description: "Moved to Sales & Money → Profit.", roles: ADMIN },
  { href: "/notifications", label: "Notifications", description: "Production, stock, machine, purchase and delivery alerts.", roles: ALL },
  { href: "/profile", label: "My Profile", description: "Your account details, password and signed-in devices.", roles: ALL },
];

const bestMatch = <T extends { href: string }>(items: T[], pathname: string) =>
  items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];

/** Most specific registered route for a pathname (e.g. `/purchases/abc` → `/purchases`). */
export function matchRoute(pathname: string) {
  return bestMatch([...ALL_ITEMS, ...EXTRA_ROUTES], pathname);
}

/** Sidebar highlight: the most specific *sidebar* entry (so `/purchases/abc` highlights Purchases). */
export function isActive(pathname: string, href: string) {
  return bestMatch(ALL_ITEMS, pathname)?.href === href;
}

export function canAccess(pathname: string, role: Role) {
  const route = matchRoute(pathname);
  return !route || route.roles.includes(role);
}

const HOME: Record<Role, string> = {
  SUPERADMIN: "/dashboard",
  ADMIN: "/dashboard",
  MANAGER: "/dashboard",
  STAFF: "/warehouses",
};

export const homeFor = (role: Role) => HOME[role];

export const navFor = (role: Role): NavSection[] =>
  NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => item.roles.includes(role)),
  })).filter((section) => section.items.length > 0);
