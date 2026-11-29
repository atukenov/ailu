import { AboutForm } from '@/components/about-form';
import { Card, Screen, T } from '@/components/ui';
import { useStrings } from '@/i18n';
import { useSession } from '@/session';

// Right after the name on the first sign-in, and once for people who signed up before it existed.
export default function About() {
  const s = useStrings();
  const { user, setUser } = useSession();
  return (
    <Screen>
      <Card>
        <T variant="heading">{s.aboutTitle}</T>
        <T variant="secondary">{s.aboutHint}</T>
        <AboutForm user={user} onSaved={setUser} />
      </Card>
    </Screen>
  );
}
