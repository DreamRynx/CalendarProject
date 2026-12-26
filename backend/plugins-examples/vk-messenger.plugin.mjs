export const manifest = {
  id: 'vk-messenger',
  name: 'VK Мессенджер',
  channelType: 'VK',
  version: '1.0.0',
  compatibleApiVersion: '1.0',
  description: 'Подключаемый внешний плагин рассылки напоминаний в чаты ВКонтакте.',
  defaultConfig: {
    communityName: 'Учебная группа',
    simulateFailure: false,
  },
};

export async function send(payload, config = {}) {
  if (config.simulateFailure) {
    throw new Error('VK API Error: Не удалось доставить сообщение');
  }
  return {
    ok: true,
    preview: `[VK: ${config.communityName || 'Bot'}] -> ${payload.recipient}: ${payload.messageText}`,
  };
}
