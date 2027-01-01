import './sound.css';
import { play } from './player';
import { changeSoundSettings, type SoundSettings, useSoundSettings } from './settings';

const text = {
  group: '소리',
  effects: '효과음',
  music: '배경음',
};

const icons: Record<keyof SoundSettings, string> = {
  effects: 'M3 9h4l5-4v14l-5-4H3zM15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12',
  music: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
};

/** 효과음과 배경음을 따로 끄고 켠다. 낭독기는 이름과 켜짐/꺼짐을 읽는다. */
export function SoundButtons() {
  const settings = useSoundSettings();
  const toggle = (kind: keyof SoundSettings) => {
    changeSoundSettings({ [kind]: !settings[kind] });
    // 켰다는 것을 소리로 알린다.
    if (kind === 'effects' && !settings.effects) play('card');
  };
  return (
    <div className="sound-buttons" role="group" aria-label={text.group}>
      {(['effects', 'music'] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          role="switch"
          aria-checked={settings[kind]}
          data-testid={`sound-${kind}`}
          onClick={() => toggle(kind)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={icons[kind]} />
            {!settings[kind] && <path d="M3 3l18 18" />}
          </svg>
          {text[kind]}
        </button>
      ))}
    </div>
  );
}
