import React, { CSSProperties } from 'react';
import { webFrame } from 'electron';

import { localized, Utils, ComponentRegistry, WorkspaceStore } from 'mailspring-exports';
import { InjectedComponentSet } from './components/injected-component-set';
import InjectedComponentErrorBoundary from './components/injected-component-error-boundary';
import { ResizableRegion } from './components/resizable-region';
import { Flexbox } from './components/flexbox';
import { SheetDeclaration } from './flux/stores/workspace-store';
import { SheetDepthContext } from './sheet-context';

const FLEX = 10000;

// The global toolbar (hamburger menu, search, compose/refresh/filter, AI toggle, and the
// custom minimize/maximize/close buttons on Linux/Windows) is mirrored to sit on top of the
// LAST content column, sized to match that column's own rendered width -- which can be far
// narrower than the toolbar's actual content needs (e.g. ThreadList's own minWidth is only
// 100px). When that column shrinks to its own declared minimum, the toolbar's fixed-width
// buttons render past the visible edge entirely. Measured live: the toolbar's real content
// (hamburger + search remnants + compose/refresh/filter + the 72px window-controls group)
// needs close to 800px before the window-controls stop landing off-screen -- rounded up
// here for a safety margin (locales, larger icon sets, etc).
export const GLOBAL_TOOLBAR_CHROME_MIN_WIDTH = 800;

// A fixed-width last column (the chat or contact panel, docked right of a flexible message
// list) carries only the global right-hand items: window controls, the AI toggle and the
// mode toggle. Measured at 190px; the rest of the toolbar sits over the columns to its left.
export const FIXED_LAST_COLUMN_TOOLBAR_MIN_WIDTH = 240;

// Ensures the LAST column (which mirrors sheet-toolbar.tsx's own `state.columns[length-1]`
// placement of the global toolbar) is never narrower than the toolbar chrome needs, so it's
// never possible to resize the window down to a state where those buttons get clipped.
export function applyToolbarChromeFloor<T extends { minWidth: number; maxWidth?: number }>(
  columns: T[]
): T[] {
  if (!columns.length) return columns;
  const last = columns.length - 1;
  return columns.map((col, idx) => {
    if (idx !== last) return col;
    const fixed = col.maxWidth !== undefined && col.maxWidth < FLEX;
    const floor = fixed ? FIXED_LAST_COLUMN_TOOLBAR_MIN_WIDTH : GLOBAL_TOOLBAR_CHROME_MIN_WIDTH;
    return { ...col, minWidth: Math.max(col.minWidth, floor) };
  });
}

// The window minimum is in screen pixels and must also fit everything around the sheets (the
// nav rail, the inset card's margin and border), while column minimums are CSS pixels.
export function windowMinimumWidth(
  columns: { minWidth: number }[],
  sheetEl: HTMLElement | null,
  zoom: number
): number {
  const frame = sheetEl?.offsetParent as HTMLElement | null;
  const chrome = frame ? window.innerWidth - frame.getBoundingClientRect().width : 0;
  const content = columns.reduce((sum, col) => sum + col.minWidth, 0);
  return Math.ceil((content + chrome) * zoom);
}

let appliedMinimumWidth = 0;

const COLUMN_META: Record<string, { role: string; label: () => string }> = {
  RootSidebar: { role: 'complementary', label: () => localized('Account sidebar') },
  ThreadList: { role: 'region', label: () => localized('Thread list') },
  MessageList: { role: 'region', label: () => localized('Messages') },
  MessageListSidebar: { role: 'complementary', label: () => localized('Contact panel') },
  AIChat: { role: 'complementary', label: () => localized('AI Assistant') },
  CalendarSidebar: { role: 'complementary', label: () => localized('Calendar sidebar') },
  CalendarContent: { role: 'region', label: () => localized('Calendar') },
  ActivityContent: { role: 'region', label: () => localized('Activity') },
  ContactsSidebar: { role: 'complementary', label: () => localized('Contacts sidebar') },
  ContactsList: { role: 'region', label: () => localized('Contact list') },
  ContactsDetail: { role: 'region', label: () => localized('Contact details') },
};

