/**
 * Screens that show a job, and so need the live/recorded controls and the live coordinator stream. Every other page
 * (the product site, legal pages, settings) makes no job or provider calls (ekido-ai/ekido-internal#93).
 */
// "/jobs/" covers /jobs/new and a customer's job page, which shows the live training view of its own job.
export const JOB_PATHS = ["/dashboard", "/recovery", "/quality", "/settlement", "/verify", "/earnings", "/replay", "/jobs/"];

export const showsJob = (path: string) => JOB_PATHS.some((p) => path.startsWith(p));
