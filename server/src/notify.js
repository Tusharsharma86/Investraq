// Optional alert delivery to Telegram (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID).
// The Android app also shows triggered alerts itself.
export function makeNotifier(env = process.env, fetchImpl = globalThis.fetch) {
  const token = env.TELEGRAM_BOT_TOKEN, chat = env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return async () => {};
  return async triggered => {
    const lines = triggered.map(t => {
      const what = t.kind === 'above' ? `rose to ₹${t.triggered_price} (alert ≥ ₹${t.value})`
        : t.kind === 'below' ? `fell to ₹${t.triggered_price} (alert ≤ ₹${t.value})`
        : `moved ${t.changePct}% today (alert ±${t.value}%)`;
      return `• ${t.name || t.symbol}: ${what}`;
    });
    await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: `Investraq alert\n${lines.join('\n')}` })
    });
  };
}
