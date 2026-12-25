import { ComposerCommandKey } from './config';

export type ComposerCommand = { key: ComposerCommandKey; label: string };

// Menu order: commands that write new text, then commands that change existing text
export const COMPOSER_COMMAND_GROUPS: Array<{ label: string; commands: ComposerCommand[] }> = [
  {
    label: 'Write',
    commands: [
      { key: 'reply', label: 'Draft a reply' },
      { key: 'nextline', label: 'Suggest next line' },
    ],
  },
  {
    label: 'Change',
    commands: [
      { key: 'rewrite', label: 'Rewrite' },
      { key: 'shorter', label: 'Make shorter' },
      { key: 'longer', label: 'Make longer' },
      { key: 'formal', label: 'More formal' },
      { key: 'casual', label: 'More casual' },
      { key: 'grammar', label: 'Fix grammar' },
    ],
  },
];

export const COMPOSER_COMMANDS: ComposerCommand[] = COMPOSER_COMMAND_GROUPS.flatMap(
  (g) => g.commands
);
