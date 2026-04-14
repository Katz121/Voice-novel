import { execFile } from 'child_process';
import { writeFile, readFile, unlink, mkdir } from 'fs/promises';
import { join } from 'path';
// ใช้ .cache ใน project
import { randomUUID } from 'crypto';

/**
 * สร้าง MP4 ง่ายๆ จาก MP3 + ภาพดำ (สำหรับ merge clips)
 */
export async function createSimpleBlackVideo(mp3Buffer: Buffer): Promise<Buffer> {
  const tempDir = join(process.cwd(), '.cache', 'merge');
  await mkdir(tempDir, { recursive: true });

  const id = randomUUID();
  const mp3Path = join(tempDir, `${id}.mp3`);
  const outputPath = join(tempDir, `${id}.mp4`);

  try {
    await writeFile(mp3Path, mp3Buffer);

    await new Promise<void>((resolve, reject) => {
      execFile(
        'ffmpeg',
        [
          '-f', 'lavfi', '-i', 'color=c=black:s=1920x1080:r=1',
          '-i', mp3Path,
          '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '192k',
          '-shortest', '-movflags', '+faststart',
          '-y', outputPath,
        ],
        { timeout: 120000 },
        (error, _stdout, stderr) => {
          if (error) reject(new Error(`ffmpeg: ${stderr?.substring(0, 200) || error.message}`));
          else resolve();
        }
      );
    });

    return await readFile(outputPath);
  } finally {
    await unlink(mp3Path).catch(() => {});
    await unlink(outputPath).catch(() => {});
  }
}
