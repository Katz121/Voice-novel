import { NextRequest } from 'next/server';
import { generateNovelImages } from '@/lib/gemini-image';
import { OUTPUT_DIR } from '@/lib/job-store';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';

export const maxDuration = 120;

export async function POST(request: NextRequest) {
  try {
    const { text, count } = await request.json();

    if (!text || typeof text !== 'string') {
      return Response.json({ error: 'กรุณาใส่ข้อความ' }, { status: 400 });
    }

    const imageCount = Math.min(count || 3, 5);

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (data: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          } catch { /* stream closed */ }
        };

        try {
          send({ step: 'generating', message: `กำลังสร้างภาพ ${imageCount} ภาพ...`, percent: 5 });

          const images = await generateNovelImages(text, imageCount, (current, total) => {
            const percent = 5 + Math.round((current / total) * 90);
            send({ step: 'generating', message: `สร้างภาพ ${current}/${total}...`, percent });
          });

          // เซฟภาพลง disk + สร้าง download URL
          await mkdir(OUTPUT_DIR, { recursive: true });
          const imageData = [];

          for (let i = 0; i < images.length; i++) {
            const buf = images[i];
            const ext = buf[0] === 0x89 ? 'png' : buf[0] === 0xFF ? 'jpg' : 'png';
            const fileId = randomUUID().substring(0, 10);
            await writeFile(join(OUTPUT_DIR, `${fileId}.${ext}`), buf);

            imageData.push({
              index: i,
              downloadUrl: `/api/download-file?id=${fileId}&ext=${ext}`,
              mimeType: ext === 'png' ? 'image/png' : 'image/jpeg',
              sizeKB: Math.round(buf.length / 1024),
            });
          }

          send({
            step: 'done',
            message: 'เสร็จสิ้น!',
            percent: 100,
            images: imageData,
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
    console.error('Image generation error:', error);
    return Response.json({ error: 'สร้างภาพไม่สำเร็จ' }, { status: 500 });
  }
}
