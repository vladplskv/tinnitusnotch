import type { TherapyFilterId, TherapySession } from '../model/types';
import type {
  SpectrumFrameMetadata,
  TherapyPlayback,
  TherapyPlaybackError,
  TherapyPlaybackSnapshot as Snapshot,
} from './contracts';
import type {
  PlaybackSourceConfiguration as Configuration,
  PlaybackSourceFactory as Factory,
  RunningPlaybackSource,
  SourceDescription,
} from './sources/contracts';

const ignore = () => undefined;

export const SPECTRUM_METADATA: SpectrumFrameMetadata = Object.freeze({
  sampleRate: 0,
  fftSize: 8_192,
  minDecibels: -100,
  maxDecibels: 0,
  smoothing: 0.8,
});

export interface TherapyPlaybackDependencies {
  readonly createContext: (options?: AudioContextOptions) => AudioContext;
  readonly loadMatchingStimulusFactory: () => Promise<Factory>;
  readonly loadTherapyFilterFactory: (
    filterId: TherapyFilterId,
  ) => Promise<Factory>;
  readonly transitionSeconds?: number;
}

interface Graph {
  readonly context: AudioContext;
  readonly masterGain: GainNode;
  readonly analyser: AnalyserNode;
}

interface ActiveSource {
  readonly running: RunningPlaybackSource;
  readonly outputGain: GainNode;
  readonly factory: Factory;
  configuration: Configuration;
}

function filterOf(configuration: Configuration) {
  return configuration.kind === 'therapy-filter'
    ? configuration.filterId
    : null;
}

function setMasterGain(graph: Graph, value: number) {
  graph.masterGain.gain.setTargetAtTime(value, graph.context.currentTime, 0.01);
}

function therapy(session: TherapySession): Configuration {
  return {
    kind: 'therapy-filter',
    filterId: session.selectedFilterId,
    session,
  };
}

const defaultDependencies: TherapyPlaybackDependencies = {
  createContext(options) {
    try {
      return new AudioContext(options);
    } catch (error) {
      if ((error as { name?: string }).name !== 'NotSupportedError')
        throw error;
      return new AudioContext();
    }
  },
  async loadMatchingStimulusFactory() {
    return (
      await import('./sources/matching-stimulus/matching-stimulus-source')
    ).matchingStimulusSourceFactory;
  },
  async loadTherapyFilterFactory(filterId) {
    switch (filterId) {
      case 'white-noise':
        return (await import('./sources/white-noise/white-noise-source'))
          .whiteNoiseSourceFactory;
      case 'cr-neuromodulation':
        return (
          await import('./sources/cr-neuromodulation/cr-neuromodulation-source')
        ).crNeuromodulationSourceFactory;
      default:
        return (
          await import('./sources/decorrelating-am/decorrelating-am-source')
        ).decorrelatingAMSourceFactory;
    }
  },
};

function describeSource(config: Configuration): SourceDescription {
  const { kind } = config;
  if (kind === 'therapy-filter') return { kind, filterId: config.filterId };
  if (kind === 'matching-stimulus') return { kind };
  return { kind, hearingCorrection: config.hearingCorrection };
}

function isUserGestureError(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotAllowedError' || name === 'InvalidStateError';
}

