import { useState } from 'react';
import { api, setToken } from '../api.ts';
import { Field, Form } from '../ui.tsx';

type Mode = 'login' | 'register' | 'reset';
const phoneHint = 'Con código de país, por ejemplo +54 9 11 2345 6789.';

export function Auth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [sentTo, setSentTo] = useState('');
  const change = (next: Mode) => { setMode(next); setSentTo(''); };
  const enter = async (path: string, body: object) => { setToken((await api.post(path, body)).token); onDone(); };
  const title = { login: 'Ingresá', register: 'Creá tu cuenta', reset: 'Cambiá tu contraseña' }[mode];

  return (
    <main className="auth">
      <header className="awning">
        <h1>tousapp</h1>
        <p>Los productos y turnos de los comercios de tu barrio.</p>
      </header>
      <section className="auth-body">
        <h2>{title}</h2>
        {mode === 'login' && (
          <Form key="login" submit="Ingresar" onSubmit={(f) => enter('/auth/login', f)}>
            <Field label="Número de teléfono" name="phone" type="tel" autoComplete="tel" hint={phoneHint} />
            <Field label="Contraseña" name="password" type="password" autoComplete="current-password" />
          </Form>
        )}
        {mode !== 'login' && !sentTo && (
          <Form key={`sms-${mode}`} submit="Enviarme el código" onSubmit={async (f) => {
            await api.post('/auth/sms', { phone: f.phone, purpose: mode });
            setSentTo(f.phone);
          }}>
            <Field label="Número de teléfono" name="phone" type="tel" autoComplete="tel" hint={phoneHint} />
          </Form>
        )}
        {mode !== 'login' && sentTo && (
          <Form key={`code-${mode}`} submit={mode === 'register' ? 'Crear cuenta' : 'Guardar contraseña'}
            onSubmit={(f) => enter(`/auth/${mode}`, { ...f, phone: sentTo })}>
            <p>Si el número corresponde, te llega un código por SMS a {sentTo}. Vence en 10 minutos.</p>
            <Field label="Código de 6 dígitos" name="code" inputMode="numeric" maxLength={6} autoComplete="one-time-code" />
            {mode === 'register' && <Field label="Mail" name="email" type="email" autoComplete="email" />}
            <Field label={mode === 'register' ? 'Contraseña' : 'Contraseña nueva'} name="password" type="password"
              minLength={8} autoComplete="new-password" hint="8 caracteres o más." />
          </Form>
        )}
        <nav className="links">
          {mode !== 'login' && sentTo && <button className="link" onClick={() => setSentTo('')}>No me llegó el código</button>}
          {mode !== 'login' && <button className="link" onClick={() => change('login')}>Ya tengo cuenta</button>}
          {mode !== 'register' && <button className="link" onClick={() => change('register')}>Crear una cuenta</button>}
          {mode !== 'reset' && <button className="link" onClick={() => change('reset')}>Olvidé mi contraseña</button>}
        </nav>
      </section>
    </main>
  );
}