// The sections share one sidebar width, so switching between them leaves the toolbar in place.
const COLUMN_WIDTH_KEYS: Record<string, string> = {
  CalendarSidebar: 'RootSidebar',
  ContactsSidebar: 'RootSidebar',
  PreferencesSidebar: 'RootSidebar',
};
const columnWidthKey = (id: string) => COLUMN_WIDTH_KEYS[id] || id;

interface SheetLocation {
  id: string;
}

interface SheetProps {
  data: SheetDeclaration;
  depth: number;
  onColumnSizeChanged?: (sheet: Sheet) => void;
}

interface SheetColumn {
  maxWidth: number;
  minWidth: number;
  handle: any;
  location: SheetLocation;
  width: number;
  /** Registered for the `<location>:Container` role, it lays out the column's contents itself. */
  Container?: React.ComponentType<{ children: React.ReactNode }>;
}

interface SheetState {
  mode: string;
  columns: SheetColumn[];
}

export default class Sheet extends React.Component<SheetProps, SheetState> {
  static displayName = 'Sheet';

  static defaultProps = {
    onColumnSizeChanged: () => {},
  };

  private unlisteners = [];
  private _el = React.createRef<HTMLDivElement>();

  constructor(props) {
    super(props);
    this.state = this._buildState();
  }

  componentDidMount() {
    this.unlisteners = [
      ComponentRegistry.listen(() => this.setState(this._buildState())),
      WorkspaceStore.listen(() => this.setState(this._buildState())),
    ];
    // An interface zoom change resizes the page without relaying out the columns.
    window.addEventListener('resize', this._onWindowResize);
  }

  // Not Utils.isEqualReact: it ignores `id` keys, and SheetDeclarations differ from each
  // other almost entirely by ids, so switching between two sheets with the same columns
  // would be a no-op and the root sheet would keep rendering the previous sheet's columns.
  shouldComponentUpdate(nextProps: SheetProps, nextState: SheetState) {
    return (
      !Utils.isEqual(nextProps, this.props, { functionsAreEqual: true }) ||
      !Utils.isEqual(nextState, this.state)
    );
  }

  componentDidUpdate(prevProps: SheetProps) {
    if (prevProps.data !== this.props.data || prevProps.depth !== this.props.depth) {
      this.setState(this._buildState());
    }
    this.props.onColumnSizeChanged(this);
    this._applyMinimumWidth();
  }

  componentWillUnmount() {
    this.unlisteners.forEach((u) => u());
    this.unlisteners = [];
    window.removeEventListener('resize', this._onWindowResize);
  }

  _onWindowResize = () => {
    if (WorkspaceStore.topSheet() === this.props.data) this._applyMinimumWidth();
  };

  _applyMinimumWidth() {
    const width = windowMinimumWidth(
      this.state.columns,
      this._el.current,
      webFrame.getZoomFactor()
    );
    // Resizes fire continuously while the window is dragged; setMinimumSize is a main-process call.
    if (width !== appliedMinimumWidth) {
      appliedMinimumWidth = width;
      AppEnv.setMinimumWidth(width);
    }
  }

  _columnFlexboxElements() {
    return this.state.columns.map((column, idx) => {
      const { maxWidth, minWidth, handle, location, width, Container } = column;
      const meta = COLUMN_META[location.id];
      const ariaRole = meta ? meta.role : undefined;
      const ariaLabel = meta ? meta.label() : undefined;

      if (minWidth !== maxWidth && maxWidth < FLEX) {
        const contents = (
          <InjectedComponentSet
            direction="column"
            matching={{ location: location, mode: this.state.mode }}
          />
        );
        return (
          <ResizableRegion
            key={idx}
            name={`${this.props.data.id}:${idx}`}
            className={`column-${location.id}`}
            style={{ height: '100%' }}
            data-column={idx}
            role={ariaRole}
            aria-label={ariaLabel}
            onResize={(w) => this._onColumnResize(column, w)}
            initialWidth={width}
            minWidth={minWidth}
            maxWidth={maxWidth}
            handle={handle}
          >
            {Container ? (
              <InjectedComponentErrorBoundary>
                <Container>{contents}</Container>
              </InjectedComponentErrorBoundary>
            ) : (
              contents
            )}
          </ResizableRegion>
        );
      }

      const style: CSSProperties = {
        height: '100%',
        minWidth: minWidth,
        overflow: 'hidden',
      };
      if (maxWidth < FLEX) {
        style.width = maxWidth;
      } else {
        style.flex = 1;
      }
      return (
        <InjectedComponentSet
          direction="column"
          key={idx}
          name={`${this.props.data.id}:${idx}`}
          className={`column-${location.id}`}
          data-column={idx}
          style={style}
          role={ariaRole}
          aria-label={ariaLabel}
          matching={{ location: location, mode: this.state.mode }}
        />
      );
    });
  }