export function createTherapyPlayback(
  dependencyOverrides?: Partial<TherapyPlaybackDependencies>,
): TherapyPlayback {
  const dependencies = { ...defaultDependencies, ...dependencyOverrides };
  const fade = dependencies.transitionSeconds ?? 0.03;
  const waitForFade = () =>
    fade <= 0
      ? Promise.resolve()
      : new Promise<void>(resolve => setTimeout(resolve, fade * 1_000));
  const listeners = new Set<(snapshot: Snapshot) => void>();
  const factories = new Map<TherapyFilterId | null, Factory>();
  const unavailableFilters = new Set<TherapyFilterId>();
  let graph: Graph | null = null;
  let active: ActiveSource | null = null;
  let snapshot: Snapshot = {
    status: 'stopped',
    source: { kind: 'none' },
    error: null,
    spectrum: SPECTRUM_METADATA,
  };
  let operationToken = 0;
  let pendingAbort: AbortController | null = null;
  let commandQueue = Promise.resolve();
  let disposed = false;
  let intentionalContextTransition = false;
  let pendingLiveSession: TherapySession | null = null;
  let liveUpdateScheduled = false;

  function publish(
    status: Snapshot['status'],
    error = snapshot.error,
    source = snapshot.source,
  ) {
    snapshot = { ...snapshot, status, source, error };
    for (const listener of listeners) listener(snapshot);
  }

  function clearSource(error: TherapyPlaybackError | null = null) {
    publish(error ? 'error' : 'stopped', error, { kind: 'none' });
  }

  function failure(
    cause: unknown,
    filterId: TherapyFilterId | null,
    code: TherapyPlaybackError['code'] = isUserGestureError(cause)
      ? 'user-gesture-required'
      : filterId
        ? 'filter-unavailable'
        : 'source-failed',
  ): TherapyPlaybackError {
    return { code, filterId, recoverable: true, cause };
  }

  function enqueue(command: () => void | Promise<void>) {
    commandQueue = commandQueue.then(command).catch(error => {
      if (!disposed) clearSource(failure(error, null, 'source-failed'));
    });
  }

  async function handleContextStateChange(): Promise<void> {
    if (!graph || intentionalContextTransition || disposed) return;

    const state: string = graph.context.state;
    const suspended = state === 'suspended' || state === 'interrupted';
    if (suspended && snapshot.status === 'playing') {
      publish('paused');
    } else if (suspended && snapshot.status === 'previewing') {
      await stopActive(false);
    } else if (state === 'closed' && active) {
      const closedActive = active;
      active = null;
      await closedActive.running.dispose().catch(ignore);
      closedActive.outputGain.disconnect();
      const error = new Error('AudioContext closed during playback');
      const filterId = filterOf(closedActive.configuration);
      clearSource(failure(error, filterId, 'audio-context-failed'));
    }
  }

  function ensureGraph(): Graph {
    if (graph && graph.context.state !== 'closed') return graph;

    const context = dependencies.createContext({ sampleRate: 44_100 });
    const masterGain = context.createGain();
    const analyser = context.createAnalyser();
    analyser.fftSize = SPECTRUM_METADATA.fftSize;
    analyser.minDecibels = SPECTRUM_METADATA.minDecibels;
    analyser.maxDecibels = SPECTRUM_METADATA.maxDecibels;
    analyser.smoothingTimeConstant = SPECTRUM_METADATA.smoothing;
    masterGain.connect(analyser);
    analyser.connect(context.destination);
    context.onstatechange = () => enqueue(handleContextStateChange);
    graph = { context, masterGain, analyser };
    snapshot = {
      ...snapshot,
      spectrum: { ...SPECTRUM_METADATA, sampleRate: context.sampleRate },
    };
    return graph;
  }

  // resume() must run in the event handler, even if an earlier command is waiting.
  function captureGestureResume() {
    let captured: Graph | undefined;
    let promise: Promise<void>;
    try {
      captured = ensureGraph();
      promise = captured.context.resume();
    } catch (error) {
      promise = Promise.reject(error);
    }
    void promise.catch(ignore);
    return { graph: captured, promise };
  }

  function suspend(context: AudioContext) {
    intentionalContextTransition = true;
    return context.suspend();
  }

  async function loadFactory(filterId: TherapyFilterId | null) {
    const cached = factories.get(filterId);
    if (cached) return cached;
    const factory = filterId
      ? await dependencies.loadTherapyFilterFactory(filterId)
      : await dependencies.loadMatchingStimulusFactory();
    factories.set(filterId, factory);
    return factory;
  }

  function fadeOut(gain: AudioParam, now: number) {
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + fade);
  }

  async function stopActive(suspendContext: boolean): Promise<void> {
    const current = active;
    if (current) {
      publish('stopping', null);
      fadeOut(current.outputGain.gain, graph?.context.currentTime ?? 0);
      await waitForFade();
      active = null;
      await current.running.dispose().catch(ignore);
      current.outputGain.disconnect();
    } else {
      clearSource();
    }
    if (suspendContext && graph?.context.state === 'running') {
      await suspend(graph.context).catch(ignore);
      intentionalContextTransition = false;
    }
    if (current) clearSource();
  }

  async function activate(
    configuration: Configuration,
    gesture?: {
      token: number;
      masterGain: number;
      captured: ReturnType<typeof captureGestureResume>;
    },
  ) {
    const previous = gesture ? null : active;
    const shared = gesture ? gesture.captured.graph : graph;
    const filterId = filterOf(configuration);
    const superseded = () =>
      gesture && (disposed || gesture.token !== operationToken);
    if (gesture) {
      if (superseded()) return;
      if (filterId && unavailableFilters.has(filterId)) {
        const error = new Error('Therapy Filter is unavailable until Retry');
        return clearSource(failure(error, filterId));
      }
      publish('starting', null, describeSource(configuration));
      if (active) await stopActive(false);
      if (superseded()) return;
      try {
        await gesture.captured.promise;
      } catch (error) {
        const code = isUserGestureError(error)
          ? 'user-gesture-required'
          : 'audio-context-failed';
        return clearSource(failure(error, filterId, code));
      }
    }
    if (!shared) return;
    const { context } = shared;
    const controller = new AbortController();
    pendingAbort = controller;
    const { signal } = controller;
    const output = context.createGain();
    output.gain.value = 0;
    output.connect(shared.masterGain);
    const stale = () => signal.aborted || superseded();
    let running: RunningPlaybackSource | null = null;
    try {
      const factory = previous?.factory ?? (await loadFactory(filterId));
      if (!previous) signal.throwIfAborted();
      running = await factory.create({
        context,
        output,
        configuration,
        signal,
      });
      if (stale()) {
        await running.dispose();
        output.disconnect();
        return;
      }

      if (gesture) setMasterGain(shared, gesture.masterGain);
      const now =
        previous && graph ? graph.context.currentTime : context.currentTime;
      output.gain.setValueAtTime(0, now);
      output.gain.linearRampToValueAtTime(
        1,
        (previous ? now : context.currentTime) + fade,
      );
      if (previous) fadeOut(previous.outputGain.gain, now);
      active = { running, factory, outputGain: output, configuration };

      if (previous) {
        await waitForFade();
        await previous.running.dispose();
        previous.outputGain.disconnect();
      } else {
        publish(
          configuration.kind === 'therapy-filter' ? 'playing' : 'previewing',
          null,
          describeSource(configuration),
        );
      }
    } catch (error) {
      if (!previous && running) await running.dispose().catch(ignore);
      output.disconnect();
      if (previous) await stopActive(false);
      else if (stale()) return;
      if (filterId) unavailableFilters.add(filterId);
      if (!previous && context.state === 'running') {
        await suspend(context).catch(ignore);
        intentionalContextTransition = false;
      }
      clearSource(failure(error, filterId));
    } finally {
      if (pendingAbort === controller) pendingAbort = null;
    }
  }

  async function applyLiveSession(session: TherapySession): Promise<void> {
    if (!active || !graph) return;

    setMasterGain(graph, session.masterGain);
    const previous = active.configuration;
    if (previous.kind === 'hearing-correction-preview') return;
    if (previous.kind === 'therapy-filter') {
      const id = 'decorrelating-am';
      const correction = (source: TherapySession) =>
        source.filterSettings[id].hearingCorrection;
      if (
        previous.filterId !== session.selectedFilterId ||
        (previous.session.selectedFilterId === id &&
          correction(previous.session) !== correction(session))
      ) {
        await stopActive(true);
        return;
      }
    }
    const next: Configuration =
      previous.kind === 'matching-stimulus'
        ? { kind: 'matching-stimulus', match: session.tinnitusMatch }
        : therapy(session);
    const result = active.running.applyLiveConfiguration(next);
    if (result.kind === 'replace') {
      await activate(next);
    } else active.configuration = next;
  }

  function scheduleLiveSession(session: TherapySession): void {
    pendingLiveSession = session;
    if (liveUpdateScheduled) return;
    liveUpdateScheduled = true;
    enqueue(async () => {
      try {
        while (pendingLiveSession) {
          const latest = pendingLiveSession;
          pendingLiveSession = null;
          await applyLiveSession(latest);
        }
      } finally {
        liveUpdateScheduled = false;
        if (pendingLiveSession) scheduleLiveSession(pendingLiveSession);
      }
    });
  }

  function supersede(reason = 'Superseded') {
    operationToken++;
    pendingAbort?.abort(new DOMException(reason, 'AbortError'));
    return operationToken;
  }

  function start(configuration: Configuration, masterGain: number) {
    const token = supersede();
    const captured = captureGestureResume();
    enqueue(() => activate(configuration, { token, masterGain, captured }));
  }

  async function changePause(resume?: ReturnType<typeof captureGestureResume>) {
    if (
      !graph ||
      !active ||
      snapshot.status !== (resume ? 'paused' : 'playing')
    )
      return;
    try {
      if (resume) {
        await resume.promise;
        publish('playing', null);
      } else {
        await suspend(graph.context);
        intentionalContextTransition = false;
        publish('paused');
      }
    } catch (error) {
      if (!resume) intentionalContextTransition = false;
      const code = resume ? undefined : 'audio-context-failed';
      publish(
        resume ? 'paused' : 'error',
        failure(error, filterOf(active.configuration), code),
      );
    }
  }

  return {
    dispatch(intent) {
      if (disposed) return;
      switch (intent.type) {
        case 'start-therapy':
          return start(therapy(intent.session), intent.session.masterGain);
        case 'preview-matching-stimulus':
          return start(
            { kind: 'matching-stimulus', match: intent.match },
            intent.masterGain,
          );
        case 'preview-hearing-correction':
          return start(
            {
              kind: 'hearing-correction-preview',
              hearingCorrection: intent.hearingCorrection,
            },
            intent.masterGain,
          );
        case 'apply-live-session':
          return scheduleLiveSession(intent.session);
        case 'pause':
          return enqueue(() => changePause());
        case 'continue': {
          if (!graph || !active || snapshot.status !== 'paused') return;
          const resume = captureGestureResume();
          return enqueue(() => changePause(resume));
        }
        case 'stop': {
          const token = supersede();
          return enqueue(() =>
            token === operationToken ? stopActive(true) : Promise.resolve(),
          );
        }
        case 'retry':
          if (intent.filterId) unavailableFilters.delete(intent.filterId);
          return publish(active ? snapshot.status : 'stopped', null);
      }
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readSpectrum(target) {
      if (
        graph &&
        (snapshot.status === 'playing' || snapshot.status === 'previewing')
      ) {
        graph.analyser.getFloatFrequencyData(
          target as Float32Array<ArrayBuffer>,
        );
      } else {
        target.fill(snapshot.spectrum.minDecibels);
      }
      return snapshot.spectrum;
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      pendingLiveSession = null;
      supersede('Disposed');
      await commandQueue;
      if (active) {
        const current = active;
        active = null;
        await current.running.dispose().catch(ignore);
        current.outputGain.disconnect();
      }
      if (graph && graph.context.state !== 'closed') {
        graph.context.onstatechange = null;
        await graph.context.close().catch(ignore);
      }
      graph = null;
      listeners.clear();
      clearSource();
    },
  };
}
