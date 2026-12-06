import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CalendarProvider } from './contexts/CalendarContext';
import { PatientsProvider } from './contexts/PatientsContext';
import { BillingProvider } from './contexts/BillingContext';
import { PrinterProvider } from './contexts/PrinterContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/layout/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Calendar from './pages/Calendar';
import Patients from './pages/Patients';
import Billing from './pages/Billing';
import Reports from './pages/Reports';
import Doctors from './pages/Doctors';
import Materials from './pages/Materials';
import SurveyPage from './pages/Survey';
import Marketing from './pages/Marketing';
import Establishment from './pages/Establishment';
import Settings from './pages/Settings';
import Examinations from './pages/Examinations';
import Debts from './pages/Debts';
import ServicesPage from './pages/Services';
import SurveyPublic from './pages/SurveyPublic';
import ConfirmAppointment from './pages/ConfirmAppointment';
import Schedule from './pages/Schedule';
import Appointments from './pages/Appointments';
import NoticeBoard from './pages/NoticeBoard';
import Vouchers from './pages/Vouchers';
import BackofficeLayout from './components/backoffice/BackofficeLayout';
import KorisnickeAkcije from './pages/backoffice/KorisnickeAkcije';
import UlazneFakture from './pages/backoffice/UlazneFakture';
import Dobavljaci from './pages/backoffice/Dobavljaci';
import KarticaDobavljaca from './pages/backoffice/KarticaDobavljaca';
import TroskoviIZarada from './pages/backoffice/TroskoviIZarada';
import DuplikatiPacijenata from './pages/backoffice/DuplikatiPacijenata';
import IzvozPodataka from './pages/backoffice/IzvozPodataka';
import RadnoVrijeme from './pages/backoffice/RadnoVrijeme';
import Fakture from './pages/backoffice/Fakture';
import FakturaUredi from './pages/backoffice/FakturaUredi';
import FakturaPregled from './pages/backoffice/FakturaPregled';
import PravnaLica from './pages/backoffice/PravnaLica';
import Korisnici from './pages/backoffice/Korisnici';
import DijaloziHost from './components/ui/DijaloziHost';
import NovaVerzijaTraka from './components/ui/NovaVerzijaTraka';

function AppRoutes() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />

      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/kalendar" element={<Calendar />} />
        <Route path="/pacijenti" element={<Patients />} />
        <Route
          path="/naplata"
          element={
            <ProtectedRoute roles={['admin', 'menadzer', 'recepcija']}>
              <Billing />
            </ProtectedRoute>
          }
        />
        <Route
          path="/izvjestaji"
          element={
            <ProtectedRoute roles={['admin', 'menadzer']}>
              <Reports />
            </ProtectedRoute>
          }
        />
        <Route
          path="/ljekari"
          element={
            <ProtectedRoute roles={['admin', 'menadzer']}>
              <Doctors />
            </ProtectedRoute>
          }
        />
        <Route
          path="/raspored"
          element={
            <ProtectedRoute roles={['admin', 'menadzer', 'recepcija']}>
              <Schedule />
            </ProtectedRoute>
          }
        />
        <Route
          path="/termini"
          element={
            <ProtectedRoute roles={['admin', 'menadzer', 'recepcija']}>
              <Appointments />
            </ProtectedRoute>
          }
        />
        <Route path="/oglasna-tabla" element={<NoticeBoard />} />
        <Route
          path="/vauceri"
          element={
            <ProtectedRoute roles={['admin', 'menadzer', 'recepcija']}>
              <Vouchers />
            </ProtectedRoute>
          }
        />
        <Route path="/pregled" element={<Examinations />} />
        <Route path="/cjenovnik" element={<ServicesPage />} />
        <Route path="/materijali" element={<Materials />} />
        <Route
          path="/dugovanja"
          element={
            <ProtectedRoute roles={['admin', 'menadzer', 'recepcija']}>
              <Debts />
            </ProtectedRoute>
          }
        />
        <Route
          path="/ankete"
          element={
            <ProtectedRoute roles={['admin', 'menadzer', 'recepcija']}>
              <SurveyPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/marketing"
          element={
            <ProtectedRoute roles={['admin', 'menadzer', 'marketing']}>
              <Marketing />
            </ProtectedRoute>
          }
        />
        <Route
          path="/ustanova"
          element={
            <ProtectedRoute roles={['admin']}>
              <Establishment />
            </ProtectedRoute>
          }
        />
        <Route
          path="/podesavanja"
          element={
            <ProtectedRoute roles={['admin']}>
              <Settings />
            </ProtectedRoute>
          }
        />
      </Route>

      {/* Backoffice: poseban dio sa svojim menijem (nabavka, troskovi, kontrola) */}
      <Route
        path="/backoffice"
        element={
          <ProtectedRoute roles={['admin', 'menadzer']}>
            <BackofficeLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/backoffice/troskovi" replace />} />
        <Route path="troskovi" element={<TroskoviIZarada />} />
        <Route path="fakture" element={<Fakture />} />
        <Route path="fakture/nova" element={<FakturaUredi />} />
        <Route path="fakture/:id" element={<FakturaPregled />} />
        <Route path="fakture/:id/uredi" element={<FakturaUredi />} />
        <Route path="pravna-lica" element={<PravnaLica />} />
        <Route path="ulazne-fakture" element={<UlazneFakture />} />
        <Route path="dobavljaci" element={<Dobavljaci />} />
        <Route path="dobavljaci/:id" element={<KarticaDobavljaca />} />
        <Route path="korisnici" element={<ProtectedRoute roles={['admin']}><Korisnici /></ProtectedRoute>} />
        <Route path="radno-vrijeme" element={<RadnoVrijeme />} />
        <Route path="akcije" element={<KorisnickeAkcije />} />
        <Route path="duplikati" element={<DuplikatiPacijenata />} />
        <Route path="izvoz" element={<ProtectedRoute roles={['admin']}><IzvozPodataka /></ProtectedRoute>} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <>
    <BrowserRouter>
      <Routes>
        {/* Anketa je 100% javna — render prije bilo kakvih providera/auth */}
        <Route path="/anketa/:id" element={<SurveyPublic />} />
        {/* Potvrda dolaska je 100% javna — pacijent klikne link iz SMS-a.
            /p/:token je kratka varijanta (stedi SMS karaktere).
            /potvrda/:token je stari URL zbog unazad kompatibilnosti sa vec poslanim SMS-ovima. */}
        <Route path="/p/:token" element={<ConfirmAppointment />} />
        <Route path="/potvrda/:token" element={<ConfirmAppointment />} />
        <Route
          path="*"
          element={
            <AuthProvider>
              <CalendarProvider>
                <PatientsProvider>
                  <BillingProvider>
                    <PrinterProvider>
                      <AppRoutes />
                    </PrinterProvider>
                  </BillingProvider>
                </PatientsProvider>
              </CalendarProvider>
            </AuthProvider>
          }
        />
      </Routes>
    </BrowserRouter>
    {/* Dijalozi potvrde i obavještenja (potvrdi / obavijesti) — dostupni i javnim stranicama */}
    <DijaloziHost />
    {/* Javlja da je objavljena nova verzija i nudi osvježavanje */}
    <NovaVerzijaTraka />
    </>
  );
}
