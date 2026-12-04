import { useState, useRef, useEffect } from 'react';
import { Stethoscope, LogOut } from 'lucide-react';
import { useCalendar } from '../../contexts/CalendarContext';
import type { Doctor } from '../../types';

interface DoctorLoginProps {
  children: (doctor: Doctor) => React.ReactNode;
}

const PIN_LENGTH = 4;

export default function DoctorLogin({ children }: DoctorLoginProps) {
  const { doctors } = useCalendar();
  const [loggedDoctor, setLoggedDoctor] = useState<Doctor | null>(null);
  const [digits, setDigits] = useState<string[]>(Array(PIN_LENGTH).fill(''));
  const [error, setError] = useState('');
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  function handleDigitChange(index: number, value: string) {
    if (!/^\d?$/.test(value)) return;
    const newDigits = [...digits];
    newDigits[index] = value;
    setDigits(newDigits);
    setError('');

    if (value && index < PIN_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }

    // Auto-submit kad se popune sva 4
    if (value && index === PIN_LENGTH - 1) {
      const pin = newDigits.join('');
      if (pin.length === PIN_LENGTH) {
        const doctor = doctors.find((d) => d.pin === pin);
        if (doctor) {
          setLoggedDoctor(doctor);
          setError('');
        } else {
          setError('Pogrešan PIN');
          setDigits(Array(PIN_LENGTH).fill(''));
          setTimeout(() => inputRefs.current[0]?.focus(), 100);
        }
      }
    }
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
      const newDigits = [...digits];
      newDigits[index - 1] = '';
      setDigits(newDigits);
    }
  }

  function handlePaste(e: React.ClipboardEvent) {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, PIN_LENGTH);
    if (!pasted) return;
    const newDigits = Array(PIN_LENGTH).fill('');
    for (let i = 0; i < pasted.length; i++) newDigits[i] = pasted[i];
    setDigits(newDigits);

    if (pasted.length === PIN_LENGTH) {
      const doctor = doctors.find((d) => d.pin === pasted);
      if (doctor) {
        setLoggedDoctor(doctor);
      } else {
        setError('Pogrešan PIN');
        setDigits(Array(PIN_LENGTH).fill(''));
        setTimeout(() => inputRefs.current[0]?.focus(), 100);
      }
    } else {
      inputRefs.current[Math.min(pasted.length, PIN_LENGTH - 1)]?.focus();
    }
  }

  if (loggedDoctor) {
    return (
      <div>
        <div className="kartica mb-4 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-10 rounded-full flex items-center justify-center bg-primary-100 text-primary-800 font-semibold text-sm shrink-0" aria-hidden="true">
              {loggedDoctor.ime.charAt(0)}{loggedDoctor.prezime.charAt(0)}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600">Prijavljeni ljekar</p>
              <p className="text-sm font-semibold text-gray-900 truncate">
                {loggedDoctor.titula} {loggedDoctor.ime} {loggedDoctor.prezime}
                {loggedDoctor.specijalizacija && <span className="hidden sm:inline font-normal text-gray-600"> · {loggedDoctor.specijalizacija}</span>}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setLoggedDoctor(null); setDigits(Array(PIN_LENGTH).fill('')); }}
            className="inline-flex items-center gap-2 min-h-10 px-3.5 text-sm font-medium rounded-xl border border-border bg-white text-gray-900 hover:bg-gray-50 transition-colors shrink-0
              focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
          >
            <LogOut size={16} aria-hidden="true" /> Odjavi se
          </button>
        </div>
        {children(loggedDoctor)}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="w-full max-w-sm text-center">
        {/* Icon */}
        <div className="w-14 h-14 bg-primary-100 rounded-2xl flex items-center justify-center mx-auto mb-5">
          <Stethoscope size={28} className="text-primary-700" aria-hidden="true" />
        </div>

        <h2 className="text-xl font-semibold tracking-[-0.01em] text-gray-900 mb-1">Prijava ljekara</h2>
        <p className="text-sm text-gray-600 mb-8">Unesite svoj PIN od {PIN_LENGTH} cifre</p>

        {/* 4 digit boxes */}
        <div className="flex justify-center gap-3 mb-4" onPaste={handlePaste}>
          {digits.map((digit, i) => (
            <input
              key={i}
              ref={(el) => { inputRefs.current[i] = el; }}
              type="password"
              inputMode="numeric"
              maxLength={1}
              value={digit}
              onChange={(e) => handleDigitChange(i, e.target.value)}
              onKeyDown={(e) => handleKeyDown(i, e)}
              autoComplete="off"
              aria-label={`${i + 1}. cifra PIN-a`}
              aria-invalid={error ? true : undefined}
              className={`w-14 h-14 text-center text-2xl font-semibold rounded-xl border-2 transition-colors focus:outline-none
                ${error
                  ? 'border-red-300 bg-red-50 text-red-700 focus:border-red-500 focus:ring-2 focus:ring-red-200'
                  : digit
                    ? 'border-primary-400 bg-primary-50 text-primary-700 focus:border-primary-500 focus:ring-2 focus:ring-primary-200'
                    : 'border-control bg-white text-gray-900 focus:border-primary-500 focus:ring-2 focus:ring-primary-200'
                }`}
            />
          ))}
        </div>

        {/* Error */}
        {error && (
          <p role="alert" className="text-sm font-medium text-danger-ink mb-4">{error}. Pokušajte ponovo.</p>
        )}

        {/* Hint */}
        <p className="text-[13px] text-gray-600 mt-6">
          Prijava se pokreće sama čim unesete posljednju cifru.
        </p>
      </div>
    </div>
  );
}
