// Resume durable release deliveries after a process restart, even on an idle site.
export async function register() {
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  ) {
    const { startReleaseMailWorker } = await import('@/utils/releaseMailQueue');
    startReleaseMailWorker();
  }
}
