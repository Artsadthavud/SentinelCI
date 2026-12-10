import { PassThrough } from 'node:stream';
import type Docker from 'dockerode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runJobContainer } from './runner.js';

/**
 * Minimal fake of the dockerode surface used by runJobContainer.
 * `waitNeverResolves` simulates the observed production hang: the container
 * is killed on timeout, but `container.wait()` never settles, so the worker
 * never finalizes the job (it stays `running` forever).
 */
function fakeDocker(options: { waitNeverResolves: boolean }) {
  const container = {
    attach: vi.fn(async () => new PassThrough()),
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    kill: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    wait: vi.fn(() =>
      options.waitNeverResolves
        ? new Promise<never>(() => undefined)
        : Promise.resolve({ StatusCode: 0 }),
    ),
  };
  const docker = {
    getImage: vi.fn(() => ({ inspect: vi.fn(async () => ({})) })),
    pull: vi.fn(),
    modem: {
      demuxStream: vi.fn(),
      followProgress: vi.fn(),
    },
    createContainer: vi.fn(async () => container),
  };
  return { docker: docker as unknown as Docker, container };
}

const baseOptions = {
  dockerProxyHost: 'unused',
  egressProxyUrl: 'http://egress:3128',
  scanId: '11111111-1111-1111-1111-111111111111',
  jobName: 'sonarqube-scan',
  image: 'sonarsource/sonar-scanner-cli:latest',
  workspaceDir: '/tmp/ws',
  script: ['sleep 999'],
  timeoutSec: 10,
};

describe('runJobContainer timeout handling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('finalizes as timed out even when container.wait() never resolves after the kill', async () => {
    const { docker, container } = fakeDocker({ waitNeverResolves: true });

    const pending = runJobContainer({ ...baseOptions, docker });
    // timeoutSec (10s) plus a generous grace period for the kill to take effect.
    await vi.advanceTimersByTimeAsync(10_000 + 120_000);

    await expect(pending).resolves.toMatchObject({ timedOut: true, exitCode: 124 });
    expect(container.stop).toHaveBeenCalled();
    expect(container.remove).toHaveBeenCalledWith({ force: true });
  });

  it('returns the real exit code when the container exits before the timeout', async () => {
    const { docker } = fakeDocker({ waitNeverResolves: false });

    const pending = runJobContainer({ ...baseOptions, docker });
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(pending).resolves.toMatchObject({ timedOut: false, exitCode: 0 });
  });
});
