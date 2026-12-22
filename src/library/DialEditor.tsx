// The DialKit panel. Loaded by main.tsx in development only, so it and its styles stay out of
// production builds.
import { DialRoot } from 'dialkit';
import 'dialkit/styles.css';

export default function DialEditor() {
  return <DialRoot position="top-right" theme="dark" defaultOpen={false} />;
}
