import StudyPulseApp from '../../components/StudyPulseApp.js';
import BoardPage from '../../components/sections/BoardPage.js';

// BoardPage: screen code lives in components/sections/BoardPage.js
// StudyPulseApp is the shared shell (state, bottom pill, drawer).
export const metadata = { title: 'Board | StudyPulse' };

export default function Page() {
  return <StudyPulseApp section="board" Page={BoardPage} />;
}
