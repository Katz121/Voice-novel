import { NextRequest } from 'next/server';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { OUTPUT_DIR } from '@/lib/job-store';

export async function GET(request: NextRequest) {
  const fileId = request.nextUrl.searchParams.get('id');
  const ext = request.nextUrl.searchParams.get('ext') || 'mp3';

  if (!fileId || !/^[a-zA-Z0-9-]+$/.test(fileId)) {
    return Response.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
  }

  const filePath = join(OUTPUT_DIR, `${fileId}.${ext}`);

  try {
    const buffer = await readFile(filePath);
    const mimeType = ext === 'mp4' ? 'video/mp4' : 'audio/mpeg';

    return new Response(buffer, {
      headers: {
        'Content-Type': mimeType,
        'Content-Disposition': `attachment; filename="novel-audio.${ext}"`,
        'Content-Length': buffer.length.toString(),
      },
    });
  } catch {
    return Response.json({ error: 'ไม่พบไฟล์' }, { status: 404 });
  }
}
