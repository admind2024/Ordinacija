// Email preko Resenda (edge funkcija moa-email).
import { supabase } from './supabase';
import { KLINIKA } from './brend';

export interface EmailPodesavanja { email_podsjetnik: boolean; email_posiljalac: string; email_odgovor: string; email_potpis: string }

export async function ucitajEmailPodesavanja(): Promise<EmailPodesavanja & { id: string | null }> {
  const { data } = await supabase.from('reminder_settings').select('id, email_podsjetnik, email_posiljalac, email_odgovor, email_potpis').limit(1).maybeSingle();
  return {
    id: data?.id || null,
    email_podsjetnik: !!data?.email_podsjetnik,
    email_posiljalac: data?.email_posiljalac || '',
    email_odgovor: data?.email_odgovor || '',
    email_potpis: data?.email_potpis || '',
  };
}

export async function sacuvajEmailPodesavanja(id: string | null, p: EmailPodesavanja) {
  const red = { email_podsjetnik: p.email_podsjetnik, email_posiljalac: p.email_posiljalac || null, email_odgovor: p.email_odgovor || null, email_potpis: p.email_potpis || null };
  const { error } = id
    ? await supabase.from('reminder_settings').update(red).eq('id', id)
    : await supabase.from('reminder_settings').insert({ ...red, enabled: false, timing: 'dan_prije', vrijeme: '10:00' });
  if (error) throw error;
}

async function pozovi(tijelo: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('moa-email', { body: { ...tijelo, klinika: KLINIKA } });
  if (error) throw new Error('Email servis nije dostupan.');
  if (!data?.success) throw new Error(data?.error || 'Email nije poslat.');
  return data;
}

export interface Prilog { filename: string; content: string } // content = base64

export function posaljiEmail(p: { to: string; subject: string; html: string; cijeliDokument?: boolean; attachments?: Prilog[]; patient_id?: string; appointment_id?: string; tip?: 'email' | 'nalaz' | 'karton' | 'test' }) {
  return pozovi({ akcija: 'posalji', ...p });
}

export function masovniEmail(p: { subject: string; html: string; primaoci: { email: string; ime?: string; patient_id?: string }[] }): Promise<{ poslato: number; neuspjelo: number }> {
  return pozovi({ akcija: 'masovno', ...p });
}

/** Običan tekst → jednostavan HTML (pasusi, prelomi, linkovi). */
export function tekstUHtml(t: string): string {
  const e = t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  return e.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`).join('\n');
}

export const blobUBase64 = (b: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('Fajl se ne može pročitati.'));
  r.readAsDataURL(b);
});
