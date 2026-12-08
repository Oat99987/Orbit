import cron from 'node-cron';
import { runIntegrityCheck } from '@orbit/shared';

const runningJobs = new Set();

async function finishJob(ctx, guildId, jobId, status, patch = {}) {
  await ctx.store.mutate(guildId, (data) => {
    const job = data.jobs.find((j) => j.id === jobId);
    if (job) {
      job.status = status;
      job.lastRun = Date.now();
      Object.assign(job, patch);
    }
    // Keep the job list bounded; done jobs are pruned after a week.
    const cutoff = Date.now() - 7 * 86400000;
    data.jobs = data.jobs
      .filter((j) => j.status !== 'done' || (j.lastRun || 0) > cutoff)
      .slice(-500);
  });
}

async function retryOrFail(ctx, guildId, jobId, err) {
  await ctx.store.mutate(guildId, (data) => {
    const job = data.jobs.find((j) => j.id === jobId);
    if (!job) return;
    job.attempts = (job.attempts || 0) + 1;
    job.lastError = String(err?.message || err).slice(0, 500);
    if (job.attempts >= 3) {
      job.status = 'failed';
      job.lastRun = Date.now();
    } else {
      job.status = 'pending';
      job.runAt = Date.now() + 5 * 60 * 1000;
    }
  });
}

/**
 * Execute every due one-off job (reminders, giveaway/poll ends, dashboard
 * actions) for the guilds this shard owns.
 */
async function processDueJobs(ctx) {
  const now = Date.now();
  for (const guild of ctx.client.guilds.cache.values()) {
    let data;
    try {
      data = ctx.store.ensure(guild.id);
    } catch {
      continue;
    }
    const due = data.jobs.filter((j) => j.status === 'pending' && !j.cron && (j.runAt || 0) <= now);
    for (const job of due) {
      if (runningJobs.has(job.id)) continue;
      runningJobs.add(job.id);
      try {
        const entry = ctx.jobHandlers.get(job.type);
        if (!entry) throw new Error(`No handler registered for job type "${job.type}"`);
        if (entry.feature && !ctx.store.isEnabled(guild.id, entry.feature)) {
          await finishJob(ctx, guild.id, job.id, 'skipped');
          continue;
        }
        await ctx.store.mutate(guild.id, (d) => {
          const live = d.jobs.find((j) => j.id === job.id);
          if (live) live.status = 'running';
        });
        await entry.fn(ctx, job, guild);
        await finishJob(ctx, guild.id, job.id, 'done');
        ctx.logger.debug(`Job ${job.type}/${job.id} completed for ${guild.id}`);
      } catch (err) {
        ctx.logger.error(`Job ${job.type}/${job.id} failed for guild ${guild.id}`, err);
        await retryOrFail(ctx, guild.id, job.id, err);
      } finally {
        runningJobs.delete(job.id);
      }
    }
  }
}

async function runModuleCron(ctx, entry) {
  for (const guild of ctx.client.guilds.cache.values()) {
    if (entry.feature && !ctx.store.isEnabled(guild.id, entry.feature)) continue;
    try {
      await entry.handler(ctx, guild);
    } catch (err) {
      ctx.logger.error(`Cron "${entry.name}" failed for guild ${guild.id}`, err);
    }
  }
}

export function startScheduler(ctx) {
  if (ctx.schedulerStarted) return;
  ctx.schedulerStarted = true;
  ctx.runningJobs = runningJobs;

  const tickSeconds = Math.max(5, Math.min(300, ctx.config.tickSeconds || 20));
  cron.schedule(`*/${tickSeconds} * * * * *`, () => {
    processDueJobs(ctx).catch((err) => ctx.logger.error('Job tick failed', err));
  });
  processDueJobs(ctx).catch((err) => ctx.logger.error('Initial job tick failed', err));

  const isPrimaryShard = !ctx.client.shard || ctx.client.shard.ids.includes(0);
  if (isPrimaryShard) {
    const check = () => {
      runIntegrityCheck(ctx.store)
        .then((report) => {
          if (report.issues.length) {
            ctx.logger.warn(`Integrity check found ${report.issues.length} issue(s)`, report.issues.slice(0, 10));
          } else {
            ctx.logger.info(`Integrity check OK (${report.guilds} guilds)`);
          }
        })
        .catch((err) => ctx.logger.error('Integrity check failed', err));
    };
    setTimeout(check, 30_000).unref?.();
    cron.schedule('*/30 * * * *', check);
  }

  for (const entry of ctx.crons) {
    cron.schedule(entry.schedule, () => {
      runModuleCron(ctx, entry).catch((err) => ctx.logger.error(`Cron "${entry.name}" failed`, err));
    });
  }

  ctx.logger.info(`Scheduler started (${ctx.crons.length} module cron jobs, tick ${tickSeconds}s)`);
}
