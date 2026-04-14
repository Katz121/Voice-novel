import { NextRequest } from 'next/server';
import { splitTextToChunks as defaultSplit } from '@/lib/text-splitter';
import { parallelTextToMp3, concatenateMp3, setVoice } from '@/lib/gemini-tts';
import { createJob, saveChunk, deleteJob, OUTPUT_DIR } from '@/lib/job-store';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';

export const maxDuration = 600;

export async function POST(request: NextRequest) {
  try {
    const { text, stream: useStream, voice, chunkSize } = await request.json();

    if (!text || typeof text !== 'string') {
      return Response.json({ error: 'กรุณาใส่ข้อความ' }, { status: 400 });
    }

    // ตั้งค่าเสียง
    if (voice) setVoice(voice);

    const { splitTextToChunks } = await import('@/lib/text-splitter');
    const chunks = chunkSize ? splitTextToChunks(text, chunkSize) : defaultSplit(text);

    if (useStream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const send = (data: Record<string, unknown>) => {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          };

          const jobId = await createJob(chunks.length);

          try {
            send({
              step: 'tts',
              message: `กำลังแปลงเสียง ${chunks.length} ส่วนพร้อมกัน...`,
              percent: 2,
              jobId,
            });

            let currentPercent = 2;
            const heartbeat = setInterval(() => {
              if (currentPercent < 85) {
                currentPercent = Math.min(currentPercent + 1, 85);
                try { send({ step: 'tts', message: `agents กำลังทำงานพร้อมกัน...`, percent: currentPercent, jobId }); } catch { /* stream closed */ }
              }
            }, 2000);

            let mp3Parts: Buffer[];
            try {
              mp3Parts = await parallelTextToMp3(chunks, async (completed, total, chunkIndex, mp3Buffer) => {
                currentPercent = 2 + Math.round((completed / total) * 85);
                if (mp3Buffer) await saveChunk(jobId, chunkIndex, mp3Buffer);
                send({ step: 'tts', message: `แปลงเสียงเสร็จ ${completed}/${total} ส่วน`, current: completed, total, percent: currentPercent, jobId });
              });
            } finally {
              clearInterval(heartbeat);
            }

            send({ step: 'concat', message: 'กำลังรวมไฟล์เสียง...', percent: 90, jobId });
            const finalMp3 = await concatenateMp3(mp3Parts);

            // เซฟไฟล์บน disk แทนส่ง base64 (ป้องกัน Out of Memory)
            const fileId = randomUUID().substring(0, 12);
            await mkdir(OUTPUT_DIR, { recursive: true });
            await writeFile(join(OUTPUT_DIR, `${fileId}.mp3`), finalMp3);

            const sizeMB = (finalMp3.length / 1024 / 1024).toFixed(1);

            send({
              step: 'done',
              message: 'เสร็จสิ้น!',
              percent: 100,
              downloadUrl: `/api/download-file?id=${fileId}&ext=mp3`,
              sizeMB,
              jobId,
            });

            await deleteJob(jobId);
          } catch (err) {
            send({ step: 'error', message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาด', jobId });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
      });
    }

    // Fallback: non-stream
    const mp3Parts = await parallelTextToMp3(chunks);
    const finalMp3 = await concatenateMp3(mp3Parts);
    return new Response(new Uint8Array(finalMp3), {
      headers: { 'Content-Type': 'audio/mpeg', 'Content-Disposition': 'attachment; filename="novel-audio.mp3"' },
    });
  } catch (error) {
    console.error('Speech generation error:', error);
    return Response.json({ error: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ' }, { status: 500 });
  }
}
