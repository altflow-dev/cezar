import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_RUN_WALL_CLOCK_MS, runTimeoutMessage, startRunTimeout } from './run-timeout.ts';

describe('startRunTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires "idle" after limitMs of silence', () => {
    const onTimeout = vi.fn();
    const timeout = startRunTimeout(100, onTimeout);
    vi.advanceTimersByTime(99);
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledWith('idle');
    expect(timeout.fired).toBe('idle');
  });

  it('touch() re-arms the window, so a run that keeps talking is not killed', () => {
    const onTimeout = vi.fn();
    const timeout = startRunTimeout(100, onTimeout);
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(90);
      timeout.touch();
    }
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('still fires "wall-clock" at the absolute ceiling for a run that never goes quiet', () => {
    const onTimeout = vi.fn();
    const window = 30 * 60_000;
    const timeout = startRunTimeout(window, onTimeout);
    for (let t = window / 2; t < MAX_RUN_WALL_CLOCK_MS; t += window / 2) {
      vi.advanceTimersByTime(window / 2);
      timeout.touch();
    }
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(window / 2);
    expect(onTimeout).toHaveBeenCalledWith('wall-clock');
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('never fires the ceiling before an inactivity window longer than it', () => {
    const onTimeout = vi.fn();
    startRunTimeout(MAX_RUN_WALL_CLOCK_MS * 2, onTimeout);
    vi.advanceTimersByTime(MAX_RUN_WALL_CLOCK_MS * 2 - 1);
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('limitMs <= 0 disables both limits (interactive sessions)', () => {
    const onTimeout = vi.fn();
    const timeout = startRunTimeout(0, onTimeout);
    timeout.touch();
    vi.advanceTimersByTime(MAX_RUN_WALL_CLOCK_MS * 2);
    expect(onTimeout).not.toHaveBeenCalled();
    expect(timeout.fired).toBeNull();
  });

  it('clear() disarms it and later touches do not re-arm', () => {
    const onTimeout = vi.fn();
    const timeout = startRunTimeout(100, onTimeout);
    timeout.clear();
    timeout.touch();
    vi.advanceTimersByTime(MAX_RUN_WALL_CLOCK_MS);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});

describe('runTimeoutMessage', () => {
  it('names which limit fired', () => {
    expect(runTimeoutMessage('codex app-server', 'idle', 30 * 60_000)).toBe(
      'codex app-server produced no output for 30m and was killed',
    );
    expect(runTimeoutMessage('pi CLI', 'wall-clock', 30 * 60_000)).toBe('pi CLI hit the 240m run limit and was killed');
  });
});
