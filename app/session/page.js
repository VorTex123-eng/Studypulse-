import StudyPulseApp from '../../components/StudyPulseApp.js';
import SessionPage from '../../components/sections/SessionPage.js';

// SessionPage: screen code lives in components/sections/SessionPage.js
// StudyPulseApp is the shared shell (state, bottom pill, drawer).
export const metadata = { title: 'Session | StudyPulse' };

export default function Page() {
  return <StudyPulseApp section="session" Page={SessionPage} />;
}
