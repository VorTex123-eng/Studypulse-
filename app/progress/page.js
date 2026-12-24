import StudyPulseApp from '../../components/StudyPulseApp.js';
import ProgressPage from '../../components/sections/ProgressPage.js';

// ProgressPage: screen code lives in components/sections/ProgressPage.js
// StudyPulseApp is the shared shell (state, bottom pill, drawer).
export const metadata = { title: 'Progress | StudyPulse' };

export default function Page() {
  return <StudyPulseApp section="progress" Page={ProgressPage} />;
}
