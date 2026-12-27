import StudyPulseApp from '../../components/StudyPulseApp.js';
import AccountPage from '../../components/sections/AccountPage.js';

// AccountPage: dedicated account.html for create, sign in, reset,
// guest upgrade and signed-in settings.
export const metadata = { title: 'Account | StudyPulse' };

export default function Page() {
  return <StudyPulseApp section="account" Page={AccountPage} />;
}
