// Manda un SMS real de prueba: npm run sms:test -- +5491123456789
import { normalizePhone } from '../shared/domain/accounts.ts';
import { smsFromEnv } from './server/sms.ts';

try {
  if (process.env.SMS_MODE !== 'twilio') throw new Error('Para probar el envío real, definí SMS_MODE=twilio.');
  const { send } = smsFromEnv(process.env);
  await send(normalizePhone(process.argv[2] ?? ''), 'Prueba de tousapp: el envio de mensajes funciona.');
  console.log('Twilio aceptó el mensaje. Si no llega, mirá su estado en los registros de mensajes de la consola de Twilio.');
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
