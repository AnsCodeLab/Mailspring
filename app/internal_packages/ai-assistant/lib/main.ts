import {
  Actions,
  ComponentRegistry,
  WorkspaceStore,
  PreferencesUIStore,
  localized,
} from 'mailspring-exports';
import { AIConfig } from './config';

// Config subscriptions + prefs tab teardown — live for the whole package lifetime.
let coreDisposables: Array<() => void> = [];
// Feature UI + indexer — gated by the enabled/kb toggles, torn down on each sync.
let featureDisposables: Array<() => void> = [];
let prefsTab: any = null;

function registerPreferences() {
  prefsTab = new PreferencesUIStore.TabItem({
    tabId: 'AIAssistant',
    displayName: localized('AI Assistant'),
    componentClassFn: () => require('./preferences').default,
  });
  PreferencesUIStore.registerPreferencesTab(prefsTab);
}

const CHAT_COLUMN = 'AIChat';

// The chat column of each mail sheet hosts one panel that lives as long as the feature, so
// closing it, going back to the list or visiting another section keeps a reply streaming and
// a pending send counting down. The newest mounted host, the sheet on top, holds the panel.
function makeChatColumnHost(React: any, panelRoot: HTMLElement) {
  const hosts: HTMLElement[] = [];
  const adopt = () => {
    const host = hosts[hosts.length - 1];
    if (!host) {
      panelRoot.remove();
    } else if (panelRoot.parentElement !== host) {
      host.appendChild(panelRoot);
      // A moved node loses its scroll position; show the latest message, as a new turn does.
      const scroll = panelRoot.querySelector('.ai-chat-scroll');
      if (scroll) scroll.scrollTop = scroll.scrollHeight;
    }
  };

  return class AIChatColumn extends React.Component {
    static displayName = 'AIChatColumn';
    // Column bounds; the sheet stores the width the user drags it to.
    static containerStyles = { minWidth: 280, maxWidth: 900 };
    _host = React.createRef();

    componentDidMount() {
      hosts.push(this._host.current);
      adopt();
    }

    componentWillUnmount() {
      hosts.splice(hosts.indexOf(this._host.current), 1);
      adopt();
    }

    render() {
      return React.createElement('div', { ref: this._host, className: 'ai-chat-column' });
    }
  };
}

// The chat panel is its own sheet column, docked between the email and the thread sidebar
// (last in the list-mode mailbox), so the sheet owns its width, resizing and placement.
function registerChatColumn(ChatPanel: any) {
  const React = require('react');
  const ReactDOM = require('react-dom');
  const panelRoot = document.createElement('div');
  panelRoot.className = 'ai-chat-panel-root';
  ReactDOM.render(React.createElement(ChatPanel), panelRoot);
  const ChatColumn = makeChatColumnHost(React, panelRoot);

  const removeFromThreads = WorkspaceStore.insertColumn(
    'Threads',
    CHAT_COLUMN,
    'MessageListSidebar'
  );
  const removeFromThread = WorkspaceStore.insertColumn('Thread', CHAT_COLUMN, 'MessageListSidebar');
  const location = WorkspaceStore.Location[CHAT_COLUMN];

  if (AppEnv.getColumnWidth(CHAT_COLUMN) == null) {
    AppEnv.storeColumnWidth({ id: CHAT_COLUMN, width: AIConfig.getPanelWidth() });
  }

  // Closing the panel hides the column, so the email takes the space back.
  const syncHidden = () => {
    if (WorkspaceStore.isLocationHidden(location) === AIConfig.isPanelOpen()) {
      Actions.toggleWorkspaceLocationHidden(location);
    }
  };
  syncHidden();
  const openSub = AppEnv.config.onDidChange(AIConfig.keys.panelOpen, syncHidden);

  ComponentRegistry.register(ChatColumn, { location });
  featureDisposables.push(() => {
    ComponentRegistry.unregister(ChatColumn);
    openSub.dispose();
    removeFromThreads();
    removeFromThread();
    ReactDOM.unmountComponentAtNode(panelRoot);
    panelRoot.remove();
  });
}

