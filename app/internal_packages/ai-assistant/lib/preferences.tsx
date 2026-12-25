import React from 'react';
import { localized, KeyManager } from 'mailspring-exports';
import {
  SettingsGroup,
  SettingsPageHeading,
  SettingsRow,
  Switch,
  TextSelect,
} from 'mailspring-component-kit';
import { AIConfig, RAG_DEFAULTS, KEY_API, KEY_WEBSEARCH_API } from './config';
import { computeAutoTune, autoTuneDescription, AutoTuneResult, CorpusStats } from './auto-tune';
import { AIService } from './ai-service';
import { ComposerInstructionsSection } from './composer-instructions-prefs';

const IN_APP_MODELS = [
  {
    id: 'Xenova/all-MiniLM-L6-v2',
    label: 'all-MiniLM-L6-v2',
    desc: 'Fast & small, recommended for most users',
    size: '~23 MB',
    dims: 384,
  },
  {
    id: 'Xenova/all-MiniLM-L12-v2',
    label: 'all-MiniLM-L12-v2',
    desc: 'More accurate than L6, still compact',
    size: '~33 MB',
    dims: 384,
  },
  {
    id: 'Xenova/all-mpnet-base-v2',
    label: 'all-mpnet-base-v2',
    desc: 'High accuracy, larger vectors',
    size: '~90 MB',
    dims: 768,
  },
  {
    id: 'BAAI/bge-small-en-v1.5',
    label: 'bge-small-en-v1.5',
    desc: 'High quality English embeddings, very fast',
    size: '~33 MB',
    dims: 384,
  },
  {
    id: 'BAAI/bge-base-en-v1.5',
    label: 'bge-base-en-v1.5',
    desc: 'Top-tier English quality',
    size: '~109 MB',
    dims: 768,
  },
  {
    id: 'nomic-ai/nomic-embed-text-v1',
    label: 'nomic-embed-text-v1',
    desc: 'Strong general-purpose English embeddings',
    size: '~137 MB',
    dims: 768,
  },
  {
    id: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    label: 'multilingual-MiniLM-L12-v2',
    desc: 'Multilingual support (50+ languages)',
    size: '~75 MB',
    dims: 384,
  },
] as const;

const WEB_SEARCH_PROVIDERS = [
  {
    id: 'brave',
    label: 'Brave Search',
    sublabel: 'Free tier: 2,000 req/month',
    url: 'https://api.search.brave.com/res/v1/web/search',
    keyUrl: 'https://brave.com/search/api/',
  },
  {
    id: 'tavily',
    label: 'Tavily',
    sublabel: 'Free tier: 1,000 req/month, AI-optimized',
    url: 'https://api.tavily.com/search',
    keyUrl: 'https://tavily.com/',
  },
  {
    id: 'serper',
    label: 'Serper',
    sublabel: 'Free: 2,500 req, Google results',
    url: 'https://google.serper.dev/search',
    keyUrl: 'https://serper.dev/',
  },
  {
    id: 'exa',
    label: 'Exa',
    sublabel: 'Free tier: 20,000 req/month, AI-native search',
    url: 'https://api.exa.ai/search',
    keyUrl: 'https://exa.ai/',
  },
  {
    id: 'searxng',
    label: 'SearXNG',
    sublabel: 'Self-hosted, no API key needed',
    url: 'http://localhost:8888',
    keyUrl: null,
  },
  { id: 'custom', label: 'Custom', sublabel: '', url: '', keyUrl: null },
] as const;

