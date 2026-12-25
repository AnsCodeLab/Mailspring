import React from 'react';

export type TurnActionKind = 'copy' | 'retry';

export interface TurnAction {
  kind: TurnActionKind;
  title: string;
  onClick: () => void;
}

export interface ChatTurnProps {
  role: 'user' | 'assistant';
  // Reply content for the bubble (already rendered by the caller).
  children: React.ReactNode;
  // Per-turn "Use as draft reply" button, shown below an assistant reply.
  draftLabel?: string;
  onDraft?: () => void;
  // Copy / retry buttons, shown below the turn on hover.
  actions?: TurnAction[];
}

const ICON_PROPS = {
  width: 14,
  height: 14,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function ActionIcon({ kind }: { kind: TurnActionKind }) {
  if (kind === 'copy') {
    return (
      <svg {...ICON_PROPS}>
        <rect x="9" y="9" width="13" height="13" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>
    );
  }
  return (
    <svg {...ICON_PROPS}>
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 .49-4.91" />
    </svg>
  );
}

// One conversation turn. Assistant replies are plain text at full panel width; user
// messages sit in a right-aligned bubble. Actions live below the turn so the reply
// keeps the whole width.
export const ChatTurn: React.FC<ChatTurnProps> = ({
  role,
  children,
  draftLabel,
  onDraft,
  actions = [],
}) => {
  const hasFooter = (draftLabel && onDraft) || actions.length > 0;
  return (
    <div className={`ai-turn ${role}`}>
      <div className="ai-turn-body">
        <div className="ai-bubble">{children}</div>
        {hasFooter && (
          <div className="ai-turn-footer">
            {draftLabel && onDraft && (
              <button className="ai-bubble-draft-btn" onClick={onDraft}>
                {draftLabel}
              </button>
            )}
            {actions.length > 0 && (
              <div className="ai-turn-actions">
                {actions.map((a) => (
                  <button
                    key={a.kind}
                    className="ai-turn-action-btn"
                    title={a.title}
                    onClick={a.onClick}
                  >
                    <ActionIcon kind={a.kind} />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
ChatTurn.displayName = 'ChatTurn';
