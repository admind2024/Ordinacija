import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CreditCard, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import { BREND } from '../lib/brend';
import { slusajCitacKartica } from '../lib/pristup';

const bezSufiksa = (v: string, s: string) => (s && v.endsWith(s) ? v.slice(0, -s.length) : v);

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [kartica, setKartica] = useState(false);
  const { signIn, signInKarticom } = useAuth();
  const navigate = useNavigate();
  const zauzet = useRef(false);

  // USB čitač kartica radi kao tastatura: prijava čim se kartica prisloni, bez klika.
  useEffect(() => slusajCitacKartica((uid, otkucano) => {
    // Ako je kursor bio u polju, čitač je tamo upisao broj kartice — skloni ga.
    setEmail((v) => bezSufiksa(v, otkucano));
    setPassword((v) => bezSufiksa(v, otkucano));
    if (zauzet.current) return;
    zauzet.current = true;
    setError('');
    setKartica(true);
    void signInKarticom(uid).then(({ error: greska }) => {
      zauzet.current = false;
      setKartica(false);
      if (greska) setError(greska);
      else navigate('/');
    });
  }), [signInKarticom, navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    const { error } = await signIn(email, password);

    if (error) {
      setError(error);
      setLoading(false);
    } else {
      navigate('/');
    }
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-8">
          <img src={BREND.logo} alt={BREND.naziv} className="w-24 h-24 mx-auto mb-4 object-contain" />
          <h1 className="text-2xl font-bold text-gray-900">{BREND.naziv}</h1>
          <p className="text-sm text-gray-500 mt-1">Prijavite se na svoj nalog</p>
        </div>

        <div className="kartica p-6 space-y-5">
          {/* Kartica */}
          <div className="flex items-center gap-3 rounded-xl bg-primary-50 px-4 py-3" role="status" aria-live="polite">
            {kartica
              ? <Loader2 size={22} className="shrink-0 text-primary-700 animate-spin" aria-hidden="true" />
              : <CreditCard size={22} strokeWidth={1.5} className="shrink-0 text-primary-700" aria-hidden="true" />}
            <p className="text-sm text-gray-900">
              {kartica ? 'Provjeravam karticu…' : 'Prislonite karticu na čitač ili se prijavite emailom.'}
            </p>
          </div>

          {/* Email i šifra */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Email"
              type="email"
              autoComplete="username"
              placeholder="vas@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label="Šifra"
              type="password"
              autoComplete="current-password"
              placeholder="Unesite šifru"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            {error && (
              <div className="bg-red-50 text-danger text-sm px-3 py-2 rounded-lg" role="alert">
                {error}
              </div>
            )}

            <Button type="submit" className="w-full" loading={loading} disabled={kartica}>
              Prijavi se
            </Button>
          </form>
        </div>

        <p className="text-center text-xs text-gray-500 mt-6">
          {BREND.naziv} v1.0
        </p>
      </div>
    </div>
  );
}
