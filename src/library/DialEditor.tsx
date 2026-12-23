// The DialKit panel. Loaded by main.tsx on the dev server only, so it and its styles stay out of
// every build.
import { DialRoot } from 'dialkit';
import 'dialkit/styles.css';

export default function DialEditor() {
  return <DialRoot position="top-right" theme="dark" defaultOpen={false} />;
}
