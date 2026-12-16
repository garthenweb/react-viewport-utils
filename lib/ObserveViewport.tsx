import * as React from 'react';

import { ViewportContext } from './ViewportProvider';
import {
  createEmptyDimensionState,
  createEmptyScrollState,
} from './ViewportCollector';
import {
  Scroll,
  Dimensions,
  Viewport,
  ViewportChangeHandler,
  ViewportChangeOptions,
  PriorityType,
} from './types';
import {
  warnNoContextAvailable,
  requestAnimationFrame,
  cancelAnimationFrame,
} from './utils';

interface ChildProps {
  scroll: Scroll | null;
  dimensions: Dimensions | null;
}

interface State extends ChildProps {}

interface Props {
  children?: (props: ChildProps) => React.ReactNode;
  onUpdate?: (props: ChildProps, layoutSnapshot: unknown) => void;
  recalculateLayoutBeforeUpdate?: (props: ChildProps) => unknown;
  disableScrollUpdates: boolean;
  disableDimensionsUpdates: boolean;
  deferUpdateUntilIdle: boolean;
  priority: PriorityType;
}

interface Context {
  addViewportChangeListener: (
    handler: ViewportChangeHandler,
    options: ViewportChangeOptions,
  ) => void;
  removeViewportChangeListener: (handler: ViewportChangeHandler) => void;
  scheduleReinitializeChangeHandler: (handler: ViewportChangeHandler) => void;
  hasRootProviderAsParent: boolean;
  getCurrentViewport: () => Viewport;
  version: string;
}

interface ListenerRegistrationProps {
  context: Context;
  register: (context: Context) => void;
}

/**
 * Registers in componentDidMount instead of during render, so a render that
 * React throws away or restarts (concurrent rendering) never adds a listener.
 */
class ListenerRegistration extends React.Component<ListenerRegistrationProps> {
  componentDidMount() {
    this.props.register(this.props.context);
  }

  componentDidUpdate(prevProps: ListenerRegistrationProps) {
    if (prevProps.context !== this.props.context) {
      this.props.register(this.props.context);
    }
  }

  render() {
    return null;
  }
}

export default class ObserveViewport extends React.Component<Props, State> {
  private removeViewportChangeListener?: (
    handler: ViewportChangeHandler,
  ) => void;
  private scheduleReinitializeChangeHandler?: (
    handler: ViewportChangeHandler,
  ) => void;

  private tickId?: number;
  private nextViewport?: Viewport;

  static defaultProps: Props = {
    disableScrollUpdates: false,
    disableDimensionsUpdates: false,
    deferUpdateUntilIdle: false,
    priority: 'normal',
  };

  constructor(props: Props) {
    super(props);
    this.state = {
      scroll: createEmptyScrollState(),
      dimensions: createEmptyDimensionState(),
    };
  }

  componentDidUpdate(prevProps: Props) {
    const dimensionsBecameActive =
      !this.props.disableDimensionsUpdates &&
      prevProps.disableDimensionsUpdates;
    const scrollBecameActive =
      !this.props.disableScrollUpdates && prevProps.disableScrollUpdates;
    if (
      typeof this.scheduleReinitializeChangeHandler === 'function' &&
      (dimensionsBecameActive || scrollBecameActive)
    ) {
      this.scheduleReinitializeChangeHandler(this.handleViewportUpdate);
    }
  }

  componentWillUnmount() {
    if (this.removeViewportChangeListener) {
      this.removeViewportChangeListener(this.handleViewportUpdate);
    }
    this.removeViewportChangeListener = undefined;
    this.scheduleReinitializeChangeHandler = undefined;
    if (typeof this.tickId === 'number') {
      cancelAnimationFrame(this.tickId);
    }
  }

  handleViewportUpdate = (viewport: Viewport, layoutSnapshot: unknown) => {
    if (this.props.onUpdate) {
      this.props.onUpdate(viewport, layoutSnapshot);
    }

    if (this.props.children) {
      this.syncState(viewport);
    }
  };

  syncState(nextViewport: Viewport) {
    this.nextViewport = nextViewport;
    if (this.tickId === undefined) {
      this.tickId = requestAnimationFrame(() => {
        if (this.nextViewport) {
          this.setState(this.nextViewport);
        }
        this.tickId = undefined;
        this.nextViewport = undefined;
      });
    }
  }

  get optionNotifyScroll(): boolean {
    return !this.props.disableScrollUpdates;
  }

  get optionNotifyDimensions(): boolean {
    return !this.props.disableDimensionsUpdates;
  }

  registerViewportListeners = ({
    addViewportChangeListener,
    removeViewportChangeListener,
    scheduleReinitializeChangeHandler,
    hasRootProviderAsParent,
    getCurrentViewport,
  }: Context): React.ReactNode => {
    if (!hasRootProviderAsParent) {
      warnNoContextAvailable('ObserveViewport');
      return null;
    }

    const shouldRegister =
      this.removeViewportChangeListener !== removeViewportChangeListener;

    if (!shouldRegister) {
      return null;
    }

    if (this.removeViewportChangeListener) {
      this.removeViewportChangeListener(this.handleViewportUpdate);
    }

    this.removeViewportChangeListener = removeViewportChangeListener;
    this.scheduleReinitializeChangeHandler = scheduleReinitializeChangeHandler;
    addViewportChangeListener(this.handleViewportUpdate, {
      notifyScroll: () => !this.props.disableScrollUpdates,
      notifyDimensions: () => !this.props.disableDimensionsUpdates,
      notifyOnlyWhenIdle: () => this.props.deferUpdateUntilIdle,
      priority: () => this.props.priority,
      recalculateLayoutBeforeUpdate: (viewport: Viewport) => {
        if (this.props.recalculateLayoutBeforeUpdate) {
          return this.props.recalculateLayoutBeforeUpdate(viewport);
        }
        return null;
      },
    });

    if (this.props.children) {
      this.syncState(getCurrentViewport());
    }

    return null;
  };

  private renderListenerRegistration = (context: Context) => (
    <ListenerRegistration
      context={context}
      register={this.registerViewportListeners}
    />
  );

  render() {
    const { children } = this.props;
    return (
      <React.Fragment>
        <ViewportContext.Consumer>
          {this.renderListenerRegistration}
        </ViewportContext.Consumer>
        {children ? children(this.state) : null}
      </React.Fragment>
    );
  }
}
