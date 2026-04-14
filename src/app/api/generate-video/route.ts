import { NextRequest } from 'next/server';
import { generateNovelImages } from '@/lib/gemini-image';
import { createVideoFromImagesAndAudio } from '@/lib/video-creator';
import { OUTPUT_DIR } from '@/lib/job-store';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';

export const maxDuration = 600;

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const audioFile = formData.get('audio') as File | null;
    const text = formData.get('text') as string;

    if (!audioFile) {
      return Response.json({ error: 'ไม่มีไฟล์เสียง' }, { status: 400 });
    }
    if (!text) {
      return Response.json({ error: 'กรุณาใส่ข้อความ' }, { status: 400 });
    }

    const imageCount = parseInt(formData.get('imageCount') as string) || 3;
    const mp3Buffer = Buffer.from(await audioFile.arrayBuffer());

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (data: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          } catch { /* stream closed */ }
        };

        try {
          send({ step: 'image', message: 'กำลังให้ AI สร้างภาพประกอบ...', percent: 5 });
          const images = await generateNovelImages(text, imageCount, (current, total) => {
            const percent = 5 + Math.round((current / total) * 45);
            send({ step: 'image', message: `กำลังสร้างภาพ... (${current}/${total})`, percent });
          });

          send({ step: 'video', message: 'กำลังตัดต่อวิดีโอ...', percent: 55 });
          const mp4Buffer = await createVideoFromImagesAndAudio(images, mp3Buffer);

          // เซฟไฟล์บน disk (ไม่ส่ง base64 — ป้องกัน Out of Memory)
          const fileId = randomUUID().substring(0, 12);
          await mkdir(OUTPUT_DIR, { recursive: true });
          await writeFile(join(OUTPUT_DIR, `${fileId}.mp4`), mp4Buffer);

          const sizeMB = (mp4Buffer.length / 1024 / 1024).toFixed(1);

          send({
            step: 'done',
            message: 'เสร็จสิ้น!',
            percent: 100,
            downloadUrl: `/api/download-file?id=${fileId}&ext=mp4`,
            sizeMB,
          });
        } catch (err) {
          send({
            step: 'error',
            message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาด',
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Video generation error:', error);
    return Response.json({ error: 'ไม่สำเร็จ: สร้างวิดีโอ' }, { status: 500 });
  }
}
