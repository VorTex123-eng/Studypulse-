import StudyPulseApp from '../../components/StudyPulseApp.js';
import TodayPage from '../../components/sections/TodayPage.js';

// TodayPage: screen code lives in components/sections/TodayPage.js
// StudyPulseApp is the shared shell (state, bottom pill, drawer).
export const metadata = { title: 'Today | StudyPulse' };

export default function Page() {
  return <StudyPulseApp section="today" Page={TodayPage} />;
}
