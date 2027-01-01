// Envío de SMS: por consola en desarrollo y por Twilio para los reales.
import { SMS_CODE } from './sms-code.ts';

export type SendSms = (phone: string, message: string) => Promise<void>;

export interface TwilioConfig {
  accountSid: string;
  /** Account SID y Auth Token, o SID y secreto de una API Key. */
  user: string;
  password: string;
  /** Uno de los dos: número de Twilio o Messaging Service. */
  from?: string;
  messagingServiceSid?: string;
}

export function twilioSms(config: TwilioConfig, request: typeof fetch = fetch): SendSms {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages.json`;
  const authorization = `Basic ${Buffer.from(`${config.user}:${config.password}`).toString('base64')}`;
  return async (phone, message) => {
    // Si no salió antes de que venza el código, Twilio lo descarta.
    const body = new URLSearchParams({ To: phone, Body: message, ValidityPeriod: String(SMS_CODE.ttlMinutes * 60) });
    if (config.messagingServiceSid) body.set('MessagingServiceSid', config.messagingServiceSid);
    else body.set('From', config.from!);
    let response: Response;
    try {
      response = await request(url, { method: 'POST', headers: { authorization }, body, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new Error('No se pudo conectar con Twilio.');
    }
    if (response.ok) return;
    // El texto del error puede incluir el número del usuario: se informa solo el código.
    const code = ((await response.json().catch(() => null)) as { code?: number } | null)?.code;
    const detail = code ? `, código ${code}: https://www.twilio.com/docs/errors/${code}` : '';
    throw new Error(`Twilio rechazó el SMS (HTTP ${response.status}${detail}).`);
  };
}

/** Arma el envío según las variables de entorno. Falla al arrancar si falta algo. */
export function smsFromEnv(env: Record<string, string | undefined>): { send: SendSms; countries: string[] } {
  const value = (name: string) => env[name]?.trim() || undefined;
  if (env.SMS_MODE === 'console') {
    if (env.NODE_ENV === 'production') throw new Error('En producción no se puede usar SMS_MODE=console.');
    return { send: async (phone, message) => console.log(`[SMS simulado] ${phone}: ${message}`), countries: [] };
  }
  if (env.SMS_MODE !== 'twilio') throw new Error('Definí SMS_MODE: console (para desarrollo) o twilio.');

  const required = (name: string) => {
    const found = value(name);
    if (!found) throw new Error(`Con SMS_MODE=twilio falta ${name}.`);
    return found;
  };
  const accountSid = required('TWILIO_ACCOUNT_SID');
  if (!accountSid.startsWith('AC')) throw new Error('TWILIO_ACCOUNT_SID empieza con "AC".');
  const apiKey = value('TWILIO_API_KEY_SID');
  const [user, password] = apiKey ? [apiKey, required('TWILIO_API_KEY_SECRET')] : [accountSid, required('TWILIO_AUTH_TOKEN')];
  const messagingServiceSid = value('TWILIO_MESSAGING_SERVICE_SID');
  const from = value('TWILIO_FROM');
  if (!from && !messagingServiceSid) throw new Error('Con SMS_MODE=twilio falta TWILIO_FROM o TWILIO_MESSAGING_SERVICE_SID.');

  const countries = (value('SMS_COUNTRY_CODES') ?? '+54').split(',').map((c) => c.trim()).filter(Boolean);
  if (!countries.every((c) => /^\+\d{1,4}$/.test(c))) throw new Error('SMS_COUNTRY_CODES lleva códigos como +54,+598.');
  return { send: twilioSms({ accountSid, user, password, from, messagingServiceSid }), countries };
}
