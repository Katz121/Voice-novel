import { NextRequest } from 'next/server';
import PDFDocument from 'pdfkit';
import { join } from 'path';

export async function POST(request: NextRequest) {
  try {
    const { chapters, title } = await request.json() as {
      chapters: { title: string; content: string }[];
      title?: string;
    };

    if (!chapters || chapters.length === 0) {
      return Response.json({ error: 'ไม่มีบทที่จะส่งออก' }, { status: 400 });
    }

    const fontPath = join(process.cwd(), 'public', 'fonts', 'LeelawUI.ttf');

    // สร้าง PDF
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 60, bottom: 60, left: 50, right: 50 },
      info: {
        Title: title || 'Voice Novel Export',
        Author: 'Voice Novel App',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));

    const done = new Promise<Buffer>((resolve) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
    });

    // Register Thai font
    doc.registerFont('Thai', fontPath);

    // ปก
    if (title) {
      doc.font('Thai').fontSize(28).text(title, { align: 'center' });
      doc.moveDown(2);
      doc.fontSize(12).fillColor('#888').text(`${chapters.length} บท`, { align: 'center' });
      doc.addPage();
    }

    // เนื้อหาแต่ละบท
    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];

      if (i > 0) doc.addPage();

      // หัวบท
      doc.font('Thai').fontSize(18).fillColor('#333').text(ch.title, { align: 'left' });
      doc.moveDown(0.5);
      doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#ddd').stroke();
      doc.moveDown(0.8);

      // เนื้อหา
      doc.font('Thai').fontSize(13).fillColor('#111').text(ch.content, {
        align: 'left',
        lineGap: 6,
      });
    }

    doc.end();
    const pdfBuffer = await done;

    return new Response(new Uint8Array(pdfBuffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(title || 'novel')}.pdf"`,
      },
    });
  } catch (error) {
    console.error('PDF export error:', error);
    return Response.json(
      { error: 'ไม่สำเร็จ: ส่งออก PDF' },
      { status: 500 }
    );
  }
}
