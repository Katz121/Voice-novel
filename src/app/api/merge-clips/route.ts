import { NextRequest } from 'next/server';
import { concatenateMp3 } from '@/lib/gemini-tts';
import { createVideoFromImagesAndAudio } from '@/lib/video-creator';
import { OUTPUT_DIR } from '@/lib/job-store';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';

export const maxDuration = 300;

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const clipFiles = formData.getAll('clips') as File[];
    const imageFiles = formData.getAll('images') as File[];
    const format = (formData.get('format') as string) || 'mp3';

    if (clipFiles.length === 0) {
      return Response.json({ error: 'กรุณาเพิ่มคลิปเสียง' }, { status: 400 });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (data: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          } catch { /* stream closed */ }
        };

        try {
          // ขั้น 1: อ่านไฟล์
          send({ step: 'reading', message: `กำลังอ่าน ${clipFiles.length} ไฟล์...`, percent: 5 });
          const mp3Buffers: Buffer[] = [];
          for (const file of clipFiles) {
            const buf = Buffer.from(await file.arrayBuffer());
            if (buf.length > 0) mp3Buffers.push(buf);
          }

          if (mp3Buffers.length === 0) {
            throw new Error('ไม่มีไฟล์เสียง');
          }

          // ขั้น 2: รวม MP3
          send({ step: 'concat', message: 'กำลังรวมไฟล์เสียง...', percent: 20 });
          const mergedMp3 = await concatenateMp3(mp3Buffers);
          send({ step: 'concat', message: 'รวมเสียงเสร็จ', percent: 40 });

          if (format !== 'mp4') {
            // MP3: เซฟ + ส่ง URL
            const fileId = randomUUID().substring(0, 12);
            await mkdir(OUTPUT_DIR, { recursive: true });
            await writeFile(join(OUTPUT_DIR, `${fileId}.mp3`), mergedMp3);

            send({
              step: 'done',
              message: 'เสร็จสิ้น!',
              percent: 100,
              downloadUrl: `/api/download-file?id=${fileId}&ext=mp3`,
              sizeMB: (mergedMp3.length / 1024 / 1024).toFixed(1),
              format: 'mp3',
            });
            return;
          }

          // MP4: ต้องมีภาพ
          if (imageFiles.length === 0) {
            throw new Error('ต้องมีภาพสำหรับ MP4');
          }

          // ขั้น 3: อ่านภาพ
          send({ step: 'images', message: 'กำลังเตรียมภาพ...', percent: 50 });
          const imageBuffers: Buffer[] = [];
          for (const img of imageFiles) {
            const buf = Buffer.from(await img.arrayBuffer());
            if (buf.length > 0) imageBuffers.push(buf);
          }

          // ขั้น 4: ตัดต่อ MP4
          send({ step: 'video', message: 'กำลังตัดต่อวิดีโอ...', percent: 60 });
          const mp4Buffer = await createVideoFromImagesAndAudio(imageBuffers, mergedMp3);

          // เซฟ + ส่ง URL
          send({ step: 'saving', message: 'กำลังบันทึกไฟล์...', percent: 95 });
          const fileId = randomUUID().substring(0, 12);
          await mkdir(OUTPUT_DIR, { recursive: true });
          await writeFile(join(OUTPUT_DIR, `${fileId}.mp4`), mp4Buffer);

          send({
            step: 'done',
            message: 'เสร็จสิ้น!',
            percent: 100,
            downloadUrl: `/api/download-file?id=${fileId}&ext=mp4`,
            sizeMB: (mp4Buffer.length / 1024 / 1024).toFixed(1),
            format: 'mp4',
          });
        } catch (err) {
          send({ step: 'error', message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาด' });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
    });
  } catch (error) {
    console.error('Merge error:', error);
    return Response.json({ error: error instanceof Error ? error.message : 'ไม่สำเร็จ: รวมไฟล์เสียง' }, { status: 500 });
  }
}
