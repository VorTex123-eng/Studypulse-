import StudyPulseApp from '../../components/StudyPulseApp.js';
import DiagnosticPage from '../../components/sections/DiagnosticPage.js';

// DiagnosticPage: screen code lives in components/sections/DiagnosticPage.js
// StudyPulseApp is the shared shell (state, bottom pill, drawer).
export const metadata = { title: 'Diagnostic | StudyPulse' };

export default function Page() {
  return <StudyPulseApp section="diagnostic" Page={DiagnosticPage} />;
}