function registerFeatureUI() {
  const { default: ChatPanel, AIToggleButton } = require('./chat-panel');
  registerChatColumn(ChatPanel);

  // Only the mail sheets have the chat column the button opens.
  ComponentRegistry.register(AIToggleButton, {
    locations: [
      WorkspaceStore.Sheet.Threads.Toolbar.Right,
      WorkspaceStore.Sheet.Thread.Toolbar.Right,
    ],
  });
  featureDisposables.push(() => ComponentRegistry.unregister(AIToggleButton));

  const ThreadChatBadge = require('./thread-chat-badge').default;
  ComponentRegistry.register(ThreadChatBadge, { role: 'ThreadListIcon' });
  featureDisposables.push(() => ComponentRegistry.unregister(ThreadChatBadge));

  const ComposerAssist = require('./composer-assist').default;
  ComponentRegistry.register(ComposerAssist, { role: 'Composer:ActionButton' });
  featureDisposables.push(() => ComponentRegistry.unregister(ComposerAssist));

  const { Skills } = require('./skills/registry');
  const { kbSearchSkill } = require('./skills/builtin/kb-search');
  const { mailboxSearchSkill } = require('./skills/builtin/mailbox-search');
  const { openEmailSkill } = require('./skills/builtin/open-email');
  const { createDraftSkill } = require('./skills/builtin/create-draft');
  const { fetchUrlSkill } = require('./skills/builtin/fetch-url');
  const { webSearchSkill } = require('./skills/builtin/web-search');
  const { sendEmailSkill } = require('./skills/builtin/send-email');
  const { trashThreadSkill, archiveThreadSkill } = require('./skills/builtin/manage-thread');
  const allSkills = [
    kbSearchSkill,
    mailboxSearchSkill,
    openEmailSkill,
    createDraftSkill,
    fetchUrlSkill,
    webSearchSkill,
    sendEmailSkill,
    trashThreadSkill,
    archiveThreadSkill,
  ];
  allSkills.forEach((s: any) => Skills.register(s));
  featureDisposables.push(() => allSkills.forEach((s: any) => Skills.unregister(s.name)));
}

export function activate() {
  const { windowType } = AppEnv.getLoadSettings();

  if (windowType === 'composer') {
    // In the composer window only register the AI assist toolbar button.
    // Everything else (indexer, chat panel, skills) belongs to the default window only.
    if (AIConfig.isEnabled()) {
      const ComposerAssist = require('./composer-assist').default;
      ComponentRegistry.register(ComposerAssist, { role: 'Composer:ActionButton' });
      coreDisposables.push(() => ComponentRegistry.unregister(ComposerAssist));
    }
    return;
  }

  // Preferences tab is always available so the user can enable the feature.
  registerPreferences();

  const sync = () => {
    teardownFeature();
    if (AIConfig.isEnabled()) {
      registerFeatureUI();
      if (AIConfig.isKnowledgeBaseEnabled()) {
        try {
          require('./indexer').Indexer.start();
          featureDisposables.push(() => require('./indexer').Indexer.stop());
        } catch (e) {
          // indexer not yet implemented; guard prevents console error on KB toggle
        }
      }
    }
  };
  // React to the master toggle and KB toggle without a restart.
  const sub1 = AppEnv.config.onDidChange(AIConfig.keys.enabled, sync);
  const sub2 = AppEnv.config.onDidChange(AIConfig.keys.kbEnabled, sync);
  coreDisposables.push(
    () => sub1.dispose(),
    () => sub2.dispose()
  );
  sync();
}

function teardownFeature() {
  // Tear down only the gated feature UI + indexer; leave core subscriptions intact.
  featureDisposables.forEach((d) => d());
  featureDisposables = [];
}

export function deactivate() {
  teardownFeature();
  coreDisposables.forEach((d) => d());
  coreDisposables = [];
  if (prefsTab) PreferencesUIStore.unregisterPreferencesTab(prefsTab.sectionId);
}
