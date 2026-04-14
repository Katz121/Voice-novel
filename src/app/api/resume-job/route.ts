import { NextRequest } from 'next/server';
import { getJobStatus, getCompletedChunks, deleteJob, OUTPUT_DIR } from '@/lib/job-store';
import { concatenateMp3 } from '@/lib/gemini-tts';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';

export async function POST(request: NextRequest) {
  try {
    const { jobId } = await request.json();

    if (!jobId) {
      return Response.json({ error: 'ไม่มี jobId' }, { status: 400 });
    }

    const status = await getJobStatus(jobId);
    if (!status) {
      return Response.json({ error: 'ไม่พบงาน' }, { status: 404 });
    }

    if (status.completedChunks === 0) {
      return Response.json({ error: 'ไม่มีเสียงที่สร้างเสร็จ' }, { status: 400 });
    }

    const chunks = await getCompletedChunks(jobId);
    if (chunks.length === 0) {
      return Response.json({ error: 'ไม่พบข้อมูลเสียง' }, { status: 400 });
    }

    const finalMp3 = await concatenateMp3(chunks);

    // เซฟลง disk + ส่ง download URL (ไม่ส่ง base64)
    const fileId = randomUUID().substring(0, 12);
    await mkdir(OUTPUT_DIR, { recursive: true });
    await writeFile(join(OUTPUT_DIR, `${fileId}.mp3`), finalMp3);

    await deleteJob(jobId);

    return Response.json({
      downloadUrl: `/api/download-file?id=${fileId}&ext=mp3`,
      sizeMB: (finalMp3.length / 1024 / 1024).toFixed(1),
      chunksUsed: chunks.length,
      totalChunks: status.totalChunks,
      partial: chunks.length < status.totalChunks,
    });
  } catch (error) {
    console.error('Resume job error:', error);
    return Response.json({ error: 'กู้คืนงานไม่สำเร็จ' }, { status: 500 });
  }
}