  _onColumnResize = (column: SheetColumn, width: number) => {
    AppEnv.storeColumnWidth({ id: columnWidthKey(column.location.id), width: width });
    this.props.onColumnSizeChanged(this);
  };

  _buildState(props: SheetProps = this.props) {
    const state = {
      mode: WorkspaceStore.layoutMode(),
      columns: [],
    };

    let widest = -1;
    let widestWidth = -1;

    const data = props.data;

    if (data && data.columns[state.mode]) {
      data.columns[state.mode].forEach((location, idx) => {
        if (WorkspaceStore.isLocationHidden(location)) {
          return;
        }
        const entries = ComponentRegistry.findComponentsMatching({
          location: location,
          mode: state.mode,
        });

        const maxWidth = entries.reduce((m, { containerStyles }) => {
          if (
            containerStyles &&
            containerStyles.maxWidth !== undefined &&
            containerStyles.maxWidth < m
          ) {
            return containerStyles.maxWidth;
          }
          return m;
        }, 10000);

        const minWidth = entries.reduce((m, { containerStyles }) => {
          if (
            containerStyles &&
            containerStyles.minWidth !== undefined &&
            containerStyles.minWidth > m
          ) {
            return containerStyles.minWidth;
          }
          return m;
        }, 0);

        const width = AppEnv.getColumnWidth(columnWidthKey(location.id));
        const [Container] = ComponentRegistry.findComponentsMatching({
          role: `${location.id}:Container`,
        });
        const col = { maxWidth, minWidth, location, width, Container };
        state.columns.push(col);

        if (maxWidth > widestWidth) {
          widestWidth = maxWidth;
          widest = idx;
        }
      });
    }

    if (state.columns.length > 0) {
      // Once we've accumulated all the React components for the columns,
      // ensure that at least one column has a huge max-width so that the columns
      // expand to fill the window. This may make items in the column unhappy, but
      // we pick the column with the highest max-width so the effect is minimal.
      state.columns[widest].maxWidth = FLEX;

      // Assign flexible edges based on whether items are to the left or right
      // of the flexible column (which has no edges)
      for (let i = 0; i < widest; i++) {
        state.columns[i].handle = ResizableRegion.Handle.Right;
      }
      for (let i = widest; i < state.columns.length; i++) {
        state.columns[i].handle = ResizableRegion.Handle.Left;
      }
    }
    state.columns = applyToolbarChromeFloor(state.columns);
    return state;
  }

  render() {
    const style: CSSProperties = {
      position: 'absolute',
      width: '100%',
      height: '100%',
      zIndex: 1,
    };

    // Note - setting the z-index of the sheet is important, even though it's
    // always 1. Assigning a z-index creates a "stacking context" in the browser,
    // so z-indexes inside the sheet are relative to each other, but something in
    // one sheet cannot be on top of something in another sheet.
    // http://philipwalton.com/articles/what-no-one-told-you-about-z-index/

    return (
      <SheetDepthContext.Provider value={this.props.depth}>
        <div
          ref={this._el}
          data-role="Sheet"
          style={style}
          className={`sheet mode-${this.state.mode}`}
          data-id={this.props.data.id}
        >
          <Flexbox direction="row" style={{ overflow: 'hidden' }}>
            {this._columnFlexboxElements()}
          </Flexbox>
        </div>
      </SheetDepthContext.Provider>
    );
  }
}