const CHAT_PROVIDERS = [
  {
    id: 'openai',
    label: 'OpenAI',
    sublabel: 'Cloud (requires API key)',
    url: 'https://api.openai.com/v1',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    sublabel: 'Cloud (requires API key)',
    url: 'https://api.anthropic.com/v1',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    sublabel: 'Cloud (requires API key)',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  {
    id: 'local',
    label: 'Local (OpenAI-compatible)',
    sublabel: 'Ollama, LM Studio, vLLM, Jan (no API key needed)',
    url: 'http://localhost:11434/v1',
  },
] as const;

interface CliPanel {
  note: string;
  pathLabel: string;
  pathKey: string;
  pathValue: string;
  pathPlaceholder: string;
  modelKey: string;
  modelValue: string;
  defaultLabel: string;
  modelPlaceholder: string;
  refreshTitle: string;
  /** Always shown under the Model row. */
  installHint?: string;
  /** Shown under the Model row while the list is empty. */
  unavailableHint?: string;
}

function detectChatProvider(url: string): string {
  if (url.includes('api.openai.com')) return 'openai';
  if (url.includes('api.anthropic.com')) return 'anthropic';
  if (url.includes('generativelanguage.googleapis.com')) return 'gemini';
  return 'local';
}

function detectWebSearchProvider(url: string) {
  if (url.includes('brave.com')) return 'brave';
  if (url.includes('tavily.com')) return 'tavily';
  if (url.includes('serper.dev')) return 'serper';
  if (url.includes('exa.ai')) return 'exa';
  if (url.includes('localhost') || url.includes('searxng') || url.includes('searx'))
    return 'searxng';
  return url ? 'custom' : 'brave';
}

export default class AIPreferences extends React.Component<
  Record<string, never>,
  {
    apiKey: string;
    webSearchApiKey: string;
    testing: boolean;
    testResult: string;
    testOk: boolean;
    advancedOpen: boolean;
    availableModels: string[];
    loadingModels: boolean;
    indexProgress: { done: number; total: number; running: boolean };
    reindexing: boolean;
    backendStatus: 'idle' | 'checking' | 'ready' | 'error';
    backendError: string;
    embedSelectValue: string;
    webSearchProvider: string;
    endpointValue: string;
    selectedProvider: string;
    advancedResetKey: number;
    ragMode: 'default' | 'auto-tune' | 'custom';
    preferSpeed: boolean;
    autoTuning: boolean;
    autoTuneStats: CorpusStats | null;
    autoTuneValues: AutoTuneResult | null;
    adv: {
      chunkSize: number;
      chunkOverlap: number;
      retrieveK: number;
      minScore: number;
      contextBudget: number;
      historyFraction: number;
      maxAgentSteps: number;
      webSearchResults: number;
    };
  }
> {
  state = {
    apiKey: '',
    webSearchApiKey: '',
    testing: false,
    testResult: '',
    testOk: false,
    advancedOpen: false,
    availableModels: [] as string[],
    loadingModels: false,
    indexProgress: { done: 0, total: 0, running: false },
    reindexing: false,
    backendStatus: 'idle' as 'idle' | 'checking' | 'ready' | 'error',
    backendError: '',
    embedSelectValue: AIConfig.getEmbeddingInAppModel(),
    webSearchProvider: detectWebSearchProvider(AIConfig.getWebSearchUrl()),
    endpointValue: AIConfig.getEndpoint(),
    selectedProvider: detectChatProvider(AIConfig.getEndpoint()),
    advancedResetKey: 0,
    ragMode: AIConfig.getRagMode(),
    preferSpeed: AIConfig.isRagPreferSpeedEnabled(),
    autoTuning: false,
    autoTuneStats: null as CorpusStats | null,
    autoTuneValues: null as AutoTuneResult | null,
    adv: {
      chunkSize: AIConfig.getChunkSize(),
      chunkOverlap: AIConfig.getChunkOverlap(),
      retrieveK: AIConfig.getRetrieveK(),
      minScore: AIConfig.getMinScore(),
      contextBudget: AIConfig.getContextBudget(),
      historyFraction: AIConfig.getHistoryFraction(),
      maxAgentSteps: AIConfig.getMaxAgentSteps(),
      webSearchResults: AIConfig.getWebSearchResults(),
    },
  };
  private progressInterval: ReturnType<typeof setInterval> | null = null;
  private _endpointSub: { dispose: () => void } | null = null;
  // Key fields whose text was edited since it was loaded or last saved. Only those are written
  // back on blur, so leaving a field that hasn't loaded yet or wasn't typed in never touches the key.
  private _editedKeys = new Set<string>();
  // Key fields typed in since mount. Unlike _editedKeys this is never cleared, so a keychain read
  // that finishes late cannot put an older key back over what the user typed or deleted.
  private _typedKeys = new Set<string>();

  componentDidMount() {
    this._loadKey(KEY_API, 'apiKey');
    this._loadKey(KEY_WEBSEARCH_API, 'webSearchApiKey');
    this._startProgressPolling();
    if (AIConfig.isKnowledgeBaseEnabled()) this._checkBackendReady();
    this._fetchModels();
    this._endpointSub = AppEnv.config.onDidChange(AIConfig.keys.endpoint, () => {
      this._fetchModels();
    });
  }

  componentWillUnmount() {
    this._stopProgressPolling();
    if (this._endpointSub) this._endpointSub.dispose();
  }

  _fetchModels = async () => {
    this.setState({ loadingModels: true });
    const models = await AIService.listModels();
    this.setState({ availableModels: models, loadingModels: false });
  };

  _startProgressPolling() {
    this._stopProgressPolling();
    if (!AIConfig.isKnowledgeBaseEnabled()) return;
    this.progressInterval = setInterval(() => {
      const { Indexer } = require('./indexer');
      this.setState({ indexProgress: Indexer.progress() });
    }, 2000);
  }

  _stopProgressPolling() {
    if (this.progressInterval) {
      clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
  }

  _reindex = async () => {
    this.setState({ reindexing: true });
    try {
      const { Indexer } = require('./indexer');
      await Indexer.reindexAll();
    } finally {
      this.setState({ reindexing: false });
    }
  };

  _clearIndex = () => {
    const { Indexer } = require('./indexer');
    Indexer.clear();
    this.setState({ indexProgress: { done: 0, total: 0, running: false } });
  };

  _checkBackendReady = async () => {
    this.setState({ backendStatus: 'checking', backendError: '' });
    try {
      const { getEmbeddingProvider } = require('./embeddings/provider');
      await getEmbeddingProvider().ready();
      this.setState({ backendStatus: 'ready' });
    } catch (e) {
      this.setState({ backendStatus: 'error', backendError: (e as Error).message });
    }
  };

  _restartIndexer = () => {
    const { Indexer } = require('./indexer');
    Indexer.stop();
    if (AIConfig.isKnowledgeBaseEnabled()) Indexer.start();
  };

  _set = (key: string, value: any) => {
    AppEnv.config.set(key, value);
    this.setState({} as never, () => {
      if (key === AIConfig.keys.kbEnabled) {
        this._startProgressPolling();
        if (AIConfig.isKnowledgeBaseEnabled()) {
          this._checkBackendReady().then(() => {
            if (this.state.backendStatus === 'ready') this._restartIndexer();
          });
        }
      }
      if (
        key === AIConfig.keys.embedBackend ||
        key === AIConfig.keys.embedInAppModel ||
        key === AIConfig.keys.embedServerUrl ||
        key === AIConfig.keys.embedModel
      ) {
        this._checkBackendReady().then(() => {
          if (AIConfig.isKnowledgeBaseEnabled() && this.state.backendStatus === 'ready') {
            this._restartIndexer();
          }
        });
      }
    });
  };

  _loadKey = (name: string, field: 'apiKey' | 'webSearchApiKey') => {
    KeyManager.getPassword(name).then((k) => {
      if (!this._typedKeys.has(name)) this.setState({ [field]: k || '' } as never);
    });
  };

  _editKey = (name: string, field: 'apiKey' | 'webSearchApiKey', value: string) => {
    this._editedKeys.add(name);
    this._typedKeys.add(name);
    this.setState({ [field]: value } as never);
  };

  _saveKey = (name: string, value: string) => {
    if (!this._editedKeys.delete(name)) return;
    if (value) KeyManager.replacePassword(name, value);
    else KeyManager.deletePassword(name);
  };

  _resetAdvanced = () => {
    const K = AIConfig.keys;
    Object.entries({
      [K.chunkSize]: RAG_DEFAULTS.chunkSize,
      [K.chunkOverlap]: RAG_DEFAULTS.chunkOverlap,
      [K.retrieveK]: RAG_DEFAULTS.retrieveK,
      [K.minScore]: RAG_DEFAULTS.minScore,
      [K.contextBudget]: RAG_DEFAULTS.contextBudget,
      [K.historyFraction]: RAG_DEFAULTS.historyFraction,
      [K.maxAgentSteps]: RAG_DEFAULTS.maxAgentSteps,
      [K.webSearchResults]: RAG_DEFAULTS.webSearchResults,
    }).forEach(([key, val]) => AppEnv.config.set(key, val));
    this.setState({
      advancedResetKey: this.state.advancedResetKey + 1,
      adv: {
        chunkSize: RAG_DEFAULTS.chunkSize,
        chunkOverlap: RAG_DEFAULTS.chunkOverlap,
        retrieveK: RAG_DEFAULTS.retrieveK,
        minScore: RAG_DEFAULTS.minScore,
        contextBudget: RAG_DEFAULTS.contextBudget,
        historyFraction: RAG_DEFAULTS.historyFraction,
        maxAgentSteps: RAG_DEFAULTS.maxAgentSteps,
        webSearchResults: RAG_DEFAULTS.webSearchResults,
      },
    });
  };

  _applyParamValues = (values: AutoTuneResult) => {
    const K = AIConfig.keys;
    AppEnv.config.set(K.chunkSize, values.chunkSize);
    AppEnv.config.set(K.chunkOverlap, values.chunkOverlap);
    AppEnv.config.set(K.retrieveK, values.retrieveK);
    AppEnv.config.set(K.minScore, values.minScore);
    AppEnv.config.set(K.contextBudget, values.contextBudget);
    AppEnv.config.set(K.historyFraction, values.historyFraction);
    AppEnv.config.set(K.maxAgentSteps, values.maxAgentSteps);
    AppEnv.config.set(K.webSearchResults, values.webSearchResults);
  };

  _runAutoTune = () => {
    const { Indexer } = require('./indexer');
    const stats: CorpusStats = Indexer.corpusStats();
    const values = computeAutoTune(stats, AIConfig.getModel(), {
      preferSpeed: this.state.preferSpeed,
    });
    this._applyParamValues(values);
    this.setState({
      autoTuning: false,
      autoTuneStats: stats,
      autoTuneValues: values,
      adv: { ...values },
    });
  };

  _setPreferSpeed = (preferSpeed: boolean) => {
    AppEnv.config.set(AIConfig.keys.ragPreferSpeed, preferSpeed);
    this.setState({ preferSpeed }, () => this._runAutoTune());
  };

  _setRagMode = (mode: 'default' | 'auto-tune' | 'custom') => {
    AppEnv.config.set(AIConfig.keys.ragMode, mode);
    if (mode === 'default') {
      this._applyParamValues(RAG_DEFAULTS as AutoTuneResult);
      this.setState({
        ragMode: 'default',
        advancedResetKey: this.state.advancedResetKey + 1,
        adv: { ...RAG_DEFAULTS },
      });
    } else if (mode === 'auto-tune') {
      this.setState({ ragMode: 'auto-tune', autoTuning: true }, () => this._runAutoTune());
    } else {
      this.setState({ ragMode: 'custom' });
    }
  };

  _test = async () => {
    this.setState({ testing: true, testResult: '', testOk: false });
    const [r] = await Promise.all([
      AIService.testConnection(),
      new Promise((res) => setTimeout(res, 600)),
    ]);
    const ok = (r as any).ok === true;
    const detail = (r as any).error as string | undefined;
    this.setState({
      testing: false,
      testOk: ok,
      testResult: ok
        ? detail || localized('Connected')
        : localized('Connection failed: %@', detail || localized('no reason given')),
    });
  };

  // The CLI transports share one layout. Each is keyed by provider in render() so the
  // uncontrolled path and model inputs remount instead of carrying the previous provider's text.
  _cliPanel(): CliPanel | null {
    const K = AIConfig.keys;
    switch (AIConfig.getProvider()) {
      case 'claude-cli':
        return {
          note: localized(
            'Uses your local Claude Code CLI login (subscription, no API key). ' +
              'Agent skills (Send Email, Search Mailbox, etc.) are not available in this mode. ' +
              'Use it for chat and composer assist only.'
          ),
          pathLabel: localized('Claude CLI path'),
          pathKey: K.claudeCliPath,
          pathValue: AIConfig.getClaudeCliPath(),
          pathPlaceholder: 'claude',
          modelKey: K.claudeCliModel,
          modelValue: AIConfig.getClaudeCliModel(),
          defaultLabel: localized('CLI default (last used)'),
          modelPlaceholder: localized('Blank for CLI default, or e.g. sonnet, opus'),
          refreshTitle: localized('Reload models available to your subscription'),
          unavailableHint: localized(
            'Model list unavailable. Run "claude" in a terminal and sign in, then reload.'
          ),
        };
      case 'omp-cli':
        return {
          note: localized(
            'Uses your local omp CLI and the model sign-ins it already holds (no API key). ' +
              'omp runs with all tools, memory and extensions turned off. ' +
              'Agent skills (Send Email, Search Mailbox, etc.) are not available in this mode. ' +
              'Use it for chat and composer assist only.'
          ),
          pathLabel: localized('omp CLI path'),
          pathKey: K.ompCliPath,
          pathValue: AIConfig.getOmpCliPath(),
          pathPlaceholder: 'omp',
          modelKey: K.ompCliModel,
          modelValue: AIConfig.getOmpCliModel(),
          defaultLabel: localized('omp default'),
          modelPlaceholder: localized('Blank for omp default, or e.g. anthropic/claude-sonnet-5-5'),
          refreshTitle: localized('Reload models available in omp'),
          unavailableHint: localized(
            'Model list unavailable. Run "omp" in a terminal and sign in, then reload.'
          ),
        };
      case 'cursor-cli':
        return {
          note: localized(
            'Uses your local Cursor Agent CLI login (subscription, no API key). ' +
              'Agent skills (Send Email, Search Mailbox, etc.) are not available in this mode. ' +
              'Use it for chat and composer assist only.'
          ),
          pathLabel: localized('Cursor CLI path'),
          pathKey: K.cursorCliPath,
          pathValue: AIConfig.getCursorCliPath(),
          pathPlaceholder: 'agent',
          modelKey: K.cursorCliModel,
          modelValue: AIConfig.getCursorCliModel(),
          defaultLabel: localized('CLI default (last used)'),
          modelPlaceholder: localized('Blank for CLI default, or e.g. gpt-5'),
          refreshTitle: localized('Reload models available to your subscription'),
          unavailableHint: localized(
            'Model list unavailable. Run "agent login" in a terminal, then reload.'
          ),
        };
      case 'antigravity-cli':
        return {
          note: localized(
            'Uses your local Google Antigravity CLI (agy). Sign in once with "agy", then chat ' +
              'and composer assist work without an API key. Agent skills are not available in this mode. ' +
              'Getting started: https://antigravity.google/docs/getting-started'
          ),
          pathLabel: localized('Antigravity CLI path'),
          pathKey: K.antigravityCliPath,
          pathValue: AIConfig.getAntigravityCliPath(),
          pathPlaceholder: 'agy',
          modelKey: K.antigravityCliModel,
          modelValue: AIConfig.getAntigravityCliModel(),
          defaultLabel: localized('CLI default'),
          modelPlaceholder: localized('Blank for CLI default, or e.g. gemini-3.6-flash-medium'),
          refreshTitle: localized('Reload models from agy models'),
          installHint: localized(
            'Install Antigravity CLI from https://antigravity.google/docs/getting-started then run "agy" to sign in.'
          ),
        };
      case 'gemini-cli':
        return {
          note: localized(
            'Uses your local Gemini CLI (npm i -g @google/gemini-cli) with GEMINI_API_KEY, Vertex, or ' +
              'Code Assist Standard/Enterprise. Free Google login was replaced by Antigravity CLI, so prefer ' +
              'that transport for subscription/login. Agent skills are not available in this mode.'
          ),
          pathLabel: localized('Gemini CLI path'),
          pathKey: K.geminiCliPath,
          pathValue: AIConfig.getGeminiCliPath(),
          pathPlaceholder: 'gemini',
          modelKey: K.geminiCliModel,
          modelValue: AIConfig.getGeminiCliModel(),
          defaultLabel: localized('CLI default'),
          modelPlaceholder: localized('Blank for CLI default, or e.g. gemini-2.5-flash'),
          refreshTitle: localized('Reload curated Gemini model list'),
          installHint: localized(
            'Install with npm i -g @google/gemini-cli. For free Google login use Antigravity CLI instead; API key / Vertex / Standard+Enterprise still work here.'
          ),
        };
      default:
        return null;
    }
  }

  _refreshButton(title: string) {
    const { loadingModels } = this.state;
    return (
      <button
        className="btn ai-prefs-refresh"
        onClick={this._fetchModels}
        disabled={loadingModels}
        title={title}
      >
        {loadingModels ? localized('Refreshing') : localized('Refresh')}
      </button>
    );
  }

  _renderCliRows(panel: CliPanel) {
    const { availableModels, loadingModels } = this.state;
    const emptyList = availableModels.length === 0 && !loadingModels;
    const modelHint = panel.installHint ?? (emptyList ? panel.unavailableHint : undefined);
    return (
      <>
        <SettingsRow label={panel.pathLabel}>
          <input
            className="text-field"
            aria-label={panel.pathLabel}
            defaultValue={panel.pathValue}
            onBlur={(e) => this._set(panel.pathKey, e.target.value)}
            placeholder={panel.pathPlaceholder}
          />
        </SettingsRow>
        <SettingsRow label={localized('Model')} hint={modelHint}>
          {availableModels.length > 0 ? (
            <TextSelect
              aria-label={localized('Model')}
              value={availableModels.includes(panel.modelValue) ? panel.modelValue : ''}
              onChange={(e) => this._set(panel.modelKey, e.target.value)}
            >
              <option value="">{panel.defaultLabel}</option>
              {availableModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </TextSelect>
          ) : (
            <input
              className="text-field"
              aria-label={localized('Model')}
              defaultValue={panel.modelValue}
              onBlur={(e) => this._set(panel.modelKey, e.target.value)}
              placeholder={panel.modelPlaceholder}
            />
          )}
          {this._refreshButton(panel.refreshTitle)}
        </SettingsRow>
      </>
    );
  }

  _renderApiRows() {
    const K = AIConfig.keys;
    const { availableModels, loadingModels } = this.state;
    const currentModel = AIConfig.getModel();
    const modelInList = availableModels.includes(currentModel);
    return (
      <>
        <SettingsRow label={localized('Provider')}>
          <TextSelect
            aria-label={localized('Provider')}
            value={this.state.selectedProvider}
            onChange={(e) => {
              const p = CHAT_PROVIDERS.find((x) => x.id === e.target.value);
              const url = p?.url || this.state.endpointValue;
              this.setState({ selectedProvider: e.target.value, endpointValue: url });
              this._set(K.endpoint, url);
              this._fetchModels();
            }}
          >
            {CHAT_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.sublabel})
              </option>
            ))}
          </TextSelect>
        </SettingsRow>
        <SettingsRow label={localized('Endpoint URL')}>
          <input
            className="text-field"
            aria-label={localized('Endpoint URL')}
            value={this.state.endpointValue}
            onChange={(e) =>
              this.setState({
                endpointValue: e.target.value,
                selectedProvider: detectChatProvider(e.target.value),
              })
            }
            onBlur={(e) => {
              this._set(K.endpoint, e.target.value);
              this._fetchModels();
            }}
          />
        </SettingsRow>
        <SettingsRow
          label={localized('Model')}
          hint={
            availableModels.length === 0 && !loadingModels
              ? localized('Connect to endpoint to load available models')
              : undefined
          }
        >
          {availableModels.length > 0 ? (
            <TextSelect
              aria-label={localized('Model')}
              value={modelInList ? currentModel : '__manual__'}
              onChange={(e) => {
                if (e.target.value !== '__manual__') this._set(K.model, e.target.value);
              }}
            >
              {availableModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              {!modelInList && (
                <option value="__manual__">{localized('%@ (manual)', currentModel)}</option>
              )}
            </TextSelect>
          ) : (
            <input
              className="text-field"
              aria-label={localized('Model')}
              defaultValue={currentModel}
              onBlur={(e) => this._set(K.model, e.target.value)}
              placeholder="e.g. gpt-4o-mini"
            />
          )}
          {this._refreshButton(localized('Reload models from endpoint'))}
        </SettingsRow>
        <SettingsRow label={localized('API key')}>
          <input
            type="password"
            aria-label={localized('API key')}
            value={this.state.apiKey}
            onChange={(e) => this._editKey(KEY_API, 'apiKey', e.target.value)}
            onBlur={(e) => this._saveKey(KEY_API, e.target.value)}
          />
        </SettingsRow>
      </>
    );
  }

  _renderChatModelGroup() {
    const K = AIConfig.keys;
    const panel = this._cliPanel();
    const { testing, testResult, testOk } = this.state;
    const resultSpan = (
      <span className={`ai-prefs-test-result ${testOk ? 'ok' : 'error'}`}>{testResult}</span>
    );
    return (
      <SettingsGroup heading={localized('Chat model')}>
        <SettingsRow label={localized('Transport')} hint={panel?.note}>
          <TextSelect
            aria-label={localized('Transport')}
            value={AIConfig.getProvider()}
            onChange={(e) => {
              this._set(K.provider, e.target.value);
              this._fetchModels();
            }}
          >
            <option value="api">{localized('OpenAI-compatible API')}</option>
            <option value="claude-cli">{localized('Claude CLI (subscription, local)')}</option>
            <option value="omp-cli">{localized('omp CLI (local)')}</option>
            <option value="cursor-cli">{localized('Cursor CLI (subscription, local)')}</option>
            <option value="antigravity-cli">{localized('Antigravity CLI (local)')}</option>
            <option value="gemini-cli">{localized('Gemini CLI (local)')}</option>
          </TextSelect>
        </SettingsRow>
        {panel ? (
          <React.Fragment key={AIConfig.getProvider()}>{this._renderCliRows(panel)}</React.Fragment>
        ) : (
          this._renderApiRows()
        )}
        <SettingsRow
          label={localized('Connection')}
          hint={
            testResult
              ? testOk
                ? resultSpan
                : { type: 'warning', message: resultSpan }
              : undefined
          }
        >
          <button className="btn" onClick={this._test} disabled={testing}>
            {testing ? localized('Testing…') : localized('Test connection')}
          </button>
        </SettingsRow>
      </SettingsGroup>
    );
  }

  _backendStatusHint() {
    const { backendStatus, backendError } = this.state;
    if (!AIConfig.isKnowledgeBaseEnabled() || backendStatus === 'idle') return undefined;
    if (backendStatus === 'checking') return localized('Checking backend…');
    if (backendStatus === 'ready') {
      return <span className="ai-prefs-ok">{localized('Backend ready')}</span>;
    }
    return {
      type: 'warning' as const,
      message: (
        <span className="ai-prefs-error">
          {localized('Backend unavailable: ')}
          {backendError}
        </span>
      ),
    };
  }

  _renderKnowledgeBaseGroup() {
    const K = AIConfig.keys;
    const { embedSelectValue, indexProgress, reindexing } = this.state;
    const currentEmbedId = AIConfig.getEmbeddingInAppModel();
    const presetEmbed = IN_APP_MODELS.find((m) => m.id === currentEmbedId);
    const isCustomEmbed =
      embedSelectValue === '__custom__' ||
      (!presetEmbed && !IN_APP_MODELS.find((m) => m.id === embedSelectValue));
    const selectedPreset = IN_APP_MODELS.find((m) => m.id === embedSelectValue);
    const embedInfo =
      !isCustomEmbed && selectedPreset
        ? localized(
            '%@ dimensions · %@ download · %@ · cached locally after first use',
            String(selectedPreset.dims),
            selectedPreset.size,
            selectedPreset.desc
          )
        : undefined;

    return (
      <SettingsGroup heading={localized('Knowledge base (local)')}>
        <SettingsRow label={localized('Enable knowledge base (index all mail locally)')}>
          <Switch
            checked={AIConfig.isKnowledgeBaseEnabled()}
            onChange={() => this._set(K.kbEnabled, !AIConfig.isKnowledgeBaseEnabled())}
            label={localized('Enable knowledge base (index all mail locally)')}
          />
        </SettingsRow>
        <SettingsRow label={localized('Embeddings backend')} hint={this._backendStatusHint()}>
          <TextSelect
            aria-label={localized('Embeddings backend')}
            value={AIConfig.getEmbeddingBackend()}
            onChange={(e) => this._set(K.embedBackend, e.target.value)}
          >
            <option value="in-app">{localized('In-app (bundled, zero setup)')}</option>
            <option value="server">{localized('Local server (Ollama / LM Studio)')}</option>
          </TextSelect>
        </SettingsRow>
        {AIConfig.getEmbeddingBackend() === 'in-app' && (
          <>
            <SettingsRow label={localized('Embedding model')} hint={embedInfo}>
              <TextSelect
                aria-label={localized('Embedding model')}
                value={embedSelectValue}
                onChange={(e) => {
                  const v = e.target.value;
                  this.setState({ embedSelectValue: v });
                  if (v !== '__custom__') this._set(K.embedInAppModel, v);
                }}
              >
                {IN_APP_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="__custom__">{localized('Custom (Hugging Face)…')}</option>
              </TextSelect>
            </SettingsRow>
            {isCustomEmbed && (
              <SettingsRow label={localized('Hugging Face model ID')}>
                <input
                  className="text-field"
                  aria-label={localized('Hugging Face model ID')}
                  defaultValue={
                    embedSelectValue === '__custom__' ? currentEmbedId : embedSelectValue
                  }
                  placeholder="org/model-name"
                  onBlur={(e) => this._set(K.embedInAppModel, e.target.value)}
                />
              </SettingsRow>
            )}
          </>
        )}
        {AIConfig.getEmbeddingBackend() === 'server' && (
          <>
            <SettingsRow label={localized('Local server URL')}>
              <input
                className="text-field"
                aria-label={localized('Local server URL')}
                defaultValue={AIConfig.getEmbeddingServerUrl()}
                onBlur={(e) => this._set(K.embedServerUrl, e.target.value)}
              />
            </SettingsRow>
            <SettingsRow label={localized('Embedding model')}>
              <input
                className="text-field"
                aria-label={localized('Embedding model')}
                defaultValue={AIConfig.getEmbeddingModel()}
                onBlur={(e) => this._set(K.embedModel, e.target.value)}
              />
            </SettingsRow>
          </>
        )}
        {AIConfig.isKnowledgeBaseEnabled() && (
          <SettingsRow
            label={
              localized(
                'Indexed %@ / %@',
                String(indexProgress.done),
                String(indexProgress.total)
              ) + (indexProgress.running ? localized(' (running…)') : '')
            }
            hint={
              indexProgress.total > 0 ? (
                <progress
                  value={indexProgress.done}
                  max={indexProgress.total}
                  className="ai-prefs-progress"
                />
              ) : undefined
            }
          >
            <span className="settings-row-controls">
              <button className="btn" onClick={this._reindex} disabled={reindexing}>
                {localized('Re-index')}
              </button>
              <button className="btn" onClick={this._clearIndex}>
                {localized('Clear index')}
              </button>
            </span>
          </SettingsRow>
        )}
      </SettingsGroup>
    );
  }

  _renderReadOnlyParams(values: AutoTuneResult) {
    const pct = (n: number) => Math.round(n * 100);
    const overlapPct =
      values.chunkSize > 0 ? Math.round((values.chunkOverlap / values.chunkSize) * 100) : 0;
    const rows: Array<[string, React.ReactNode, string]> = [
      [
        localized('Chunk size (chars)'),
        values.chunkSize,
        localized('~%@ words per segment', String(Math.round(values.chunkSize / 5))),
      ],
      [
        localized('Chunk overlap (chars)'),
        values.chunkOverlap,
        localized('%@% of chunk size', String(overlapPct)),
      ],
      [
        localized('Top-K sources retrieved'),
        values.retrieveK,
        localized(
          '~%@ chars of KB per turn',
          (values.retrieveK * values.chunkSize).toLocaleString()
        ),
      ],
      [
        localized('Relevance threshold'),
        values.minScore,
        localized('Minimum similarity for a source to be used (0 disables)'),
      ],
      [
        localized('Context budget (chars)'),
        values.contextBudget.toLocaleString(),
        localized('About %@ tokens', Math.round(values.contextBudget / 4).toLocaleString()),
      ],
      [
        localized('History fraction'),
        values.historyFraction,
        localized(
          '%@% history / %@% thread + KB',
          String(pct(values.historyFraction)),
          String(pct(1 - values.historyFraction))
        ),
      ],
      [
        localized('Max agent steps'),
        values.maxAgentSteps,
        values.maxAgentSteps <= 5
          ? localized('Good for quick lookups')
          : localized('Good for multi-step research'),
      ],
      [
        localized('Web search results'),
        values.webSearchResults,
        localized('Snippets passed to the AI per search call'),
      ],
    ];
    return rows.map(([label, value, hint]) => (
      <SettingsRow key={label} label={label} hint={hint}>
        <span className="settings-row-value">{value}</span>
      </SettingsRow>
    ));
  }

  _renderEditableParams() {
    const K = AIConfig.keys;
    const { adv } = this.state;
    const setAdv = (field: keyof typeof adv, val: number) =>
      this.setState({ adv: { ...this.state.adv, [field]: val } });
    const pct = (n: number) => String(Math.round(n * 100));
    const overlapPct = String(
      adv.chunkSize > 0 ? Math.round((adv.chunkOverlap / adv.chunkSize) * 100) : 0
    );
    const kbChars = adv.retrieveK * adv.chunkSize;
    const histChars = Math.round(adv.contextBudget * adv.historyFraction);
    const ctxChars = adv.contextBudget - histChars;
    const tokens = Math.round(adv.contextBudget / 4).toLocaleString();
    const warn = (message: string) => ({ type: 'warning' as const, message });

    const rows: Array<{
      field: keyof typeof adv;
      configKey: string;
      label: string;
      min: number;
      max: number;
      step?: number;
      hint: React.ReactNode | { type: 'warning'; message: React.ReactNode };
    }> = [
      {
        field: 'chunkSize',
        configKey: K.chunkSize,
        label: localized('Chunk size (chars)'),
        min: 200,
        max: 4000,
        step: 50,
        hint:
          adv.chunkSize < 400
            ? warn(localized('Very small: may split a topic mid-sentence'))
            : adv.chunkSize > 2000
              ? warn(localized('Large chunks reduce retrieval precision'))
              : localized(
                  '~%@ words per segment. Smaller = more precise matches.',
                  String(Math.round(adv.chunkSize / 5))
                ),
      },
      {
        field: 'chunkOverlap',
        configKey: K.chunkOverlap,
        label: localized('Chunk overlap (chars)'),
        min: 0,
        max: 800,
        step: 25,
        hint:
          adv.chunkOverlap >= adv.chunkSize * 0.5
            ? warn(localized('%@% of chunk. Overlap above 50% bloats the index.', overlapPct))
            : adv.chunkOverlap < adv.chunkSize * 0.08
              ? warn(
                  localized('%@% of chunk. Low overlap may miss context at boundaries.', overlapPct)
                )
              : localized(
                  '%@% of chunk: text shared between adjacent segments to preserve context.',
                  overlapPct
                ),
      },
      {
        field: 'retrieveK',
        configKey: K.retrieveK,
        label: localized('Top-K sources retrieved'),
        min: 1,
        max: 30,
        hint:
          kbChars > adv.contextBudget * 0.7
            ? warn(
                localized(
                  '~%@ chars of KB may crowd out thread content. Raise context budget or lower K.',
                  kbChars.toLocaleString()
                )
              )
            : localized('~%@ chars of knowledge base injected per turn.', kbChars.toLocaleString()),
      },
      {
        field: 'minScore',
        configKey: K.minScore,
        label: localized('Relevance threshold'),
        min: 0,
        max: 1,
        step: 0.05,
        hint:
          adv.minScore === 0
            ? warn(localized('Disabled: every top-K source is injected, relevant or not'))
            : adv.minScore > 0.6
              ? warn(localized('Very strict: most sources will be filtered out'))
              : localized(
                  'Sources scoring below this similarity are dropped. Exact keyword matches always pass.'
                ),
      },
      {
        field: 'contextBudget',
        configKey: K.contextBudget,
        label: localized('Context budget (chars)'),
        min: 1000,
        max: 128000,
        step: 1000,
        hint:
          adv.contextBudget < 8000
            ? warn(localized('About %@ tokens. Threads will be heavily truncated.', tokens))
            : localized(
                'About %@ tokens · History %@ / Thread+KB %@ chars',
                tokens,
                histChars.toLocaleString(),
                ctxChars.toLocaleString()
              ),
      },
      {
        field: 'historyFraction',
        configKey: K.historyFraction,
        label: localized('History fraction'),
        min: 0.1,
        max: 0.9,
        step: 0.05,
        hint:
          adv.historyFraction > 0.6
            ? warn(
                localized(
                  '%@% for history. Little budget left for email context.',
                  pct(adv.historyFraction)
                )
              )
            : adv.historyFraction < 0.15
              ? warn(
                  localized(
                    '%@% for history. AI may lose track of earlier turns.',
                    pct(adv.historyFraction)
                  )
                )
              : localized(
                  '%@% for past turns · %@% for thread + KB sources',
                  pct(adv.historyFraction),
                  pct(1 - adv.historyFraction)
                ),
      },
      {
        field: 'maxAgentSteps',
        configKey: K.maxAgentSteps,
        label: localized('Max agent steps'),
        min: 1,
        max: 20,
        hint:
          adv.maxAgentSteps <= 2
            ? warn(localized('Very low: only simple single-tool lookups'))
            : adv.maxAgentSteps >= 15
              ? warn(localized('High: may be slow for simple questions'))
              : adv.maxAgentSteps <= 5
                ? localized('Good for quick lookups. Raise to 8+ for multi-step research.')
                : localized('Good for multi-hop research (search, then read, then summarise).'),
      },
      {
        field: 'webSearchResults',
        configKey: K.webSearchResults,
        label: localized('Web search results'),
        min: 1,
        max: 20,
        hint:
          adv.webSearchResults < 3
            ? warn(localized('Too few: AI may miss important results'))
            : adv.webSearchResults > 15
              ? warn(localized('Many results add noise. 5 to 10 is usually optimal.'))
              : localized('Number of snippets passed to the AI per web search call.'),
      },
    ];

    return (
      <>
        {rows.map(({ field, configKey, label, min, max, step, hint }) => {
          const id = `ai-param-${field}`;
          return (
            <SettingsRow key={field} label={<label htmlFor={id}>{label}</label>} hint={hint}>
              <input
                id={id}
                type="number"
                min={min}
                max={max}
                step={step}
                defaultValue={adv[field]}
                onChange={(e) => setAdv(field, Number(e.target.value))}
                onBlur={(e) => this._set(configKey, Number(e.target.value))}
              />
            </SettingsRow>
          );
        })}
        <SettingsRow
          label={localized('Default values')}
          hint={localized('Chunk size or overlap changes require re-indexing the knowledge base.')}
        >
          <button className="btn" onClick={this._resetAdvanced}>
            {localized('Reset to defaults')}
          </button>
        </SettingsRow>
      </>
    );
  }

  _renderAutoTuneRows() {
    const { preferSpeed, autoTuning, autoTuneStats, autoTuneValues } = this.state;
    let status: React.ReactNode;
    if (autoTuning) {
      status = (
        <SettingsRow
          label={localized('Auto-tune')}
          hint={localized('Computing from your indexed emails…')}
        />
      );
    } else if (autoTuneValues && autoTuneStats) {
      const note = autoTuneDescription(autoTuneStats, AIConfig.getModel(), preferSpeed);
      status = (
        <>
          {this._renderReadOnlyParams(autoTuneValues)}
          <SettingsRow
            label={localized('Auto-tune')}
            hint={
              autoTuneStats.messageCount === 0
                ? {
                    type: 'warning',
                    message: localized('No emails indexed yet. Index first for best results.'),
                  }
                : note
            }
          >
            <button className="btn" onClick={this._runAutoTune}>
              {localized('Recompute')}
            </button>
          </SettingsRow>
        </>
      );
    } else {
      status = (
        <SettingsRow label={localized('Auto-tune')}>
          <button className="btn" onClick={this._runAutoTune}>
            {localized('Compute now')}
          </button>
        </SettingsRow>
      );
    }
    return (
      <>
        <SettingsRow
          label={localized('Prioritize speed (smaller context, good for slower hardware)')}
        >
          <Switch
            checked={preferSpeed}
            onChange={() => this._setPreferSpeed(!this.state.preferSpeed)}
            label={localized('Prioritize speed (smaller context, good for slower hardware)')}
          />
        </SettingsRow>
        {status}
      </>
    );
  }

  _renderRagGroup() {
    const { advancedOpen, ragMode } = this.state;
    const modes: Array<['default' | 'auto-tune' | 'custom', string]> = [
      ['default', localized('Default')],
      ['auto-tune', localized('Auto-tune')],
      ['custom', localized('Custom')],
    ];
    const modeDescription =
      ragMode === 'default'
        ? localized('Uses proven defaults that work well for most email setups.')
        : ragMode === 'auto-tune'
          ? localized(
              'Parameters computed from your indexed emails and the selected model context window.'
            )
          : localized('Fine-tune every parameter manually.');

    return (
      <SettingsGroup heading={localized('RAG and agent parameters')}>
        <SettingsRow>
          <button
            className="btn"
            aria-expanded={advancedOpen}
            onClick={() => this.setState({ advancedOpen: !advancedOpen })}
          >
            {advancedOpen
              ? localized('Hide advanced settings')
              : localized('Show advanced settings')}
          </button>
        </SettingsRow>
        {advancedOpen && (
          <>
            <SettingsRow label={localized('Parameters')} hint={modeDescription}>
              <div className="ai-rag-mode-selector">
                {modes.map(([id, label]) => (
                  <button
                    key={id}
                    className={ragMode === id ? 'active' : ''}
                    aria-pressed={ragMode === id}
                    onClick={() => this._setRagMode(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </SettingsRow>
            <React.Fragment key={this.state.advancedResetKey}>
              {ragMode === 'default' && this._renderReadOnlyParams(RAG_DEFAULTS as AutoTuneResult)}
              {ragMode === 'auto-tune' && this._renderAutoTuneRows()}
              {ragMode === 'custom' && this._renderEditableParams()}
            </React.Fragment>
          </>
        )}
      </SettingsGroup>
    );
  }

  _renderWebSearchGroup() {
    const K = AIConfig.keys;
    const enabled = AIConfig.isWebSearchEnabled();
    const { webSearchProvider } = this.state;
    const preset = WEB_SEARCH_PROVIDERS.find((p) => p.id === webSearchProvider);
    return (
      <SettingsGroup heading={localized('Web search (agent skill)')}>
        <SettingsRow label={localized('Enable web search')}>
          <Switch
            checked={enabled}
            onChange={() => this._set(K.webSearchEnabled, !AIConfig.isWebSearchEnabled())}
            label={localized('Enable web search')}
          />
        </SettingsRow>
        {enabled && (
          <>
            <SettingsRow label={localized('Provider')}>
              <TextSelect
                aria-label={localized('Provider')}
                value={webSearchProvider}
                onChange={(e) => {
                  const id = e.target.value;
                  const next = WEB_SEARCH_PROVIDERS.find((p) => p.id === id);
                  this.setState({ webSearchProvider: id });
                  if (next && next.url) this._set(K.webSearchUrl, next.url);
                }}
              >
                {WEB_SEARCH_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {p.sublabel ? ` (${p.sublabel})` : ''}
                  </option>
                ))}
              </TextSelect>
            </SettingsRow>
            {(webSearchProvider === 'custom' || webSearchProvider === 'searxng') && (
              <SettingsRow label={localized('Provider URL')}>
                <input
                  key={webSearchProvider}
                  className="text-field"
                  aria-label={localized('Provider URL')}
                  defaultValue={AIConfig.getWebSearchUrl()}
                  onBlur={(e) => this._set(K.webSearchUrl, e.target.value)}
                />
              </SettingsRow>
            )}
            {preset?.id !== 'searxng' && preset?.id !== 'custom' && (
              <SettingsRow
                label={localized('API key')}
                hint={
                  preset?.keyUrl ? (
                    <>
                      {localized('Get one at')}{' '}
                      <a
                        href={preset.keyUrl}
                        onClick={(e) => {
                          e.preventDefault();
                          require('electron').shell.openExternal(preset.keyUrl as string);
                        }}
                      >
                        {preset.keyUrl.replace('https://', '')}
                      </a>
                    </>
                  ) : undefined
                }
              >
                <input
                  type="password"
                  aria-label={localized('API key')}
                  value={this.state.webSearchApiKey}
                  onChange={(e) =>
                    this._editKey(KEY_WEBSEARCH_API, 'webSearchApiKey', e.target.value)
                  }
                  onBlur={(e) => this._saveKey(KEY_WEBSEARCH_API, e.target.value)}
                />
              </SettingsRow>
            )}
          </>
        )}
      </SettingsGroup>
    );
  }

  _renderSkillsGroup() {
    const K = AIConfig.keys;
    const skills = [
      {
        key: K.skillSendEmail,
        enabled: AIConfig.isSkillSendEmailEnabled(),
        label: localized('Send email'),
        hint: localized(
          'Allow the AI to compose emails and open them in the Composer for review before sending.'
        ),
      },
      {
        key: K.skillTrashThread,
        enabled: AIConfig.isSkillTrashThreadEnabled(),
        label: localized('Move threads to Trash'),
        hint: localized(
          'Allow the AI to move threads to Trash. Threads remain recoverable from the Trash folder.'
        ),
      },
      {
        key: K.skillArchiveThread,
        enabled: AIConfig.isSkillArchiveThreadEnabled(),
        label: localized('Archive threads'),
        hint: localized('Allow the AI to archive threads.'),
      },
    ];
    return (
      <SettingsGroup
        heading={localized('Agent skills')}
        description={localized(
          'Archive and Trash actions require explicit confirmation before executing. All are enabled by default and can be turned off here.'
        )}
      >
        {skills.map(({ key, enabled, label, hint }) => (
          <SettingsRow key={key} label={label} hint={hint}>
            <Switch checked={enabled} onChange={() => this._set(key, !enabled)} label={label} />
          </SettingsRow>
        ))}
      </SettingsGroup>
    );
  }

  render() {
    const K = AIConfig.keys;
    return (
      <div className="container-ai-assistant">
        <SettingsPageHeading>{localized('AI Assistant')}</SettingsPageHeading>
        <SettingsGroup>
          <SettingsRow label={localized('Enable AI assistant')}>
            <Switch
              checked={AIConfig.isEnabled()}
              onChange={() => this._set(K.enabled, !AIConfig.isEnabled())}
              label={localized('Enable AI assistant')}
            />
          </SettingsRow>
        </SettingsGroup>
        {this._renderChatModelGroup()}
        {this._renderKnowledgeBaseGroup()}
        {this._renderRagGroup()}
        {this._renderWebSearchGroup()}
        {this._renderSkillsGroup()}
        <ComposerInstructionsSection />
      </div>
    );
  }
}
