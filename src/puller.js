import { DurableObject } from 'cloudflare:workers';
import { cleanKey, createClient } from './henrik.js';
import { costOf, isOver, newJob, nextJob, progressOf, step } from './pull.js';
import { riotKey } from './riot-id.js';
import { createStore } from './store.js';

const MOST_WAITING = 40;
// The wait is given in whole seconds, and asking a moment too early costs another full minute.
const MARGIN = 1500;
const REMEMBER = 10 * 60 * 1000;
// Asking again this soon gives the same answer without using the rate limit.
const FRESH = 2 * 60 * 1000;

export const jobKey = (job) => `${riotKey(job)}|${job.mode}|${job.limit}`;

// The one place that talks to HenrikDev, so that every visitor shares its rate limit fairly.
export class Puller extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.jobs = new Map();
    this.budget = null;
    this.pausedUntil = 0;
    ctx.blockConcurrencyWhile(async () => {
      for (const [key, job] of await ctx.storage.list({ prefix: 'job:' })) this.jobs.set(key.slice(4), { ...newJob(job), ...job });
      await this.wake();
    });
  }

  async start(request) {
    const key = jobKey(request);
    const old = this.jobs.get(key);
    const fresh = old?.stage === 'done' && Date.now() - old.asked < FRESH;
    if (!old || (isOver(old) && !fresh)) {
      if ([...this.jobs.values()].filter((job) => !isOver(job)).length >= MOST_WAITING) return { full: true };
      const job = { ...newJob(request), asked: Date.now() };
      this.jobs.set(key, job);
      await this.ctx.storage.put(`job:${key}`, job);
    }
    await this.wake();
    return this.status(request);
  }

  // The alarm may be set for a later tidy-up, so with work waiting it always has to be brought forward.
  async wake() {
    if (nextJob(this.jobs)) await this.ctx.storage.setAlarm(Math.max(Date.now(), this.pausedUntil));
  }

  status(request) {
    const job = this.jobs.get(jobKey(request));
    if (!job) return null;
    return {
      stage: job.stage,
      running: !isOver(job),
      added: job.added,
      ...progressOf(job),
      left: job.queue.length,
      ahead: job.steps ? 0 : [...this.jobs.values()].filter((other) => !isOver(other) && !other.steps && other.asked < job.asked).length,
      wait: Math.max(0, Math.ceil((this.pausedUntil - Date.now()) / 1000)),
      error: job.error,
    };
  }

  async alarm() {
    for (const [key, job] of this.jobs) {
      if (isOver(job) && Date.now() - job.asked > REMEMBER) {
        this.jobs.delete(key);
        await this.ctx.storage.delete(`job:${key}`);
      }
    }
    const next = nextJob(this.jobs);
    if (!next) {
      if (this.jobs.size) await this.ctx.storage.setAlarm(Date.now() + REMEMBER);
      return;
    }
    const [key, job] = next;
    const { budget } = this;
    if (Date.now() >= this.pausedUntil && budget && Date.now() < budget.resetAt && budget.remaining < Math.min(costOf(job), budget.limit)) {
      this.pausedUntil = budget.resetAt;
    }
    if (Date.now() < this.pausedUntil) {
      await this.ctx.storage.setAlarm(this.pausedUntil);
      return;
    }

    const client = createClient({
      key: cleanKey(this.env.HENRIK_API_KEY),
      base: this.env.API_BASE || undefined,
      onBudget: ({ remaining, limit, wait }) => { this.budget = { remaining, limit, resetAt: Date.now() + wait * 1000 + MARGIN }; },
    });
    const pause = await step(job, { client, store: createStore(this.env.DB), now: Date.now });
    if (pause) {
      this.pausedUntil = Date.now() + pause.wait * 1000 + MARGIN;
      console.log('Paused', JSON.stringify({ stage: job.stage, wait: pause.wait, before: budget, after: this.budget, now: Date.now() }));
    }
    await this.ctx.storage.put(`job:${key}`, job);
    await this.ctx.storage.setAlarm(Math.max(Date.now(), this.pausedUntil));
  }
}
