/**
 * Test-only helper (imported by *.test.ts, never by the app): wall-clock limits for timing
 * tests. These tests guard against large regressions, not small ones, and the same suite runs
 * on a shared dev machine and on GitHub's runners before every deploy, where a busy CPU can
 * double a measurement. A flaky timing test must not block a deploy, so limits scale by
 * CAIRN_TIMING_SLACK when set, else by 4 on CI and 1.5 locally. The real numbers are logged by
 * the tests themselves.
 */
const env = typeof process !== 'undefined' ? process.env : {};
const explicit = Number(env.CAIRN_TIMING_SLACK);

export const TIMING_SLACK = Number.isFinite(explicit) && explicit > 0 ? explicit : env.CI ? 4 : 1.5;

/** A budget in milliseconds, scaled for the machine the tests run on. */
export function timingLimit(ms: number): number {
  return ms * TIMING_SLACK;
}
