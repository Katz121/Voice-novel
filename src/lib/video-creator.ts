import { execFile } from 'child_process';
import { writeFile, readFile, unlink, mkdir, readdir } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';

/**
 * สร้าง MP4 จากภาพ + เสียง MP3
 * วิธีเร็วสุด: ใช้ภาพแรกเป็น cover + เสียง MP3 → MP4 ในคำสั่งเดียว
 * 3 ชั่วโมงเสร็จใน ~5 วินาที
 */
export async function createVideoFromImagesAndAudio(
  images: Buffer[],
  mp3Buffer: Buffer,
): Promise<Buffer> {
  const jobId = randomUUID().substring(0, 8);
  const jobDir = join(process.cwd(), '.cache', 'video', jobId);
  await mkdir(jobDir, { recursive: true });

  const mp3Path = join(jobDir, 'audio.mp3');
  const outputPath = join(jobDir, 'output.mp4');

  try {
    await writeFile(mp3Path, mp3Buffer);

    // ใช้ภาพแรก (หรือวนซ้ำ) เป็น cover image
    const ext = detectImageFormat(images[0]);
    const imgPath = join(jobDir, `cover.${ext}`);
    await writeFile(imgPath, images[0]);

    // คำสั่งเดียว: ภาพนิ่ง + เสียง → MP4
    // -loop 1 + -shortest = ภาพซ้ำจนเสียงจบ
    // -framerate 1 = input 1fps (ไม่ต้อง duplicate frames)
    // -r 1 output 1fps (ไฟล์เล็ก YouTube upscale ให้)
    await runFfmpeg([
      '-loop', '1',
      '-framerate', '1',
      '-i', imgPath,
      '-i', mp3Path,
      '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-tune', 'stillimage',
      '-crf', '23',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-shortest',
      '-movflags', '+faststart',
      '-y',
      outputPath,
    ], 300000);

    return await readFile(outputPath);
  } finally {
    try {
      const files = await readdir(jobDir);
      for (const f of files) await unlink(join(jobDir, f)).catch(() => {});
      await (await import('fs/promises')).rmdir(jobDir).catch(() => {});
    } catch { /* ignore */ }
  }
}

function detectImageFormat(buf: Buffer): string {
  if (buf[0] === 0xFF && buf[1] === 0xD8) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'png';
  return 'png';
}

function runFfmpeg(args: string[], timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', args, { timeout, maxBuffer: 10 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (error) {
        const errLines = (stderr || '').split('\n').filter(l => /error/i.test(l));
        reject(new Error(`ffmpeg: ${errLines.join('; ') || error.message}`));
      } else {
        resolve();
      }
    });
  });
}
