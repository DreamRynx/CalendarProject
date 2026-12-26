export const manifest = {
  id: 'telegram',
  name: 'Telegram Bot',
  channelType: 'Telegram',
  version: '1.1.0',
  compatibleApiVersion: '1.0',
  description: 'Отправка уведомлений через Telegram Bot API или локальную песочницу.',
  defaultConfig: {
    mode: 'sandbox',
    botToken: '',
    defaultChatId: '',
    simulateFailure: false,
  },
};

export async function send(payload, config = {}) {
  if (config.simulateFailure) {
    throw new Error('Telegram API 502: Превышен таймаут соединения с сервером TG');
  }

  if (config.mode === 'live' && config.botToken) {
    const chatId = payload.recipient?.startsWith('tg:')
      ? config.defaultChatId
      : payload.recipient || config.defaultChatId;
    if (!chatId) {
      throw new Error('Telegram Bot: не указан chat_id получателя');
    }
    const resp = await fetch(`https://api.telegram.org/bot${config.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: payload.messageText,
      }),
    });
    if (!resp.ok) {
      const body = await resp.text();
      throw new Error(`Telegram API ${resp.status}: ${body}`);
    }
    return {
      ok: true,
      preview: `Telegram API -> chat ${chatId}: ${payload.messageText}`,
    };
  }

  return {
    ok: true,
    preview: `[Sandbox TG] -> ${payload.recipient}: ${payload.messageText}`,
  };
}
