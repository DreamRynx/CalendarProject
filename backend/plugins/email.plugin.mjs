export const manifest = {
  id: 'email',
  name: 'Email Уведомления (SMTP)',
  channelType: 'Email',
  version: '1.2.0',
  compatibleApiVersion: '1.0',
  description: 'Отправка напоминаний на электронную почту пользователя (песочница или SMTP-шлюз).',
  defaultConfig: {
    senderName: 'Сервис Календарей',
    senderEmail: 'noreply@calendar.local',
    simulateFailure: false,
  },
};

export async function send(payload, config = {}) {
  if (config.simulateFailure) {
    throw new Error('SMTP 550: Временный отказ почтового шлюза (тестовый сбой)');
  }
  const from = `${config.senderName || manifest.defaultConfig.senderName} <${config.senderEmail || manifest.defaultConfig.senderEmail}>`;
  return {
    ok: true,
    preview: `Email от ${from} -> ${payload.recipient}: ${payload.messageText}`,
  };
}
