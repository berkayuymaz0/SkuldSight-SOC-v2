/** Analytics sekmesi görünürken storage yenilemelerini işle. */
export function shouldHandleDashboardStorage(activeTab: string): boolean {
  return activeTab === 'analytics';
}