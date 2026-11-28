import { Icon } from './icons';
import { Wordmark } from './Wordmark';
import './styles/index.css';

/** Full-screen notice for browsers without WebGL2. */
export function Unsupported({ message }: { message: string }) {
  return (
    <main className="unsupported">
      <div className="unsupported__card" role="alert">
        <Wordmark />
        <h1 className="unsupported__title">This browser cannot draw the landscape</h1>
        <p className="unsupported__text">{message}</p>
        <p className="unsupported__hint">
          <Icon name="desktop" size={15} />
          Cairn runs in current desktop Chrome, Edge, Firefox and Safari. Shared links open on phones too.
        </p>
      </div>
    </main>
  );
}
