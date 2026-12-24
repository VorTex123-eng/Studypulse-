import StudyPulseApp from '../../components/StudyPulseApp.js';
import CirclePage from '../../components/sections/CirclePage.js';

// CirclePage: screen code lives in components/sections/CirclePage.js
// StudyPulseApp is the shared shell (state, bottom pill, drawer).
export const metadata = { title: 'Circle | StudyPulse' };

export default function Page() {
  return <StudyPulseApp section="circle" Page={CirclePage} />;
}
