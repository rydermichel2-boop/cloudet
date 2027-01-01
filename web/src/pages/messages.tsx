import { useEffect, useState } from 'react';
import { api, type Me } from '../api.ts';
import { Empty, Field, Form, Loaded, useAction, useLoad, when } from '../ui.tsx';

interface Person { id: string; phone?: string; business?: { businessName: string } | null }
const nameOf = (p: Person) => p.business?.businessName ?? p.phone ?? 'Cuenta';

export function Messages({ me, withId }: { me: Me; withId: string }) {
  return withId ? <Thread key={withId} me={me} other={withId} /> : <Inbox />;
}

function Inbox() {
  const conversations = useLoad<{ conversations: Person[] }>('/conversations');
  const contacts = useLoad<{ contacts: Person[] }>('/contacts');
  const people = (list: Person[], empty: string) => list.length === 0 ? <Empty>{empty}</Empty> :
    <ul className="list">{list.map((p) => <li key={p.id}><a href={`#/mensajes/${p.id}`}>{nameOf(p)}</a></li>)}</ul>;
  return (
    <>
      <h1>Mensajes</h1>
      <Loaded state={conversations}>{(d) => people(d.conversations, 'Todavía no tenés conversaciones. Podés escribirle a un comercio desde Buscar.')}</Loaded>
      <h2>Contactos</h2>
      <Loaded state={contacts}>{(d) => people(d.contacts, 'Agregá contactos con sus números.')}</Loaded>
      <Form submit="Buscar en tousapp" reset done="Listo. Los que tienen cuenta ya aparecen arriba." onSubmit={async (f) => {
        await api.post('/contacts/sync', { phones: f.phones.split(/[\n,;]+/).map((p) => p.trim()).filter(Boolean) });
        await contacts.reload();
      }}>
        <label className="field"><span>Números de tu agenda</span>
          <textarea name="phones" required placeholder="+5491123456789" />
          <small>Uno por línea, con +54. No guardamos la agenda.</small>
        </label>
      </Form>
    </>
  );
}

const readImage = (file: File) => new Promise<string>((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).split(',')[1]);
  reader.onerror = () => fail(new Error('No pudimos leer la foto.'));
  reader.readAsDataURL(file);
});

/** Cada foto se descarga una sola vez, aunque la conversación se actualice. */
function Photo({ id }: { id: string }) {
  const { data, error } = useLoad<{ mime: string; image: string }>(`/messages/${id}/image`);
  return data ? <img src={`data:${data.mime};base64,${data.image}`} alt="Foto enviada" /> : <p>{error || 'Cargando foto…'}</p>;
}

function Thread({ me, other }: { me: Me; other: string }) {
  const thread = useLoad(`/messages?with=${other}`);
  const { run, status } = useAction();
  const [reason, setReason] = useState('');
  // Sin tiempo real todavía: se vuelve a pedir cada 5 segundos.
  useEffect(() => { const timer = setInterval(thread.reload, 5000); return () => clearInterval(timer); }, [thread.reload]);
  const send = async (body: object) => { await api.post('/messages', { to: other, ...body }); await thread.reload(); };
  return (
    <>
      <p><a href="#/mensajes">Volver a mensajes</a></p>
      <h1>Conversación</h1>
      <Loaded state={thread}>{(data) => (
        <div className="thread">
          {data.messages.length === 0 && <Empty>Escribí el primer mensaje.</Empty>}
          {data.messages.map((m: any) => (
            <div key={m.id} className={m.from === me.id ? 'bubble mine' : 'bubble'}>
              {m.kind === 'text' ? <p>{m.text}</p> : <Photo id={m.id} />}
              <small>{when(m.createdAt)}</small>
            </div>
          ))}
        </div>
      )}</Loaded>
      <Form submit="Enviar" reset onSubmit={(f) => send({ text: f.text })}>
        <Field label="Mensaje" name="text" maxLength={2000} autoComplete="off" />
      </Form>
      <label className="field"><span>Enviar una foto</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => {
          const input = e.currentTarget;
          const file = input.files?.[0];
          if (!file) return;
          void run(async () => {
            if (file.size > 2_000_000) throw new Error('La foto puede pesar hasta 2 MB.');
            await send({ image: await readImage(file), mime: file.type });
          }).then(() => { input.value = ''; });
        }} />
      </label>
      <details>
        <summary>Bloquear o reportar</summary>
        <div className="actions">
          <button className="danger" onClick={() => run(() => api.put(`/blocks/${other}`), 'Cuenta bloqueada.')}>Bloquear</button>
          <button onClick={() => run(() => api.del(`/blocks/${other}`), 'Cuenta desbloqueada.')}>Desbloquear</button>
        </div>
        <label className="field"><span>Motivo del reporte</span><textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} /></label>
        <button disabled={!reason.trim()} onClick={() => run(async () => { await api.post('/reports', { userId: other, reason }); setReason(''); }, 'Reporte enviado.')}>Enviar reporte</button>
      </details>
      {status}
    </>
  );
}
