import { memo, type Ref } from 'react';
import { GelButton, Readout } from './controls';
import type { HistoryModel } from './types';
import { Wordmark } from './Wordmark';

interface Props {
  title: string;
  history: HistoryModel;
  onUndo: () => void;
  onRedo: () => void;
  onCopyLink: () => void;
  /** The samples strip is shown (the Samples button is latched). */
  samplesOpen: boolean;
  samplesRef?: Ref<HTMLButtonElement>;
  onToggleSamples: () => void;
}

export const TopBar = memo(function TopBar({ title, history, onUndo, onRedo, onCopyLink, samplesOpen, samplesRef, onToggleSamples }: Props) {
  return (
    <header className="topbar">
      <Wordmark />
      <div className="topbar__scene" data-hint="The scene you are building. Everything here travels inside the share link.">
        <span className="engraved engraved--label">Scene</span>
        <Readout className="readout--title">{title}</Readout>
      </div>
      <div className="topbar__actions">
        <GelButton
          icon="samples"
          label="Samples"
          testId="samples-button"
          ref={samplesRef}
          aria-expanded={samplesOpen}
          aria-controls={samplesOpen ? 'samples-strip' : undefined}
          hint="Samples: six ready-made scenes to start from. One click opens one; Undo returns to your scene."
          onClick={onToggleSamples}
        />
        <span className="topbar__divider" aria-hidden="true" />
        <GelButton
          shape="round"
          size="sm"
          icon="undo"
          testId="undo"
          aria-label="Undo"
          hint="Undo the last change."
          keyHint="Ctrl Z"
          disabled={!history.canUndo}
          onClick={onUndo}
        />
        <GelButton
          shape="round"
          size="sm"
          icon="redo"
          testId="redo"
          aria-label="Redo"
          hint="Redo the change you just undid."
          keyHint="Ctrl Y"
          disabled={!history.canRedo}
          onClick={onRedo}
        />
        <span className="topbar__divider" aria-hidden="true" />
        <GelButton
          icon="link"
          label="Copy link"
          testId="copy-link"
          hint="Copy link: a URL that reopens this exact scene, sculpting included. No account needed."
          onClick={onCopyLink}
        />
      </div>
    </header>
  );
});
