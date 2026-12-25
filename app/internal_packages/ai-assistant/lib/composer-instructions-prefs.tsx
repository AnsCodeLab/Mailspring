import React from 'react';
import { localized } from 'mailspring-exports';
import { SettingsGroup, SettingsRow } from 'mailspring-component-kit';
import { AIConfig, DEFAULT_COMPOSER_INSTRUCTIONS } from './config';
import { COMPOSER_COMMANDS } from './composer-commands';

// One editable instruction per composer AI command. An empty field means the default, which
// is shown as the placeholder. The fixed output rules are not editable here.
export class ComposerInstructionsSection extends React.Component {
  static displayName = 'ComposerInstructionsSection';

  _set(key: string, value: string) {
    if (value) AppEnv.config.set(key, value);
    else AppEnv.config.unset(key);
    this.forceUpdate();
  }

  render() {
    return (
      <SettingsGroup
        heading={localized('Composer commands')}
        description={localized(
          'The instruction each AI command in the composer sends to the model. Leave a field empty to use the default. Rules that keep the output usable, such as returning only the email text, are always applied.'
        )}
      >
        {COMPOSER_COMMANDS.map(({ key, label }) => {
          const configKey = AIConfig.composerInstructionKey(key);
          const value = String(AppEnv.config.get(configKey) ?? '');
          const id = `composer-instruction-${key}`;
          return (
            <SettingsRow key={key} label={<label htmlFor={id}>{localized(label)}</label>}>
              <button
                type="button"
                className="btn-bare composer-instruction-reset"
                disabled={!value}
                onClick={() => this._set(configKey, '')}
              >
                {localized('Reset to default')}
              </button>
              <textarea
                id={id}
                className="composer-instruction-field"
                rows={2}
                value={value}
                placeholder={DEFAULT_COMPOSER_INSTRUCTIONS[key]}
                onChange={(e) => this._set(configKey, e.target.value)}
              />
            </SettingsRow>
          );
        })}
      </SettingsGroup>
    );
  }
}
