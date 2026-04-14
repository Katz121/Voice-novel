import { NextRequest } from 'next/server';
import { aiCleanText } from '@/lib/text-cleaner';

export const maxDuration = 300;

export async function POST(request: NextRequest) {
  try {
    const { text } = await request.json();

    if (!text || typeof text !== 'string') {
      return Response.json({ error: 'กรุณาใส่ข้อความ' }, { status: 400 });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (data: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        };

        try {
          const cleaned = await aiCleanText(text, (current, total) => {
            const percent = Math.round((current / total) * 100);
            send({
              step: 'ai',
              message: `AI กำลังจัดเรียงข้อความ... (${current}/${total})`,
              current,
              total,
              percent,
            });
          });

          send({ step: 'done', result: cleaned });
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
    console.error('AI clean error:', error);
    return Response.json(
      { error: 'ไม่สำเร็จ: จัดเรียงข้อความ' },
      { status: 500 }
    );
  }
}
