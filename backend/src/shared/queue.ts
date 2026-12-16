import { Queue, DefaultJobOptions } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env';

let redisConnection: IORedis | null = null;

export function getRedisConnection(): IORedis {
  if (!redisConnection) {
    redisConnection = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
  }
  return redisConnection;
}

const DEFAULT_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 2000,
  },
  removeOnComplete: { count: 500 },
  removeOnFail: false, // Retain failed jobs for dead-letter inspection & escalation
};

export const QUEUE_NAMES = {
  INVESTIGATION: 'incident-investigation',
  REMEDIATION: 'remediation-execution',
  VERIFICATION: 'recovery-verification',
} as const;

let investigationQueue: Queue | null = null;
let remediationQueue: Queue | null = null;
let verificationQueue: Queue | null = null;

export function getInvestigationQueue(): Queue {
  if (!investigationQueue) {
    investigationQueue = new Queue(QUEUE_NAMES.INVESTIGATION, {
      connection: getRedisConnection(),
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
  }
  return investigationQueue;
}

export function getRemediationQueue(): Queue {
  if (!remediationQueue) {
    remediationQueue = new Queue(QUEUE_NAMES.REMEDIATION, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        ...DEFAULT_JOB_OPTIONS,
        attempts: 2, // Stricter retry cap for remediation to stop unsafe retries
      },
    });
  }
  return remediationQueue;
}

export function getVerificationQueue(): Queue {
  if (!verificationQueue) {
    verificationQueue = new Queue(QUEUE_NAMES.VERIFICATION, {
      connection: getRedisConnection(),
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
  }
  return verificationQueue;
}

export async function enqueueIdempotentJob(
  queue: Queue,
  jobName: string,
  data: Record<string, unknown>,
  idempotencyKey: string
) {
  return queue.add(jobName, data, {
    jobId: idempotencyKey,
  });
}
