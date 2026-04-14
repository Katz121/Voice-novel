export async function register() {
  // เรียกตอน server start
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { cleanupOldCache } = await import('@/lib/job-store');
    console.log('[Startup] Cleaning up old cache files...');
    await cleanupOldCache();
    console.log('[Startup] Cache cleanup done');
  }
}
