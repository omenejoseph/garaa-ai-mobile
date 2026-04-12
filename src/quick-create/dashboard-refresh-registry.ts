type RefreshFn = () => Promise<void>;

let registered: RefreshFn | null = null;

/** Home dashboard registers `loadDashboard` so quick-create can refresh counts after mutations. */
export function setHomeDashboardRefresh(fn: RefreshFn | null): void {
  registered = fn;
}

export async function notifyHomeDashboardRefresh(): Promise<void> {
  if (registered) await registered();
}
