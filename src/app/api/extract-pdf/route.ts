import { NextRequest } from 'next/server';
import pdfParse from 'pdf-parse';
import { cleanPdfText, aiCleanText, splitChapters } from '@/lib/text-cleaner';

export const maxDuration = 300;

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const useAi = formData.get('useAi') === 'true';

    if (!file) {
      return Response.json({ error: 'กรุณาอัพโหลดไฟล์' }, { status: 400 });
    }

    if (file.type !== 'application/pdf') {
      return Response.json({ error: 'กรุณาอัพโหลดไฟล์ PDF เท่านั้น' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // ถ้าไม่ใช้ AI ส่งกลับปกติ (ไม่ต้อง stream)
    if (!useAi) {
      const pdfData = await pdfParse(buffer);
      const cleanedText = cleanPdfText(pdfData.text);
      const chapters = splitChapters(cleanedText);
      return Response.json({ text: cleanedText, chapters, pageCount: pdfData.numpages });
    }

    // ใช้ AI → stream progress กลับด้วย SSE
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (data: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        };

        try {
          // ขั้น 1: ดึงข้อความจาก PDF
          send({ step: 'pdf', message: 'กำลังดึงข้อความจาก PDF...' });
          const pdfData = await pdfParse(buffer);
          const pageCount = pdfData.numpages;

          // ขั้น 2: Regex cleanup
          send({ step: 'regex', message: 'กำลังลบขยะและจัดรูปแบบเบื้องต้น...' });
          const regexCleaned = cleanPdfText(pdfData.text);

          // ขั้น 3: AI cleanup (มี progress)
          const cleanedText = await aiCleanText(regexCleaned, (current, total) => {
            const percent = Math.round((current / total) * 100);
            send({
              step: 'ai',
              message: `AI กำลังจัดเรียงข้อความ... (${current}/${total})`,
              current,
              total,
              percent,
            });
          });

          // ขั้น 4: แบ่งบท
          send({ step: 'chapters', message: 'กำลังแบ่งบท...' });
          const chapters = splitChapters(cleanedText);

          // ส่งผลลัพธ์สุดท้าย
          send({
            step: 'done',
            message: 'เสร็จสิ้น',
            result: { text: cleanedText, chapters, pageCount },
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
    console.error('PDF extraction error:', error);
    return Response.json(
      { error: 'ไม่สำเร็จ: ดึงข้อความจาก PDF' },
      { status: 500 }
    );
  }
}
