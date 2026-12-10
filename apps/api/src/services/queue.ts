import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

export interface ScanJobPayload {
  scanId: string;
  action: 'run' | 'retry-dojo';
}

export const SCANS_QUEUE_NAME = 'scans';

export function scanLogsChannel(scanId: string): string {
  return `scan-logs:${scanId}`;
}

export function createQueueService(redisUrl: string) {
  const connection = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
  });

  const scansQueue = new Queue<ScanJobPayload>(SCANS_QUEUE_NAME, {
    connection,
  });

  async function enqueueScan(scanId: string): Promise<void> {
    await scansQueue.add(
      'run-scan',
      { scanId, action: 'run' },
      {
        jobId: `scan-${scanId}`,
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    );
  }

  async function enqueueRetryDojo(scanId: string): Promise<void> {
    await scansQueue.add(
      'retry-dojo',
      { scanId, action: 'retry-dojo' },
      {
        jobId: `retry-dojo-${scanId}-${Date.now()}`,
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    );
  }

  async function cancelScanJob(scanId: string): Promise<void> {
    const job = await scansQueue.getJob(`scan-${scanId}`);
    if (job) {
      const state = await job.getState();
      if (state === 'waiting' || state === 'delayed') {
        await job.remove();
      }
    }
    await connection.publish(
      scanLogsChannel(scanId),
      JSON.stringify({
        type: 'status',
        status: 'cancelled',
        timestamp: new Date().toISOString(),
      }),
    );
  }

  async function subscribeScanLogs(
    scanId: string,
    onMessage: (message: string) => void,
  ): Promise<() => Promise<void>> {
    const subscriber = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
    });
    const channel = scanLogsChannel(scanId);

    subscriber.on('message', (ch: string, msg: string) => {
      if (ch === channel) {
        onMessage(msg);
      }
    });

    await subscriber.subscribe(channel);

    return async () => {
      try {
        await subscriber.unsubscribe(channel);
      } finally {
        subscriber.disconnect();
      }
    };
  }

  async function close(): Promise<void> {
    await scansQueue.close();
    connection.disconnect();
  }

  return {
    scansQueue,
    enqueueScan,
    enqueueRetryDojo,
    cancelScanJob,
    subscribeScanLogs,
    close,
  };
}

export type QueueService = ReturnType<typeof createQueueService>;
