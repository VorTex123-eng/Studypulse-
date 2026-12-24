import StudyPulseApp from '../components/StudyPulseApp.js';
import LandingPage from '../components/sections/LandingPage.js';

// LandingPage: screen code lives in components/sections/LandingPage.js
// StudyPulseApp is the shared shell (state, bottom pill, drawer).
export const metadata = { title: 'StudyPulse' };

export default function Page() {
  return <StudyPulseApp section="landing" Page={LandingPage} />;
}
