/**
 * Server-side job store — เก็บ MP3 chunks + output ไว้ใน project folder
 * ไม่ใช่ temp dir → ไม่หายตอนรีสตาร์ท/ปิดเครื่อง
 */
import { writeFile, readFile, unlink, mkdir, readdir } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';

// เก็บใน project/.cache/ แทน temp dir
const CACHE_DIR = join(process.cwd(), '.cache');
const JOBS_DIR = join(CACHE_DIR, 'jobs');
const OUTPUT_DIR = join(CACHE_DIR, 'output');

export { OUTPUT_DIR };

export interface JobInfo {
  id: string;
  totalChunks: number;
  completedChunks: number;
  createdAt: number;
}

/** สร้าง job ใหม่ */
export async function createJob(totalChunks: number): Promise<string> {
  const jobId = randomUUID().substring(0, 8);
  const jobDir = join(JOBS_DIR, jobId);
  await mkdir(jobDir, { recursive: true });

  await writeFile(join(jobDir, 'meta.json'), JSON.stringify({
    totalChunks,
    createdAt: Date.now(),
  }));

  return jobId;
}

/** เซฟ chunk MP3 ที่สร้างเสร็จ */
export async function saveChunk(jobId: string, chunkIndex: number, mp3Buffer: Buffer) {
  const chunkPath = join(JOBS_DIR, jobId, `chunk_${String(chunkIndex).padStart(4, '0')}.mp3`);
  await writeFile(chunkPath, mp3Buffer);
}

/** ดูสถานะ job */
export async function getJobStatus(jobId: string): Promise<JobInfo | null> {
  const jobDir = join(JOBS_DIR, jobId);
  try {
    const meta = JSON.parse(await readFile(join(jobDir, 'meta.json'), 'utf-8'));
    const files = await readdir(jobDir);
    const chunks = files.filter(f => f.endsWith('.mp3'));
    return {
      id: jobId,
      totalChunks: meta.totalChunks,
      completedChunks: chunks.length,
      createdAt: meta.createdAt,
    };
  } catch {
    return null;
  }
}

/** ดึง chunk ที่เสร็จแล้วทั้งหมด ตามลำดับ */
export async function getCompletedChunks(jobId: string): Promise<Buffer[]> {
  const jobDir = join(JOBS_DIR, jobId);
  const files = await readdir(jobDir);
  const chunkFiles = files.filter(f => f.endsWith('.mp3')).sort();

  const buffers: Buffer[] = [];
  for (const f of chunkFiles) {
    buffers.push(await readFile(join(jobDir, f)));
  }
  return buffers;
}

/** ลบ job */
export async function deleteJob(jobId: string) {
  const jobDir = join(JOBS_DIR, jobId);
  try {
    const files = await readdir(jobDir);
    for (const f of files) {
      await unlink(join(jobDir, f)).catch(() => {});
    }
    await (await import('fs/promises')).rmdir(jobDir).catch(() => {});
  } catch {
    // ignore
  }
}

/** ลบ jobs + output ที่เก่ากว่า 24 ชั่วโมง (เรียกตอน server start) */
export async function cleanupOldCache() {
  const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  const now = Date.now();

  // Cleanup old jobs
  try {
    await mkdir(JOBS_DIR, { recursive: true });
    const dirs = await readdir(JOBS_DIR);
    for (const dir of dirs) {
      const info = await getJobStatus(dir);
      if (info && now - info.createdAt > TTL_MS) {
        console.log(`[Cleanup] Deleting old job ${dir}`);
        await deleteJob(dir);
      }
    }
  } catch { /* ignore */ }

  // Cleanup old output files
  try {
    await mkdir(OUTPUT_DIR, { recursive: true });
    const { stat } = await import('fs/promises');
    const files = await readdir(OUTPUT_DIR);
    for (const f of files) {
      const filePath = join(OUTPUT_DIR, f);
      const s = await stat(filePath);
      if (now - s.mtimeMs > TTL_MS) {
        console.log(`[Cleanup] Deleting old output ${f}`);
        await unlink(filePath).catch(() => {});
      }
    }
  } catch { /* ignore */ }

  // Cleanup tmp + video folders
  for (const subDir of ['tmp', 'video', 'merge']) {
    try {
      const dir = join(CACHE_DIR, subDir);
      const { stat: fsStat } = await import('fs/promises');
      const items = await readdir(dir);
      for (const item of items) {
        const itemPath = join(dir, item);
        const s = await fsStat(itemPath);
        if (now - s.mtimeMs > TTL_MS) {
          // ลบทั้ง folder
          try {
            const subFiles = await readdir(itemPath);
            for (const sf of subFiles) await unlink(join(itemPath, sf)).catch(() => {});
            await (await import('fs/promises')).rmdir(itemPath).catch(() => {});
          } catch {
            await unlink(itemPath).catch(() => {});
          }
        }
      }
    } catch { /* ignore */ }
  }
}

/** List all jobs (สำหรับหน้า resume) */
export async function listJobs(): Promise<JobInfo[]> {
  try {
    await mkdir(JOBS_DIR, { recursive: true });
    const dirs = await readdir(JOBS_DIR);
    const jobs: JobInfo[] = [];

    for (const dir of dirs) {
      const info = await getJobStatus(dir);
      if (info) jobs.push(info);
    }

    return jobs.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}
