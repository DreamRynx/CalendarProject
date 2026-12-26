export const manifest = {
  id: 'in-app',
  name: 'Внутрисистемный алерт',
  channelType: 'In-App',
  version: '1.0.0',
  compatibleApiVersion: '1.0',
  description: 'Мгновенные уведомления в ленте оповещений веб-интерфейса.',
  defaultConfig: {
    priority: 'normal',
    simulateFailure: false,
  },
};

export async function send(payload, config = {}) {
  if (config.simulateFailure) {
    throw new Error('In-App Alert Bus: канал временно заблокирован');
  }
  return {
    ok: true,
    preview: `[In-App ${config.priority || 'normal'}] Для ${payload.userName}: ${payload.messageText}`,
  };
}
