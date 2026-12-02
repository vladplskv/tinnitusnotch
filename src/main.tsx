import { render } from '@solidjs/web';
import { createSignal, Match, onCleanup, onSettled, Switch } from 'solid-js';
import FrequencyWorkspacePage from './features/frequency-workspace/ui/frequency-workspace-page';
import { legacyRedirectTarget, matchWorkspacePath } from './workspace-route';
import '@/styles/globals.css';

const base = import.meta.env.BASE_URL.replace(/\/$/, '');

function LegacyRedirect(props: { onRedirect: () => void }) {
  onSettled(() => {
    history.replaceState(
      history.state,
      '',
      legacyRedirectTarget(base, location),
    );
    props.onRedirect();
  });
  return (
    <main class="grid min-h-dvh place-items-center p-6">
      <p class="text-muted-foreground text-sm">Открываем приложение…</p>
    </main>
  );
}

function App() {
  const currentRoute = () => matchWorkspacePath(location.pathname, base);
  const [route, setRoute] = createSignal(currentRoute());
  const navigate = () => setRoute(currentRoute());
  window.addEventListener('popstate', navigate);
  onCleanup(() => window.removeEventListener('popstate', navigate));
  return (
    <Switch>
      <Match when={route() === 'legacy'}>
        <LegacyRedirect onRedirect={navigate} />
      </Match>
      <Match when={route() === 'workspace'}>
        <FrequencyWorkspacePage />
      </Match>
    </Switch>
  );
}

render(() => <App />, document.body);
