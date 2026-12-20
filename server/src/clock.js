// NSE regular session: Monday–Friday, 09:15–15:30 IST (UTC+5:30). Exchange holidays are not modelled.
export function isMarketOpen(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const day = ist.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
}
